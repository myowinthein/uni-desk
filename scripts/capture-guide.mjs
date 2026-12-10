import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import XLSX from 'xlsx';
import { run, withLocalGuide } from './guide-capture-local.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const question = 'How long is BA Education with Psychology at the University of Bath?';
const answer = 'The Discover Uni sample lists BA Education with Psychology at the University of Bath as a four-year, full-time course.';
const evidence = [{
  id: 'S1', kind: 'row', title: 'University of Bath · Discover Uni sample.csv · Row 2',
  excerpt: 'Program: BA Education with Psychology · Study mode: Full-time · Length: 4-year course',
}];
const sampleFiles = [
  ['discover-uni.csv', 'Discover Uni sample.csv'],
  ['college-scorecard.csv', 'U.S. College Scorecard sample.csv'],
];

async function seedWorkspace(pool) {
  const workspace = randomUUID();
  const chat = randomUUID();
  const token = randomBytes(32).toString('base64url');
  const tokenHash = createHash('sha256').update(token).digest('hex');
  await pool.query(
    `INSERT INTO workspace_auth_user (id, name, email, "emailVerified", "createdAt", "updatedAt")
     VALUES ($1, 'Campus Demo', $2, false, now(), now())`,
    [workspace, `${workspace}@temporary.invalid`],
  );
  await pool.query('INSERT INTO workspace_temporary_session (owner_id, token_hash) VALUES ($1, $2)', [workspace, tokenHash]);
  await pool.query(
    `INSERT INTO workspace_profile (owner_id, display_name, student_name, student_program)
     VALUES ($1, 'Campus Demo', 'Jamie Chen', 'Education')`, [workspace],
  );
  await pool.query(
    "INSERT INTO workspace_conversation (id, workspace_id, title) VALUES ($1, $2, 'New chat')", [chat, workspace],
  );

  for (const [file, filename] of sampleFiles) {
    const csv = await readFile(join(root, 'public', 'samples', file), 'utf8');
    const workbook = XLSX.read(csv, { type: 'string', raw: true });
    const [headers, ...rows] = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], { header: 1, defval: '', raw: false });
    const source = randomUUID();
    const sheets = [{ name: 'Sheet 1', headers, rows }];
    await pool.query(
      `INSERT INTO workspace_source (id, workspace_id, filename, sheets, row_count, inherited)
       VALUES ($1, $2, $3, $4, $5, true)`,
      [source, workspace, filename, JSON.stringify(sheets), rows.length],
    );
    const excerpts = rows.map((row, index) => ({
      id: randomUUID(), row_number: index + 2,
      excerpt: row.map((value, column) => `${headers[column]}: ${value}`).join(' · '),
    }));
    await pool.query(
      `INSERT INTO workspace_source_row (id, workspace_id, source_id, sheet, row_number, excerpt)
       SELECT id, $1, $2, 'Sheet 1', row_number, excerpt
       FROM jsonb_to_recordset($3) AS item(id uuid, row_number int, excerpt text)`,
      [workspace, source, JSON.stringify(excerpts)],
    );
  }
  return { token, workspace, chat };
}

async function showFixtureAnswer(pool, { workspace, chat }) {
  // The fixture answer matches the previewed sample row and needs no Gemini key.
  await pool.query(
    `INSERT INTO workspace_message (id, workspace_id, conversation_id, role, body, sources)
     VALUES ($1, $2, $3, 'guest', $4, '[]'), ($5, $2, $3, 'ai', $6, $7)`,
    [randomUUID(), workspace, chat, question, randomUUID(), answer, JSON.stringify(evidence)],
  );
  await pool.query(
    "UPDATE workspace_conversation SET title = 'Course length at Bath', updated_at = now() WHERE id = $1",
    [chat],
  );
}

async function captureTheme({ browser, pool, origin, scratch, theme, manifest, signal }) {
  const fixture = await seedWorkspace(pool);
  const context = await browser.newContext({ viewport: { width: 1160, height: 820 }, colorScheme: theme, reducedMotion: 'reduce' });
  try {
    await context.addCookies([{ name: 'uni_desk_temporary', value: fixture.token, url: origin, httpOnly: true }]);
    // Allow only the scratch app. Fixture responses keep API keys and requests to cloud services out of the capture.
    await context.route('**/*', async route => {
      const url = new URL(route.request().url());
      const method = route.request().method();
      if (url.origin !== origin) return route.abort();
      if (url.pathname === '/api/workspace/model' && method === 'GET') {
        return route.fulfill({ json: { platform: 'gemini-2.5-flash-lite', preferred: null } });
      }
      if (url.pathname === '/api/workspace/sources/website') {
        return method === 'GET'
          ? route.fulfill({ json: { allowance: { site: 1000, workspace: 13 }, draft: null, savedUrls: [], slots: 5 } })
          : route.abort();
      }
      return route.continue();
    });

    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    const sourcesUrl = `${origin}/workspace/staff?view=sources`;
    const chatUrl = `${origin}/workspace?view=chats&chat=${fixture.chat}`;
    async function capture(name, target, { maxHeight = 520, maxWidth = Infinity } = {}) {
      signal.throwIfAborted();
      await target.scrollIntoViewIfNeeded();
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const bounds = await target.boundingBox();
      const offset = await page.evaluate(() => ({ x: scrollX, y: scrollY }));
      const width = Math.min(Math.floor(bounds.width), maxWidth);
      const height = Math.min(Math.floor(bounds.height), maxHeight);
      const clip = { x: Math.max(0, Math.round(bounds.x + offset.x)), y: Math.max(0, Math.round(bounds.y + offset.y)), width, height };
      const filename = join(scratch, `${name}-${theme}`);
      await page.screenshot({ path: `${filename}.png`, clip, animations: 'disabled' });
      await run('cwebp', ['-quiet', '-q', '88', `${filename}.png`, '-o', `${filename}.webp`]);
      (manifest[name] ??= {})[theme] = { width, height };
    }

    await page.goto(sourcesUrl);
    const previewButton = page.getByRole('button', { name: 'Preview Discover Uni sample.csv' });
    await previewButton.waitFor();
    await capture('source-library', page.getByRole('region', { name: 'Source library' }));
    await previewButton.click();
    const preview = page.getByRole('dialog', { name: 'Discover Uni sample.csv' });
    await preview.getByText('BA Education with Psychology', { exact: true }).waitFor();
    await capture('source-preview', preview, { maxHeight: 440 });

    await page.goto(chatUrl);
    await page.getByRole('textbox', { name: 'Message', exact: true }).fill(question);
    await capture('student-question', page.locator('.desk-composer'));
    await showFixtureAnswer(pool, fixture);
    await page.reload();
    const reply = page.locator('.desk-history .chat-message').filter({ hasText: answer });
    await reply.getByText('Sources (1)', { exact: true }).click();
    await capture('student-answer', reply);

    await page.goto(sourcesUrl);
    await page.getByRole('button', { name: 'Import website', exact: true }).waitFor();
    await capture('add-source', page.getByRole('region', { name: 'Upload a spreadsheet' }), { maxWidth: 600 });
    await page.getByRole('button', { name: 'Import website', exact: true }).click();
    const importer = page.getByRole('dialog', { name: 'Import website', exact: true });
    await importer.getByLabel('Website URL', { exact: true }).fill('https://www.bath.ac.uk/courses/');
    await capture('import-website', importer);
    await page.keyboard.press('Escape');
    await importer.waitFor({ state: 'hidden' });

    await page.locator('input[type=file]').setInputFiles({
      name: 'Campus services sample.csv', mimeType: 'text/csv',
      buffer: Buffer.from('Institution,Service,Hours\nCampus Demo,Student support,Weekdays 9 am to 5 pm\n'),
    });
    await page.getByText('Campus services sample.csv', { exact: true }).waitFor();
    await page.goto(`${origin}/workspace/staff?view=dashboard`);
    await page.getByText('1 added in this workspace', { exact: true }).waitFor();
    const dashboard = page.locator('main.workspace-page');
    const dashboardBounds = await dashboard.boundingBox();
    const insightsBounds = await dashboard.locator('.workspace-dashboard-insights').boundingBox();
    const maxHeight = Math.ceil(insightsBounds.y + insightsBounds.height - dashboardBounds.y + 12);
    await capture('workspace-dashboard', dashboard, { maxHeight });
  } finally {
    await context.close();
  }
}

try {
  const executablePath = process.env.GUIDE_CHROME_PATH || undefined;
  const browser = await chromium.launch({ executablePath });
  try {
    await withLocalGuide(root, async local => {
      const manifest = {};
      for (const theme of ['light', 'dark']) {
        await captureTheme({ browser, ...local, theme, manifest });
        console.log(`Captured the ${theme} walkthrough.`);
      }
      local.signal.throwIfAborted();
      const target = join(root, 'public', 'guide');
      await mkdir(target, { recursive: true });
      for (const [name, themes] of Object.entries(manifest)) {
        for (const theme of Object.keys(themes)) {
          const file = `${name}-${theme}.webp`;
          await copyFile(join(local.scratch, file), join(target, file));
        }
      }
      await writeFile(join(root, 'app', '(showcase)', 'guide-captures.json'), JSON.stringify(manifest, null, 2) + '\n');
    });
  } finally {
    await browser.close();
  }
} catch (error) {
  console.error(`Guide capture failed. ${error.message}`);
  process.exitCode = 1;
}
