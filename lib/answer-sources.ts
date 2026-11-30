import type { GroundingMetadata } from '@google/generative-ai';

export function webAnswerSources(grounding?: GroundingMetadata) {
  const cited = new Set(grounding?.groundingSupports?.flatMap((support) => {
    const item = support as typeof support & { groundingChunkIndices?: number[] };
    return item.groundingChunkIndices ?? item.groundingChunckIndices ?? [];
  }));
  const urls = new Set<string>();
  return (grounding?.groundingChunks ?? []).flatMap(({ web }, index) => {
    if (!cited.has(index) || !web?.uri) return [];
    try {
      const url = new URL(web.uri);
      if (url.protocol !== 'https:' || url.username || url.password || urls.has(url.href)) return [];
      urls.add(url.href);
      return [{ kind: 'web' as const, title: web.title || url.hostname, url: url.href }];
    } catch {
      return [];
    }
  });
}
