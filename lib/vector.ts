import { Index } from '@upstash/vector';

if (!process.env.UPSTASH_VECTOR_REST_URL || !process.env.UPSTASH_VECTOR_REST_TOKEN) {
  throw new Error('UPSTASH_VECTOR_REST_URL and UPSTASH_VECTOR_REST_TOKEN must be set');
}

export const vectorIndex = new Index({
  url: process.env.UPSTASH_VECTOR_REST_URL,
  token: process.env.UPSTASH_VECTOR_REST_TOKEN,
});

// The platform catalog can still contain sources stored in the original vector format.
export function chunkVectorId(sourceId: string, chunkIndex: number) {
  return `${sourceId}_chunk_${chunkIndex}`;
}

export async function deleteSourceVectors(sourceId: string, chunkCount: number) {
  const ids = Array.from({ length: chunkCount }, (_, i) => chunkVectorId(sourceId, i));
  for (let index = 0; index < ids.length; index += 1000) {
    await vectorIndex.delete(ids.slice(index, index + 1000));
  }
}
