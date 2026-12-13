// Sprint 4 evidence: drive the demo Studio (deterministic fixture, no model calls) in headless Chrome,
// record one WebM per flow and numbered screenshots per step, and write results.json.
// Usage: node capture.mjs <evidence-dir> [flow,flow]   (DEMO_BASE defaults to http://127.0.0.1:18410)
import {chromium} from '../../../../studio/frontend/node_modules/playwright-core/index.mjs';
import fs from 'node:fs';
import path from 'node:path';

const [, , outDir, only] = process.argv;
const base = process.env.DEMO_BASE ?? 'http://127.0.0.1:18410';
const after = path.join(outDir, 'after'), footage = path.join(outDir, 'footage');
fs.mkdirSync(after, {recursive: true}); fs.mkdirSync(footage, {recursive: true});
const browser = await chromium.launch({executablePath: '/usr/bin/google-chrome', headless: true});
const results = fs.existsSync(path.join(outDir, 'results.json')) ? JSON.parse(fs.readFileSync(path.join(outDir, 'results.json'))) : {};

async function flow(name, fn, {width = 1440, height = 900, video = true} = {}) {
  if (only && !only.split(',').includes(name)) return;
  const tmp = path.join(footage, '.tmp-' + name);
  const context = await browser.newContext({viewport: {width, height}, ...(video ? {recordVideo: {dir: tmp, size: {width, height}}} : {})});
  const page = await context.newPage();
  const errors = [], steps = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 300)); });
  page.on('response', r => { if (r.status() >= 400) errors.push(`http ${r.status()}: ${r.request().method()} ${r.url().replace(base, '')}`); });
  let n = 0;
  const shot = async (label, note) => {
    const file = `${name}-${String(++n).padStart(2, '0')}-${label}.png`;
    await page.waitForTimeout(250);
    await page.screenshot({path: path.join(after, file)});
    steps.push({file, label, note: note ?? ''});
  };
  let status = 'passed', failure = '';
  const started = Date.now();
  try { await fn(page, shot); } catch (error) { status = 'failed'; failure = String(error).slice(0, 800); await shot('failure').catch(() => {}); }
  const videoPath = video ? await page.video()?.path() : null;
  await context.close();
  if (videoPath && fs.existsSync(videoPath)) { fs.renameSync(videoPath, path.join(footage, name + '.webm')); fs.rmSync(tmp, {recursive: true, force: true}); }
  results[name] = {status, failure, errors, steps, seconds: Math.round((Date.now() - started) / 1000), viewport: `${width}x${height}`, video: video ? `footage/${name}.webm` : null};
  console.log(name, status, failure, errors.length ? errors : '');
}
const go = async (page, hash, wait = 1500) => { await page.goto(base + '/#' + hash); await page.waitForTimeout(wait); };
const confirmIn = page => page.locator('dialog[open]');
const done = async (page, text, timeout = 30000) => page.getByText(text, {exact: false}).first().waitFor({timeout});

// ---------- 1. Documents: create, update, deactivate, delete ----------
await flow('documents-crud', async (page, shot) => {
  await go(page, 'Documents');
  await page.getByRole('option', {name: /MQL-SLA-009/}).first().click();
  await page.getByRole('heading', {name: 'MQL-SLA-009', level: 2}).waitFor();
  await shot('select-document', 'Master list on the left, selected document with versions on the right');

  // Update: title, description, tags
  await page.getByRole('button', {name: 'Edit details', exact: true}).click();
  const edit = confirmIn(page);
  await edit.getByRole('combobox', {name: 'Title'}).fill('Schedule B: SFD service levels');
  await edit.getByLabel('Description').fill('Service levels, excursion credits and reporting for Siam Fresh Dairy.');
  await edit.getByLabel('Tags', {exact: true}).fill('sla, siam-fresh-dairy,');
  await shot('edit-details-dialog', 'Rename = edit the display title; the document ID stays immutable');
  await edit.getByRole('button', {name: 'Save details'}).click();
  await page.getByRole('heading', {name: 'Schedule B: SFD service levels', level: 2}).waitFor({timeout: 30000});
  await shot('renamed', 'Title, description and tags saved through a durable job');

  // Delete a non-current version
  await page.getByRole('button', {name: 'Delete version v1', exact: true}).click();
  await shot('delete-version-confirm', 'Blast radius listed; Cancel is focused');
  await confirmIn(page).getByRole('button', {name: 'Delete version', exact: true}).click();
  await page.getByRole('button', {name: 'Delete version v1', exact: true}).waitFor({state: 'detached', timeout: 30000});
  await shot('version-deleted', 'v1 removed; current v2 kept');

  // Deactivate (non-destructive)
  await page.getByRole('button', {name: /More actions for MQL-SLA-009/}).click();
  await page.getByRole('menuitem', {name: 'Deactivate', exact: true}).click();
  await shot('deactivate-confirm');
  await confirmIn(page).getByRole('button', {name: 'Deactivate', exact: true}).click();
  await page.getByText('No current version', {exact: true}).waitFor({timeout: 30000});
  await shot('deactivated', 'Removed from the current corpus, data kept');

  // Search by the new title
  await page.getByRole('searchbox', {name: 'Search documents'}).fill('schedule');
  await page.waitForTimeout(900);
  await shot('search-by-title', 'Search matches the new display title');
  await page.getByRole('searchbox', {name: 'Search documents'}).fill('');
  await page.waitForTimeout(900);

  // Delete a whole document with type-to-confirm
  await page.getByRole('option', {name: /MQL-ONB-022/}).first().click();
  await page.getByRole('heading', {name: 'MQL-ONB-022', level: 2}).waitFor();
  await page.getByRole('button', {name: /More actions for MQL-ONB-022/}).click();
  await page.getByRole('menuitem', {name: 'Delete document'}).click();
  const del = confirmIn(page);
  await shot('delete-document-confirm', 'Danger dialog: what will be removed, Deactivate instead, type the ID');
  if (!(await del.getByRole('button', {name: 'Delete document', exact: true}).isDisabled())) throw new Error('delete enabled before typing the ID');
  await del.getByRole('textbox').last().fill('MQL-ONB-022');
  await del.getByRole('button', {name: 'Delete document', exact: true}).click();
  await page.getByRole('option', {name: /MQL-ONB-022/}).first().waitFor({state: 'detached', timeout: 30000});
  await shot('document-deleted', 'Document removed from the list');

  // Create: import a new document through the drawer
  await page.getByRole('button', {name: 'Add document', exact: true}).click();
  await page.getByRole('dialog', {name: 'Import document'}).waitFor();
  const text = [
    'QUALITY AUDIT NOTE', 'Document ID: MQL-QAN-099 | Version 1', 'Owner: Pichit Wongsawat, Head of Cold Chain Quality',
    'Reviewed by: Natthaya Boonsri, Chief Operating Officer', 'Applies to: LKB-CH, CNX-SD and reefer RF-17', '',
    'Finding 1: RF-17 door seal replaced after incident MQL-INC-047; verified under MQL-SOP-005.',
    'Finding 2: CNX-SD logger calibration current; next check 2027-01-15.'].join('\n');
  await page.getByLabel('Document file').setInputFiles({name: 'MQL-QAN-099__v1.txt', mimeType: 'text/plain', buffer: Buffer.from(text)});
  await page.getByRole('button', {name: 'Upload file', exact: true}).click();
  await page.getByText('MQL-QAN-099__v1.txt', {exact: true}).first().waitFor();
  await page.getByRole('button', {name: 'Prepare preview', exact: true}).click();
  await page.getByRole('heading', {name: 'Saved chunk preview'}).waitFor({timeout: 30000});
  await page.getByLabel('Document ID').fill('MQL-QAN-099');
  await page.getByLabel('Version', {exact: true}).fill('v1');
  await page.getByLabel('Allow extraction requests (may incur cost)').check();
  await shot('import-drawer', 'Upload → preview chunks → name the version → import');
  await page.getByRole('button', {name: 'Import document', exact: true}).click();
  await page.getByRole('button', {name: 'Versions for MQL-QAN-099'}).waitFor({timeout: 60000});
  await page.getByRole('button', {name: 'Versions for MQL-QAN-099'}).click();
  await page.getByRole('button', {name: 'Activate v1', exact: true}).click();
  await confirmIn(page).getByRole('button', {name: 'Confirm activation'}).click();
  await page.getByText('Current v1', {exact: true}).first().waitFor({timeout: 30000});
  await shot('imported-and-activated', 'New document imported and activated');

  // Snapshot label rename
  await page.getByRole('tab', {name: /Snapshots/}).click();
  await page.waitForTimeout(600);
  const rename = page.getByRole('button', {name: /^Rename/}).first();
  await rename.click();
  await page.getByRole('combobox', {name: 'Snapshot label', exact: true}).fill('After QA note import');
  await page.getByRole('combobox', {name: 'Snapshot label', exact: true}).press('Enter');
  await page.getByText('After QA note import').first().waitFor({timeout: 15000});
  await shot('snapshot-label', 'Snapshot labels are editable inline');
});

// ---------- 2. Graph Explorer ----------
await flow('graph-explorer', async (page, shot) => {
  await go(page, 'Explorer', 5000);
  await shot('overview', 'Insights rail + WebGL canvas (round nodes, size = degree, colour = type)');
  const canvas = page.locator('.gx-canvas');
  const box = await canvas.boundingBox();
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  // pan the canvas
  await page.mouse.move(cx - 200, cy + 150); await page.mouse.down();
  await page.mouse.move(cx - 80, cy + 80, {steps: 12}); await page.mouse.up();
  await page.mouse.wheel(0, -300); await page.waitForTimeout(600);
  await shot('pan-zoom', 'Pan by dragging the background, zoom with the wheel');
  // focus an entity from the rail → camera centres on it, inspector opens
  await page.getByRole('button', {name: /^Pichit Wongsawat/}).first().click();
  await page.waitForTimeout(1200);
  await shot('select-entity', 'Inspector: metrics, relations grouped by type, evidence with source links');
  // drag the focused node (now at the centre of the narrower canvas) to pin it
  const centre = async () => { const b = await canvas.boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  let [nx, ny] = await centre();
  await page.mouse.move(nx, ny); await page.mouse.down();
  await page.mouse.move(nx + 120, ny - 80, {steps: 15}); await page.mouse.up();
  await page.waitForTimeout(800);
  const pinned = await page.getByRole('button', {name: 'Release pins'}).isEnabled();
  await shot('drag-pin', `Only the dragged node moved and is pinned (Release pins enabled: ${pinned})`);
  if (!pinned) throw new Error('drag did not pin the node');
  // colour by community (whole graph), then back to type
  await page.getByRole('radio', {name: 'Community'}).check({force: true});
  await page.waitForTimeout(800);
  await shot('communities', 'Louvain communities computed in the browser');
  await page.getByRole('radio', {name: 'Type'}).check({force: true});
  await page.getByRole('button', {name: 'Close inspector'}).click().catch(() => {});
  // filter by entity type, then double-click a node to expand beyond the filter
  await page.getByRole('button', {name: 'Person', exact: true}).first().click();
  await page.waitForTimeout(3500);
  await shot('filter-person', 'Clicking a type in the rail filters the canvas to that type');
  await page.getByRole('button', {name: 'Fit graph to view'}).click(); await page.waitForTimeout(900);
  await page.getByRole('button', {name: /^Natthaya Boonsri/}).first().click();
  await page.waitForTimeout(1500);
  const before = await page.locator('.gx-canvas').getAttribute('aria-label');
  [nx, ny] = await centre();
  await page.mouse.dblclick(nx, ny);
  await page.getByText(/^Added \d+ entit/).first().waitFor({timeout: 15000});
  const message = await page.getByText(/^Added \d+ entit/).first().textContent();
  await page.waitForTimeout(3500);
  await page.getByRole('button', {name: 'Fit graph to view'}).click(); await page.waitForTimeout(900);
  await shot('expand', `Double-click expands neighbours (merged without duplicates). Before: ${before} → ${message}`);
  await page.getByRole('button', {name: 'Person', exact: true}).first().click();
  await page.waitForTimeout(2500);
  // search
  await page.getByPlaceholder('Find entity…').fill('Bangna');
  await page.waitForTimeout(900);
  await shot('search', 'Search finds entities on the canvas and in the corpus');
});

// ---------- 3. Document Inspector deep link (from the graph inspector) ----------
await flow('document-inspector', async (page, shot) => {
  await go(page, 'Inspector?document_id=MQL-INC-047&version=v1&index=0', 2500);
  await shot('chunk', 'Chunk text with extracted facts as a table');
});

// ---------- 4. Playground ----------
await flow('playground', async (page, shot) => {
  await go(page, 'Playground');
  await shot('empty', 'History rail, thread with example questions, docked composer');
  await page.getByText('Who owns the temperature excursion', {exact: false}).first().click();
  await page.waitForTimeout(1200);
  await shot('saved-run', 'Saved run: question, metadata, answer with citation chips, evidence panel');
  const chip = page.locator('.pg-citation').first();
  if (await chip.count()) { await chip.click(); await page.waitForTimeout(600); await shot('citation', 'A citation chip selects its chunk in the evidence panel'); }
  await page.getByRole('tab', {name: /Facts/}).click();
  await shot('facts', 'Extracted facts as a table, not JSON');
  await page.getByRole('tab', {name: /Sources/}).click();
  await shot('sources');
  await page.getByRole('button', {name: 'New query'}).click();
  await page.getByRole('combobox', {name: 'Question', exact: true}).fill('Which documents mention reefer RF-17?');
  await page.getByLabel('Allow answer generation (may incur cost)').check();
  await page.getByRole('button', {name: 'Run query', exact: true}).click();
  await page.getByRole('heading', {name: /Saved execution/i}).first().waitFor({timeout: 60000});
  await page.waitForTimeout(1500);
  await shot('new-run', 'New run executed by the worker (fixture model, no provider call)');
  const menus = page.getByRole('button', {name: /^Actions for/});
  await menus.last().click();
  await page.getByRole('menuitem', {name: 'Delete from history'}).click();
  await shot('delete-run-confirm');
  await confirmIn(page).getByRole('button', {name: /Delete/}).last().click();
  await page.waitForTimeout(1200);
  await shot('run-deleted', 'Removed from history; the job stays in Activity');
});

// ---------- 5. Console pages ----------
await flow('console-pages', async (page, shot) => {
  for (const name of ['Overview', 'Activity', 'Impact', 'Setup', 'Developer']) { await go(page, name, 1800); await shot(name.toLowerCase()); }
  await go(page, 'Activity', 1500);
  await page.getByRole('button', {name: /./}).filter({hasText: /…$/}).first().click().catch(() => {});
  await page.waitForTimeout(800);
  await shot('activity-detail', 'Job list + selected job detail with saved receipt');
}, {video: false});

// ---------- 7. Suggestions in text fields ----------
await flow('suggestions', async (page, shot) => {
  const valueOf = async (locator, expected) => page.waitForFunction(([el, want]) => el.value === want, [await locator.elementHandle(), expected], {timeout: 15000});
  // Import: existing document IDs, auto version, duplicate version check
  await go(page, 'Documents');
  await page.getByRole('button', {name: 'Add document', exact: true}).click();
  await page.getByRole('dialog', {name: 'Import document'}).waitFor();
  await page.getByLabel('Document file').setInputFiles({name: 'MQL-APM-002__v3.txt', mimeType: 'text/plain',
    buffer: Buffer.from('MERIDIAN QUAY LOGISTICS CO., LTD.\nFinancial Approval Matrix\nDocument ID: MQL-APM-002 | Version 3\n\n1. Scope\nThresholds updated for 2027.')});
  await page.getByRole('button', {name: 'Upload file', exact: true}).click();
  await page.getByText('MQL-APM-002__v3.txt', {exact: true}).first().waitFor();
  await page.getByRole('button', {name: 'Prepare preview', exact: true}).click();
  await page.getByRole('heading', {name: 'Saved chunk preview'}).waitFor({timeout: 30000});
  const id = page.getByRole('combobox', {name: 'Document ID'}), version = page.getByRole('combobox', {name: 'Version'});
  await id.scrollIntoViewIfNeeded();
  await id.click();
  await page.getByRole('listbox', {name: 'Existing documents'}).getByRole('option').first().waitFor();
  await shot('import-existing-ids', 'Focusing Document ID lists existing documents with title, current version and version count');
  await id.pressSequentially('APM', {delay: 80});
  await page.getByRole('listbox', {name: 'Existing documents'}).getByRole('option', {name: /MQL-APM-002/}).waitFor();
  await page.keyboard.press('ArrowDown');
  await shot('import-filtered', 'Typing filters by ID or title; arrow keys highlight a suggestion');
  await page.keyboard.press('Enter');
  await valueOf(version, 'v3');
  await shot('import-auto-version', 'Choosing an existing ID fills the next free version (v1, v2 exist → v3)');
  await id.fill('MQL-NEW-100');
  await valueOf(version, 'v1');
  await shot('import-new-id', 'A new ID gets v1; the automatic version follows the ID until you edit it');
  await id.fill('MQL-APM-002');
  await valueOf(version, 'v3');
  await version.fill('v2');
  await page.getByText('v2 already exists for MQL-APM-002', {exact: false}).first().waitFor();
  await shot('import-duplicate-version', 'An existing version is rejected before submitting, with the next free label');
  await version.fill('v3');
  for (let i = 0; i < 3 && await page.getByRole('dialog', {name: 'Import document'}).isVisible(); i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(250); }

  // Edit details: titles found in the document, tags used elsewhere
  await page.getByRole('option', {name: /MQL-APM-002/}).first().click();
  await page.getByRole('heading', {name: 'MQL-APM-002', level: 2}).waitFor();
  await page.getByRole('button', {name: 'Edit details', exact: true}).click();
  const edit = confirmIn(page);
  await edit.getByRole('listbox', {name: 'Titles found in the document'}).getByRole('option').first().waitFor();
  await shot('edit-title-ideas', 'Title suggestions come from the opening lines of the document (ALL-CAPS also offered in title case)');
  await edit.getByRole('option', {name: /^Financial Approval Matrix/}).click();
  await edit.getByRole('combobox', {name: 'Tags'}).click();
  await edit.getByRole('listbox', {name: 'Tags used on other documents'}).getByRole('option').first().waitFor();
  await shot('edit-tag-ideas', 'Tag suggestions: tags already used on other documents, most used first');
  await edit.getByRole('button', {name: 'Cancel'}).click();

  // Snapshot label ideas
  await page.getByRole('tab', {name: /Snapshots/}).click();
  await page.getByRole('combobox', {name: 'Snapshot label (optional)'}).click();
  await page.getByRole('listbox', {name: 'Label ideas'}).getByRole('option').first().waitFor();
  await shot('snapshot-label-ideas', 'Snapshot label: one built from the document, version and date, plus labels used before');
  await page.keyboard.press('Escape');

  // Playground: earlier questions
  await go(page, 'Playground');
  await page.getByRole('button', {name: 'New query'}).click();
  await page.getByRole('combobox', {name: 'Question'}).pressSequentially('excursion', {delay: 60});
  await page.getByRole('listbox', {name: 'Earlier questions'}).getByRole('option').first().waitFor();
  await shot('playground-earlier-questions', 'Composer offers earlier questions that contain what you type');
  await page.keyboard.press('Escape');

  // Impact: ID from the name, questions from the Playground
  await go(page, 'Impact');
  await page.getByLabel('Question set name').fill('Cold chain checks');
  await valueOf(page.getByRole('combobox', {name: 'Question set ID'}), 'cold-chain-checks');
  await page.getByRole('combobox', {name: 'Question 1 text'}).click();
  await page.getByRole('listbox', {name: 'Questions asked in the Playground'}).getByRole('option').first().waitFor();
  await shot('impact-id-and-questions', 'Question set ID follows the name; question text offers questions asked in the Playground');
  await page.keyboard.press('Escape');

  // Setup: known endpoints for the provider
  await go(page, 'Setup');
  // The demo workspace is chunk-only, so the provider fields are hidden until that box is cleared (nothing is saved).
  const chunkOnly = page.getByLabel('Chunk-only configuration, without a provider');
  if (await chunkOnly.isChecked()) await chunkOnly.uncheck();
  await page.locator('label', {hasText: /^Provider/}).locator('select').selectOption('openai-compatible');
  await page.getByRole('combobox', {name: 'Base URL'}).click();
  await page.getByRole('listbox', {name: 'Known endpoints'}).getByRole('option').first().waitFor();
  await shot('setup-base-url', 'Base URL suggestions for the chosen provider (nothing is saved until Save candidate)');
});

// ---------- 6. Responsive ----------
for (const [w, h] of [[768, 1024], [390, 844]]) {
  await flow(`responsive-${w}`, async (page, shot) => {
    for (const name of ['Overview', 'Documents', 'Explorer', 'Playground']) { await go(page, name, name === 'Explorer' ? 4500 : 1800); await shot(name.toLowerCase()); }
  }, {width: w, height: h, video: false});
}

fs.writeFileSync(path.join(outDir, 'results.json'), JSON.stringify(results, null, 1));
await browser.close();
