import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import NotFoundPage from '../app/components/NotFoundPage';

const { navigation } = vi.hoisted(() => ({ navigation: { pathname: '/_not-found' } }));
vi.mock('next/navigation', () => ({ usePathname: () => navigation.pathname }));

describe('404 recovery', () => {
  it.each([
    ['/123', 'public', '/', 'Back to Uni Desk'],
    ['/admin123', 'public', '/', 'Back to Uni Desk'],
    ['/chat123', 'public', '/', 'Back to Uni Desk'],
    ['/workspace123', 'public', '/', 'Back to Uni Desk'],
    ['/chat', 'public', '/', 'Back to Uni Desk'],
    ['/profile', 'public', '/', 'Back to Uni Desk'],
    ['/admin', 'admin', '/admin', 'Back to admin'],
    ['/admin/123', 'admin', '/admin', 'Back to admin'],
    ['/workspace', 'workspace', '/workspace', 'Back to workspace'],
    ['/workspace/staff/123', 'workspace', '/workspace', 'Back to workspace'],
  ])('selects the correct recovery for %s on rendering and direct entry', (pathname, area, href, label) => {
    navigation.pathname = pathname;
    const rendered = renderToStaticMarkup(createElement(NotFoundPage));
    expect(rendered).toContain(`data-recovery-area="${area}"`);
    expect(rendered).toMatch(new RegExp(`class="[^"]*${area}Link[^"]*" href="${href}">${label}</a>`));

    // Next shares one statically rendered 404 across URLs. Exercise its emitted
    // script with the actual browser path to catch wrong-link flashes on entry.
    navigation.pathname = '/_not-found';
    const staticPage = renderToStaticMarkup(createElement(NotFoundPage));
    const script = staticPage.match(/<script>([\s\S]*?)<\/script>/)?.[1];
    expect(script).toBeDefined();
    const setAttribute = vi.fn();
    runInNewContext(script!, {
      document: { currentScript: { parentElement: { setAttribute } } },
      location: { pathname },
    });
    expect(setAttribute).toHaveBeenCalledWith('data-recovery-area', area);
  });
});
