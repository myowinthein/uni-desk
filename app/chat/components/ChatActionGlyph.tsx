const paths = {
  staff: 'M3 14v-2a9 9 0 0 1 18 0v2m0 1v2a3 3 0 0 1-3 3h-4M3 14a2 2 0 0 1 2-2h1a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1H5a2 2 0 0 1-2-2Zm18 0a2 2 0 0 0-2-2h-1a1 1 0 0 0-1 1v4a1 1 0 0 0 1 1h1a2 2 0 0 0 2-2Z',
  return: 'M9 15 4 10l5-5m-5 5h11a4 4 0 0 1 4 4v4',
  summary: 'M13 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10Zm0 0v7h7M8 14h8m-8 3h6',
  resume: 'M10 8.5l5 3.5-5 3.5Z',
};

export function ChatActionGlyph({ action }: { action: keyof typeof paths }) {
  return <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    {action === 'resume' && <circle cx="12" cy="12" r="9" />}
    <path d={paths[action]} />
  </svg>;
}
