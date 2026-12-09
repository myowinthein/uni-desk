import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { WebsiteImporter } from '@/app/components/WebsiteImporter';

it('waits for the saved review status before showing the check confirmation', () => {
  const html = renderToStaticMarkup(<WebsiteImporter endpoint="/api/workspace/sources/website"
    refresh={{ id: 'source-id', url: 'https://www.ox.ac.uk/admissions' }}
    onClose={() => {}} onSaved={async () => {}} />);

  expect(html).toContain('Loading update status…');
  expect(html).not.toContain('Check for updates?');
  expect(html).not.toContain('Check now');
});
