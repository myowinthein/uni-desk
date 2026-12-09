import type { AnswerSource } from '@/lib/types';

export function formatAnswerSourceTitle({ kind, title }: Pick<AnswerSource, 'kind' | 'title'>) {
  if (kind !== 'row') return title;
  // Stored spreadsheet positions include the header. Older citations use those positions.
  return title.replace(/ · Row ([2-9]|[1-9]\d+)$/, (_, row: string) => ` · Data row ${Number(row) - 1}`);
}
