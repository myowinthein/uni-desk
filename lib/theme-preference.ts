export const THEME_KEY = 'theme';
export const DARK_SCHEME_QUERY = '(prefers-color-scheme: dark)';
export type ThemePreference = 'light' | 'dark' | null;

// Set the appearance before hydration, even when browser storage is unavailable.
export const themeInitScript = `(() => {
  let preference;
  try { preference = localStorage.getItem(${JSON.stringify(THEME_KEY)}); } catch {}
  const dark = preference === 'dark' ||
    (preference !== 'light' && window.matchMedia?.(${JSON.stringify(DARK_SCHEME_QUERY)}).matches);
  document.documentElement.classList.toggle('dark', Boolean(dark));
})();`;
