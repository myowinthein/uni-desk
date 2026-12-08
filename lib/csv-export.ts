import type { WorkspaceSheet } from '@/lib/workspace/contracts';

export function csvCell(value: unknown) {
  const text = String(value ?? '');
  // Keep spreadsheet apps from interpreting exported user content as a formula.
  const safe = /^[\t\r\n]|^\s*[=+@-]/.test(text) ? "'" + text : text;
  return '"' + safe.replace(/"/g, '""') + '"';
}

export function downloadCsv(filename: string, rows: unknown[][]) {
  const content = rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadSheetCsv(filename: string, sheet: WorkspaceSheet, includeSheetName: boolean) {
  const suffix = includeSheetName && sheet.name ? ` - ${sheet.name}` : '';
  downloadCsv(`${filename.replace(/\.[^.]+$/, '')}${suffix}.csv`, [sheet.headers, ...sheet.rows]);
}
