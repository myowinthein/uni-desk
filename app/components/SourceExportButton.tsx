import { downloadCsv } from '@/lib/csv-export';
import type { WorkspaceSheet } from '@/lib/workspace/contracts';

export function SourceExportButton({ filename, sheet, includeSheetName = true }: {
  filename: string;
  sheet?: WorkspaceSheet;
  includeSheetName?: boolean;
}) {
  function exportSheet() {
    if (!sheet?.rows.length) return;
    const suffix = includeSheetName && sheet.name ? ` - ${sheet.name}` : '';
    downloadCsv(`${filename.replace(/\.[^.]+$/, '')}${suffix}.csv`, [sheet.headers, ...sheet.rows]);
  }

  return (
    <button type="button" className="desk-primary source-export-button" disabled={!sheet?.rows.length}
      aria-label={sheet?.name ? `Export CSV for ${sheet.name}` : undefined} onClick={exportSheet}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 3v12m-4-4 4 4 4-4M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
      </svg>
      Export CSV
    </button>
  );
}
