import { readEvidenceAnswer } from '@/lib/evidence-answer';
import type { AnswerEvidence } from '@/lib/types';
import type { ModelId } from '@/app/chat/constants';
import { answerCacheHash, answerCacheKeys, answerCacheNamespace, answerCacheRedis } from './answer-cache-storage.mjs';
import { workspacePool, workspaceTransaction } from './db';
import { VectorServiceError, workspaceVectorIndex } from './vector-index.mjs';

type Source = AnswerEvidence & { institution: string | null };

const questionPatterns = [
  { field: 'Placement year', pattern: /^does (?:the )?(.+) (?:have|include|offer) (?:a )?placement year$/ },
  { field: 'Placement year', pattern: /^is there (?:a )?placement year (?:for|on|in) (?:the )?(.+)$/ },
  { field: 'Length', pattern: /^how long is (?:the )?(.+)$/ },
  { field: 'Length', pattern: /^how long does (?:the )?(.+) (?:last|take)$/ },
  { field: 'Length', pattern: /^what is (?:the )?(?:duration|length) of (?:the )?(.+)$/ },
];
const minSimilarity = 0.9;

function normalize(value: string) {
  return value.normalize('NFC').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function workspaceAnswerCacheScope(input: {
  ownerId: string;
  question: string;
  institution: string;
  sources: Source[];
  rowIds: string[];
  model: ModelId;
  systemInstruction: string;
}) {
  if (process.env.WORKSPACE_SEMANTIC_CACHE !== '1' || input.question.length > 300) return;
  const question = normalize(input.question).replace(/\?$/, '');
  const institution = normalize(input.institution);
  const names = [institution, institution.startsWith('the ') ? institution.slice(4) : 'the ' + institution];
  const mention = names.map(name => ' at ' + name).find(name => {
    const position = question.indexOf(name);
    return position !== -1 && [' ', ''].includes(question.charAt(position + name.length));
  });
  if (!mention) return;
  const wording = question.replace(mention, '');
  const match = questionPatterns.map(({ field, pattern }) => ({ field, program: wording.match(pattern)?.[1] }))
    .find(({ program }) => program !== undefined);
  if (!match) return;

  // Scope reuse to an unambiguous structured row with the requested fact.
  const rows = input.sources.flatMap(source => {
    if (source.kind !== 'row' || source.institution !== input.institution) return [];
    const fields = new Map(source.excerpt.split(' · ').flatMap(cell => {
      const separator = cell.indexOf(': ');
      return separator > 0 ? [[cell.slice(0, separator), cell.slice(separator + 2)] as const] : [];
    }));
    return normalize(fields.get('Program') ?? '') === match.program ? [{ source, fields }] : [];
  });
  if (rows.length !== 1 || !rows[0].fields.get(match.field)) return;

  const scope = answerCacheHash(JSON.stringify([
    input.ownerId, institution, match.program, match.field, input.model,
    input.systemInstruction, input.rowIds, input.sources,
  ]));
  const questionHash = answerCacheHash(question);
  const { prefix, redisKey } = answerCacheKeys(input.ownerId);
  return { scope, id: prefix + answerCacheHash(scope + questionHash), prefix, redisKey, question, questionHash, evidence: [rows[0].source] };
}

type CacheScope = NonNullable<ReturnType<typeof workspaceAnswerCacheScope>>;
type CacheEntry = { scope: string; questionHash: string; expiresAt: number; raw: string };

export async function readWorkspaceAnswerCache(cache: CacheScope) {
  const start = Date.now();
  let outcome = 'miss';
  try {
    const vector = workspaceVectorIndex(500)?.namespace(answerCacheNamespace);
    const redis = answerCacheRedis();
    if (!vector || !redis) return null;
    const matches = await vector.query({ data: cache.question, topK: 3, filter: `scope = '${cache.scope}'` });
    const candidates = matches.filter(({ id, score }) => typeof id === 'string'
      && id.startsWith(cache.prefix) && score >= minSimilarity);
    if (!candidates.length) return null;

    const entries = await redis.hmget<Record<string, CacheEntry>>(cache.redisKey, ...candidates.map(({ id }) => String(id)));
    for (const { id } of candidates) {
      const entry = entries?.[String(id)];
      if (entry?.scope !== cache.scope || !(entry.expiresAt > Date.now()) || typeof entry.raw !== 'string') continue;
      const answer = readEvidenceAnswer(entry.raw, cache.evidence, { requireComplete: true });
      if (answer) {
        outcome = entry.questionHash === cache.questionHash ? 'exact-hit' : 'semantic-hit';
        return answer;
      }
    }
  } catch (error) {
    if (!(error instanceof VectorServiceError && error.issue === 'missing')) outcome = 'unavailable';
  } finally {
    console.info('Workspace answer cache', { outcome, milliseconds: Date.now() - start });
  }
  return null;
}

export async function writeWorkspaceAnswerCache(ownerId: string, cache: CacheScope, raw: string) {
  try {
    const vector = workspaceVectorIndex(1500)?.namespace(answerCacheNamespace);
    const redis = answerCacheRedis();
    if (!vector || !redis) return;

    // Commit the marker before contacting either service so cleanup can recover
    // even if a write succeeds remotely and its response is lost.
    await workspacePool().query(
      `UPDATE workspace_temporary_session SET answer_cache_used = true
       WHERE owner_id = $1 AND expires_at > clock_timestamp() AND NOT answer_cache_used`, [ownerId],
    );
    await workspaceTransaction(async client => {
      const { rows: [session] } = await client.query<{ expiresAt: Date }>(
        `SELECT t.expires_at AS "expiresAt" FROM workspace_auth_user u
         JOIN workspace_temporary_session t ON t.owner_id = u.id WHERE u.id = $1
         AND t.expires_at > clock_timestamp() AND t.answer_cache_used FOR KEY SHARE OF u FOR SHARE OF t`, [ownerId],
      );
      if (!session) return;
      const expiresAt = session.expiresAt.getTime();
      const entry: CacheEntry = { scope: cache.scope, questionHash: cache.questionHash, expiresAt, raw };
      await redis.eval(
        "redis.call('HSET', KEYS[1], ARGV[1], ARGV[2]); return redis.call('PEXPIREAT', KEYS[1], ARGV[3])",
        [cache.redisKey], [cache.id, JSON.stringify(entry), expiresAt],
      );
      await vector.upsert({ id: cache.id, data: cache.question, metadata: { scope: cache.scope } });
    });
  } catch {
    console.info('Workspace answer cache', { outcome: 'write-unavailable' });
  }
}
