import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import XLSX from 'xlsx';
import { initialGeminiModel, initialGeminiModels } from '../lib/gemini-model-defaults.mjs';
import { seedDashboardActivity } from './guide-capture-activity.mjs';
import { run, withLocalGuide } from './guide-capture-local.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const viewport = { width: 1160, height: 820 };
const deviceScaleFactor = 3;
const previewWidths = [640, 1440];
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
  const context = await browser.newContext({ viewport, deviceScaleFactor, colorScheme: theme, reducedMotion: 'reduce' });
  try {
    await context.addCookies([{ name: 'uni_desk_temporary', value: fixture.token, url: origin, httpOnly: true }]);
    // Allow only the scratch app. Fixture responses keep API keys and requests to cloud services out of the capture.
    await context.route('**/*', async route => {
      const url = new URL(route.request().url());
      const method = route.request().method();
      if (url.origin !== origin) return route.abort();
      if (url.pathname === '/api/workspace/model' && method === 'GET') {
        return route.fulfill({ json: { platform: initialGeminiModel, models: initialGeminiModels, preferred: null } });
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
    async function capture(name, capturePage = page) {
      signal.throwIfAborted();
      await capturePage.evaluate(() => document.fonts.ready.then(() => undefined));
      const { width, height } = capturePage.viewportSize();
      const filename = join(scratch, `${name}-${theme}`);
      await capturePage.screenshot({ path: `${filename}.png`, scale: 'device', animations: 'disabled' });
      await run('cwebp', ['-quiet', '-lossless', `${filename}.png`, '-o', `${filename}.webp`]);
      for (const width of previewWidths) {
        await run('cwebp', ['-quiet', '-q', '86', '-m', '6', '-sharp_yuv', '-resize', String(width), '0',
          `${filename}.webp`, '-o', `${filename}-${width}.webp`]);
      }
      (manifest[name] ??= {})[theme] = { width: width * deviceScaleFactor, height: height * deviceScaleFactor };
    }

    await page.goto(sourcesUrl);
    const previewButton = page.getByRole('button', { name: 'Preview Discover Uni sample.csv' });
    await previewButton.waitFor();
    await capture('source-library');
    await previewButton.click();
    const preview = page.getByRole('dialog', { name: 'Discover Uni sample.csv' });
    await preview.getByText('BA Education with Psychology', { exact: true }).waitFor();
    await capture('source-preview');

    await page.goto(chatUrl);
    await page.getByRole('textbox', { name: 'Message', exact: true }).fill(question);
    await capture('student-question');
    await showFixtureAnswer(pool, fixture);
    await page.reload();
    const reply = page.locator('.desk-history .chat-message').filter({ hasText: answer });
    await reply.getByText('Sources (1)', { exact: true }).click();
    await capture('student-answer');

    await page.goto(sourcesUrl);
    await page.locator('input[type=file]').setInputFiles({
      name: 'Campus services sample.csv', mimeType: 'text/csv',
      buffer: Buffer.from('Institution,Service,Hours\nCampus Demo,Student support,Weekdays 9 am to 5 pm\n'),
    });
    await page.getByText('Campus services sample.csv', { exact: true }).waitFor();
    await capture('add-source');
    await page.getByRole('button', { name: 'Import website', exact: true }).click();
    const importer = page.getByRole('dialog', { name: 'Import website', exact: true });
    await importer.getByLabel('Website URL', { exact: true }).fill('https://www.bath.ac.uk/courses/');
    await capture('import-website');

    await seedDashboardActivity(pool, fixture.workspace, fixture.chat);
    const dashboardUrl = `${origin}/workspace/staff?view=dashboard`;
    await page.goto(dashboardUrl);
    await page.getByText('4 added in this workspace', { exact: true }).waitFor();
    const dashboard = page.locator('main.workspace-page');
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const overflow = await dashboard.evaluate(element => element.scrollHeight - element.clientHeight);
    // Start the dashboard capture at its full height before Chromium paints the first frame.
    const fullDashboard = await context.newPage();
    await fullDashboard.setViewportSize({ ...viewport, height: viewport.height + overflow + 2 });
    await fullDashboard.goto(dashboardUrl);
    await fullDashboard.getByText('4 added in this workspace', { exact: true }).waitFor();
    await fullDashboard.waitForFunction(() => {
      const page = document.querySelector('main.workspace-page');
      return page && page.scrollHeight <= page.clientHeight + 1;
    });
    await capture('workspace-dashboard', fullDashboard);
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
          for (const suffix of ['', ...previewWidths.map(width => `-${width}`)]) {
            const file = `${name}-${theme}${suffix}.webp`;
            await copyFile(join(local.scratch, file), join(target, file));
          }
        }
      }
      await writeFile(join(root, 'app', '(showcase)', 'guide-captures.json'), JSON.stringify({ previewWidths, ...manifest }, null, 2) + '\n');
    });
  } finally {
    await browser.close();
  }
} catch (error) {
  console.error(`Guide capture failed. ${error.message}`);
  process.exitCode = 1;
}
