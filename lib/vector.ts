import { VectorServiceError, workspaceVectorIndex } from './workspace/vector-index.mjs';

function catalogVector() {
  const index = workspaceVectorIndex(2500);
  if (!index) throw new VectorServiceError('configuration');
  return index;
}

// The platform catalog can still contain sources stored in the original vector format.
export function chunkVectorId(sourceId: string, chunkIndex: number) {
  return `${sourceId}_chunk_${chunkIndex}`;
}

export async function deleteSourceVectors(sourceId: string, chunkCount: number) {
  if (!chunkCount) return;
  const vector = catalogVector();
  for (let offset = 0; offset < chunkCount; offset += 500) {
    await vector.delete(Array.from({ length: Math.min(500, chunkCount - offset) }, (_, index) => chunkVectorId(sourceId, offset + index)));
  }
}

export async function fetchSourceVectors(sourceId: string, chunkCount: number) {
  if (!chunkCount) return [];
  const vector = catalogVector();
  const chunks = [];
  for (let offset = 0; offset < chunkCount; offset += 500) {
    const ids = Array.from({ length: Math.min(500, chunkCount - offset) }, (_, index) => chunkVectorId(sourceId, offset + index));
    chunks.push(...await vector.fetch(ids, { includeMetadata: true }));
  }
  return chunks;
}
