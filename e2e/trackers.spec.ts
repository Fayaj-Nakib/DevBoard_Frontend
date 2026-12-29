import { test, expect, type Page } from '@playwright/test';
import { api, registerUser, createWorkspace, createProject, loginAs, axe, shot, noHorizontalOverflow } from './helpers';

/**
 * M4 tracker UI: building a tracker, keyboard-only data entry, inline editing, filters, sort,
 * search, saved views, sharing, conflicts, accessibility and the task-modal regression.
 * All data is synthetic and created by the tests on the local stack.
 */

type Field = { id: string; key: string; label: string; type: string; config: { options?: { id: string; label: string }[] } };
type RecordType = { id: string; slug: string; name: string; fields: Field[] };
type Rec = { id: string; title: string; version: number; values: Record<string, unknown> };

const base = (ws: string) => `/workspaces/${ws}/record-types`;

async function apiTracker(token: string, ws: string, name = 'Applications'): Promise<RecordType> {
  const r = await api<RecordType>('POST', base(ws), token, {
    name,
    icon: 'briefcase',
    fields: [
      { label: 'Company', type: 'text', required: true },
      { label: 'Status', type: 'select', config: { options: [{ label: 'Applied' }, { label: 'Interview' }, { label: 'Offer', group: 'closed' }] } },
      { label: 'Score', type: 'number' },
      { label: 'Salary', type: 'money', config: { currency: 'BDT' } },
      { label: 'Deadline', type: 'date' },
    ],
  });
  expect(r.status, JSON.stringify(r.data)).toBe(201);
  return r.data;
}

async function rows(token: string, ws: string, typeId: string, query = ''): Promise<Rec[]> {
  const r = await api<{ data: Rec[] }>('GET', `${base(ws)}/${typeId}/records?per_page=200${query}`, token);
  expect(r.status).toBe(200);
  return r.data.data;
}

const grid = (page: Page) => page.getByRole('grid');
/** Body rows of the grid, in display order, as their title text. */
async function titles(page: Page): Promise<string[]> {
  return grid(page).locator('tbody tr').evaluateAll((trs) =>
    trs.map((tr) => (tr.querySelectorAll('td')[1]?.textContent ?? '').trim()).filter(Boolean));
}

async function addColumn(page: Page, label: string, typeLabel: string, options: string[] = []) {
  await page.getByRole('button', { name: 'Add column' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Add a column' });
  await dialog.getByLabel('Column name').fill(label);
  await dialog.getByLabel('Type').selectOption({ label: typeLabel });
  for (let i = 0; i < options.length; i++) {
    await dialog.getByRole('button', { name: 'Add option' }).click();
    await dialog.getByLabel(`Option ${i + 1} name`).fill(options[i]);
  }
  await dialog.getByRole('button', { name: 'Add column' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText(label, { exact: true }).first()).toBeVisible();
}

test('build a tracker with 8 columns, enter 20 rows by keyboard and edit inline', async ({ page }) => {
  test.setTimeout(300_000);
  const owner = await registerUser('trk-owner');
  const ws = await createWorkspace(owner.token, 'Tracker WS');
  await loginAs(page, owner.token);

  // Create the tracker in the UI.
  await page.goto(`/workspaces/${ws}/trackers`);
  await page.getByRole('button', { name: 'New tracker' }).first().click();
  const dlg = page.getByRole('dialog', { name: 'New tracker' });
  await dlg.getByLabel('Tracker name').fill('Job applications');
  await dlg.getByLabel('What does each row describe?').fill('Company');
  await dlg.getByRole('radio', { name: 'Briefcase' }).click();
  await dlg.getByRole('button', { name: 'Create tracker' }).click();
  await expect(page.getByRole('heading', { name: 'Job applications' })).toBeVisible();

  // Seven more columns through the field editor: 8 in all.
  await page.getByRole('link', { name: 'Fields' }).click();
  await addColumn(page, 'Status', 'Single select', ['Applied', 'Interview', 'Offer']);
  await addColumn(page, 'Score', 'Number');
  await addColumn(page, 'Salary', 'Money');
  await addColumn(page, 'Deadline', 'Date');
  await addColumn(page, 'Remote', 'Checkbox');
  await addColumn(page, 'Link', 'URL');
  await addColumn(page, 'Tags', 'Multi select', ['Backend', 'Frontend']);

  const list = await api<RecordType[]>('GET', base(ws), owner.token);
  const type = list.data.find((t) => t.name === 'Job applications')!;
  const full = (await api<RecordType>('GET', `${base(ws)}/${type.id}`, owner.token)).data;
  expect(full.fields.map((f) => f.label)).toEqual(['Company', 'Status', 'Score', 'Salary', 'Deadline', 'Remote', 'Link', 'Tags']);

  // Back to the table; from here on, keyboard only.
  await page.goto(`/workspaces/${ws}/trackers/${full.slug}`);
  const newRow = page.getByLabel('New row: Company');
  await newRow.focus();
  for (let i = 1; i <= 20; i++) {
    const name = `Company ${String(i).padStart(2, '0')}`;
    await page.keyboard.type(name);
    await page.keyboard.press('Enter');
    await expect(grid(page).getByText(name, { exact: true })).toBeVisible();
    await expect(newRow).toBeFocused();
  }
  expect(await rows(owner.token, ws, full.id)).toHaveLength(20);

  // Inline edit row 1 by keyboard: Ctrl+Home goes to the first cell (select column).
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('ArrowRight'); // Company
  await page.keyboard.press('ArrowRight'); // Status
  await page.keyboard.press('Enter');
  await page.keyboard.type('Interv');
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowRight'); // Score (after saving, focus moved down a row)
  await page.keyboard.press('ArrowUp');
  await page.keyboard.type('42');
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowRight'); // Salary
  await page.keyboard.press('Enter');
  await page.keyboard.type('85,000');
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowRight'); // Deadline
  await page.keyboard.type('+7d');
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowRight'); // Remote
  await page.keyboard.press(' ');
  await page.keyboard.press('ArrowRight'); // Link
  await page.keyboard.type('https://example.test/job');
  await page.keyboard.press('Tab'); // Tab saves and moves right
  await page.keyboard.press('Enter'); // Tags
  await page.keyboard.type('Back');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Control+Enter'); // multi select: Ctrl+Enter saves the set (Esc cancels)

  const byKey = Object.fromEntries(full.fields.map((f) => [f.label, f]));
  await expect.poll(async () => {
    const r = (await rows(owner.token, ws, full.id)).find((x) => x.title === 'Company 01')!;
    return {
      status: r.values[byKey.Status.key], score: r.values[byKey.Score.key], salary: r.values[byKey.Salary.key],
      deadline: typeof r.values[byKey.Deadline.key], remote: r.values[byKey.Remote.key],
      link: r.values[byKey.Link.key], tags: r.values[byKey.Tags.key],
    };
  }, { timeout: 60_000 }).toEqual({
    status: byKey.Status.config.options!.find((o) => o.label === 'Interview')!.id,
    score: 42,
    salary: { amount: '85000.00', currency: 'BDT' },
    deadline: 'string',
    remote: true,
    link: 'https://example.test/job',
    tags: [byKey.Tags.config.options!.find((o) => o.label === 'Backend')!.id],
  });
  await shot(page, 'tracker-keyboard-entry');
  // The sidebar count catches up with the rows added.
  await expect(page.getByRole('link', { name: /Job applications/ }).first()).toContainText('20');
});

/* ── Filters, sort, search, saved views, sharing ─────────────────────────── */

const SEED: [string, string | null, number][] = [
  ['Alpha Labs', 'Interview', 80], ['Beta Labs', 'Offer', 80], ['Gamma Labs', 'Applied', 90],
  ['Delta Labs', 'Interview', 40], ['Epsilon Corp', 'Offer', 95], ['Zeta Labs', 'Offer', 60],
  ['Eta Labs', 'Interview', 55], ['Theta Labs', null, 70], ['Iota Corp', 'Interview', 99],
  ['Kappa Labs', 'Offer', 50],
];

async function seed(token: string, ws: string, type: RecordType) {
  const f = Object.fromEntries(type.fields.map((x) => [x.label, x]));
  const opt = (label: string) => f.Status.config.options!.find((o) => o.label === label)!.id;
  const made: Rec[] = [];
  for (const [name, status, score] of SEED) {
    const values: Record<string, unknown> = { [f.Company.key]: name, [f.Score.key]: score };
    if (status) values[f.Status.key] = opt(status);
    const r = await api<Rec>('POST', `${base(ws)}/${type.id}/records`, token, { values });
    expect(r.status, JSON.stringify(r.data)).toBe(201);
    made.push(r.data);
  }
  return { f, made };
}

// (Interview or Offer) and Score >= 50, search "Labs", sorted Score desc then Company desc.
const EXPECTED = ['Beta Labs', 'Alpha Labs', 'Zeta Labs', 'Eta Labs', 'Kappa Labs'];

test('two filter rules, two sort keys and search; a saved view survives a reload and is shared', async ({ page, browser }) => {
  test.setTimeout(240_000);
  const owner = await registerUser('view-owner');
  const member = await registerUser('view-member');
  const ws = await createWorkspace(owner.token, 'Views WS');
  expect((await api('POST', `/workspaces/${ws}/members`, owner.token, { email: member.email, role: 'member' })).status).toBeLessThan(300);
  const type = await apiTracker(owner.token, ws);
  await seed(owner.token, ws, type);

  await loginAs(page, owner.token);
  await page.goto(`/workspaces/${ws}/trackers/${type.slug}`);
  await expect(grid(page).getByText('Kappa Labs')).toBeVisible();

  // Filter: two rules.
  await page.getByRole('button', { name: 'Filter' }).click();
  await page.getByRole('button', { name: 'Add rule' }).click();
  await page.getByLabel('Rule 1 column').selectOption({ label: 'Status' });
  await page.getByLabel('Rule 1 condition').selectOption({ label: 'is any of' });
  const values = page.getByRole('group', { name: 'Rule 1 value' });
  await values.getByText('Interview', { exact: true }).click();
  await values.getByText('Offer', { exact: true }).click();
  await page.getByRole('button', { name: 'Add rule' }).click();
  await page.getByLabel('Rule 2 column').selectOption({ label: 'Score' });
  await page.getByLabel('Rule 2 condition').selectOption({ label: '≥' });
  await page.getByLabel('Rule 2 value').fill('50');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Filter, 2 rules applied' })).toBeVisible();

  // Sort: two keys.
  await page.getByRole('button', { name: 'Sort' }).click();
  await page.getByRole('button', { name: 'Add sort' }).click();
  await page.getByLabel('Sort key 1', { exact: true }).selectOption({ label: 'Score' });
  await page.getByLabel('Sort key 1 direction').selectOption('desc');
  await page.getByRole('button', { name: 'Add sort' }).click();
  await page.getByLabel('Sort key 2', { exact: true }).selectOption({ label: 'Company' });
  await page.getByLabel('Sort key 2 direction').selectOption('desc');
  await page.keyboard.press('Escape');

  // Search.
  await page.getByLabel('Search Applications').fill('Labs');
  await expect.poll(() => titles(page)).toEqual(EXPECTED);
  expect(page.url()).toContain('q=Labs');

  // Save as a shared view.
  await page.getByRole('button', { name: 'Save view…' }).click();
  const dlg = page.getByRole('dialog', { name: 'Save as a new view' });
  await dlg.getByLabel('View name').fill('Hot leads');
  await dlg.getByRole('switch', { name: 'Share with the workspace' }).click();
  await dlg.getByRole('button', { name: 'Save view' }).click();
  await expect(page.getByRole('button', { name: 'View: Hot leads' })).toBeVisible();
  await expect(page).toHaveURL(/[?&]v=/);
  await shot(page, 'tracker-saved-view');

  // Reload: same view, same rows in the same order, nothing unsaved.
  await page.reload();
  await expect(page.getByRole('button', { name: 'View: Hot leads' })).toBeVisible();
  await expect.poll(() => titles(page)).toEqual(EXPECTED);

  // Opening the tracker fresh opens the shared view too.
  await page.goto(`/workspaces/${ws}/trackers/${type.slug}`);
  await expect(page.getByRole('button', { name: 'View: Hot leads' })).toBeVisible();
  await expect.poll(() => titles(page)).toEqual(EXPECTED);

  // Another member sees the shared view and the same table, but can't edit the view itself.
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const other = await ctx.newPage();
  await loginAs(other, member.token);
  await other.goto(`/workspaces/${ws}/trackers/${type.slug}`);
  await expect(other.getByRole('button', { name: 'View: Hot leads' })).toBeVisible();
  await expect.poll(() => titles(other)).toEqual(EXPECTED);
  await other.getByRole('button', { name: 'View: Hot leads' }).click();
  await expect(other.getByRole('menuitem', { name: 'Rename or share…' })).toHaveCount(0);
  await expect(other.getByRole('menuitem', { name: 'Save as new view…' })).toBeVisible();
  await ctx.close();

  const views = await api<{ name: string; is_shared: boolean }[]>('GET', `${base(ws)}/${type.id}/views`, member.token);
  expect(views.data.map((v) => [v.name, v.is_shared])).toEqual([['Hot leads', true]]);
});

/* ── Conflicts ────────────────────────────────────────────────────────────── */

test('a stale inline edit gets a conflict message and shows the other change', async ({ page }) => {
  const owner = await registerUser('conflict-owner');
  const ws = await createWorkspace(owner.token, 'Conflict WS');
  const type = await apiTracker(owner.token, ws);
  const { f, made } = await seed(owner.token, ws, type);
  const alpha = made[0];

  await loginAs(page, owner.token);
  await page.goto(`/workspaces/${ws}/trackers/${type.slug}`);
  await expect(grid(page).getByText('Alpha Labs')).toBeVisible();

  // Someone else changes the row after the table loaded.
  const other = await api<Rec>('PATCH', `${base(ws)}/${type.id}/records/${alpha.id}`, owner.token,
    { values: { [f.Score.key]: 11 }, expected_version: alpha.version });
  expect(other.status).toBe(200);

  const row = grid(page).getByRole('row', { name: /Alpha Labs/ });
  await row.getByRole('gridcell').nth(3).click(); // select, Company, Status, Score
  await page.keyboard.type('77');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Someone else changed this row')).toBeVisible();
  await expect(row.getByRole('gridcell').nth(3)).toHaveText('11');
  const fresh = await api<Rec>('GET', `${base(ws)}/${type.id}/records/${alpha.id}`, owner.token);
  expect(fresh.data.values[f.Score.key]).toBe(11);
});

/* ── Accessibility, small screens, keyboard only ─────────────────────────── */

test('tracker pages pass axe in light and dark', async ({ browser }) => {
  test.setTimeout(300_000);
  const owner = await registerUser('a11y-owner');
  const ws = await createWorkspace(owner.token, 'A11y WS');
  const type = await apiTracker(owner.token, ws);
  await seed(owner.token, ws, type);
  const report: Record<string, unknown> = {};

  for (const scheme of ['light', 'dark'] as const) {
    const ctx = await browser.newContext({ colorScheme: scheme, viewport: { width: 1366, height: 900 } });
    const page = await ctx.newPage();
    await loginAs(page, owner.token);

    await page.goto(`/workspaces/${ws}/trackers`);
    await expect(page.getByText('Applications').first()).toBeVisible();
    if (scheme === 'dark') await expect(page.locator('html')).toHaveClass(/dark/);
    report[`${scheme}-list`] = await axe(page, `${scheme}-trackers-list`);
    await page.getByRole('button', { name: 'New tracker' }).first().click();
    report[`${scheme}-new`] = await axe(page, `${scheme}-new-tracker-dialog`);
    await page.keyboard.press('Escape');

    await page.goto(`/workspaces/${ws}/trackers/${type.slug}`);
    await expect(grid(page).getByText('Alpha Labs')).toBeVisible();
    report[`${scheme}-table`] = await axe(page, `${scheme}-tracker-table`);
    await shot(page, `${scheme}-tracker-table`);
    await page.getByRole('button', { name: 'Filter' }).click();
    await page.getByRole('button', { name: 'Add rule' }).click();
    report[`${scheme}-filter`] = await axe(page, `${scheme}-tracker-filter`);
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Open Alpha Labs' }).click({ force: true });
    await expect(page.getByRole('dialog', { name: 'Alpha Labs' })).toBeVisible();
    report[`${scheme}-drawer`] = await axe(page, `${scheme}-tracker-drawer`);
    await shot(page, `${scheme}-tracker-drawer`);
    await page.keyboard.press('Escape');

    await page.goto(`/workspaces/${ws}/trackers/${type.slug}/settings`);
    await expect(page.getByRole('button', { name: 'Add column' })).toBeVisible();
    report[`${scheme}-settings`] = await axe(page, `${scheme}-tracker-settings`);
    await page.getByRole('button', { name: 'Add column' }).click();
    await page.getByLabel('Type', { exact: true }).selectOption({ label: 'Single select' });
    await page.getByRole('button', { name: 'Add option' }).click();
    report[`${scheme}-field-editor`] = await axe(page, `${scheme}-field-editor`);
    await ctx.close();
  }
  for (const [k, v] of Object.entries(report)) expect(v, k).toEqual([]);
});

test('at 360 px the tracker shows cards without sideways scrolling', async ({ page }) => {
  const owner = await registerUser('narrow-owner');
  const ws = await createWorkspace(owner.token, 'Narrow WS');
  const type = await apiTracker(owner.token, ws);
  await seed(owner.token, ws, type);
  await page.setViewportSize({ width: 360, height: 780 });
  await loginAs(page, owner.token);
  await page.goto(`/workspaces/${ws}/trackers/${type.slug}`);
  const cards = page.getByRole('list', { name: 'Applications rows' });
  await expect(cards.getByText('Alpha Labs')).toBeVisible();
  await expect(page.getByRole('grid')).toHaveCount(0);
  expect(await noHorizontalOverflow(page)).toBeNull();
  expect(await axe(page, 'narrow-tracker-cards')).toEqual([]);
  await shot(page, 'narrow-tracker-cards');

  // A card opens the row.
  await cards.getByText('Alpha Labs').click();
  await expect(page.getByRole('dialog', { name: 'Alpha Labs' })).toBeVisible();
  expect(await noHorizontalOverflow(page)).toBeNull();
});

test('keyboard only: palette to tracker, grid, drawer, select and archive', async ({ page }) => {
  test.setTimeout(240_000);
  const owner = await registerUser('kbd-owner');
  const ws = await createWorkspace(owner.token, 'Keyboard WS');
  const project = await createProject(owner.token, ws, 'Keyboard project');
  const type = await apiTracker(owner.token, ws);
  await seed(owner.token, ws, type);
  await loginAs(page, owner.token);

  // Command palette from a project page.
  await page.goto(`/workspaces/${ws}/projects/${project}`);
  await expect(page.getByText('Keyboard project').first()).toBeVisible();
  await page.keyboard.press('Control+k');
  await page.keyboard.type('Applic');
  await expect(page.getByText('Go to Applications')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Applications' })).toBeVisible();
  await expect(grid(page).getByText('Alpha Labs')).toBeVisible();

  // Tab reaches the grid; there is one tab stop in it.
  let inGrid = false;
  let tabs = 0;
  while (tabs < 120 && !inGrid) {
    await page.keyboard.press('Tab');
    tabs++;
    inGrid = await page.evaluate(() => !!document.activeElement?.closest('[role="grid"] tbody'));
  }
  test.info().annotations.push({ type: 'tabs-to-grid', description: String(tabs) });
  console.log(`tabs to reach the grid: ${tabs}`);
  expect(inGrid).toBe(true);
  expect(await grid(page).locator('tbody [tabindex="0"]').count()).toBe(1);

  // Shift+Enter opens the row; Esc closes and focus comes back to the grid.
  const [first, second] = await titles(page);
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+Enter');
  const drawer = page.getByRole('dialog', { name: first });
  await expect(drawer).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('[role="grid"]'))).toBe(true);

  // Select two rows from the select column, then archive them from the bulk bar.
  await page.keyboard.press('Home');
  await page.keyboard.press(' ');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press(' ');
  const bar = page.getByRole('region', { name: 'Selected rows' });
  await expect(bar).toContainText('2 selected');
  let onArchive = false;
  for (let i = 0; i < 30 && !onArchive; i++) {
    await page.keyboard.press('Shift+Tab');
    onArchive = await page.evaluate(() => document.activeElement?.textContent?.trim() === 'Archive');
  }
  expect(onArchive).toBe(true);
  await page.keyboard.press('Enter');
  await expect(page.getByText('Archived 2 rows')).toBeVisible();
  await expect(grid(page).getByText(first, { exact: true })).toHaveCount(0);
  await expect(grid(page).getByText(second, { exact: true })).toHaveCount(0);
  const left = (await rows(owner.token, ws, type.id)).map((r) => r.title);
  expect(left).toHaveLength(SEED.length - 2);
  expect(left).not.toContain(first);
  expect(left).not.toContain(second);
  const archived = (await rows(owner.token, ws, type.id, '&archived=only')).map((r) => r.title).sort();
  expect(archived).toEqual([first, second].sort());
});

/* ── Permissions ─────────────────────────────────────────────────────────── */

test('guests get no tracker access in the API or the UI', async ({ page }) => {
  const owner = await registerUser('guest-owner');
  const guest = await registerUser('guest-user');
  const ws = await createWorkspace(owner.token, 'Guest WS');
  expect((await api('POST', `/workspaces/${ws}/members`, owner.token, { email: guest.email, role: 'guest' })).status).toBeLessThan(300);
  const type = await apiTracker(owner.token, ws);
  for (const [m, url] of [['GET', base(ws)], ['GET', `${base(ws)}/${type.id}`], ['GET', `${base(ws)}/${type.id}/records`], ['GET', `${base(ws)}/${type.id}/views`]] as const) {
    expect((await api(m, url, guest.token)).status, url).toBe(403);
  }
  expect((await api('POST', `${base(ws)}/${type.id}/records`, guest.token, { values: {} })).status).toBe(403);

  await loginAs(page, guest.token);
  await page.goto(`/workspaces/${ws}/trackers`);
  await expect(page.getByText('Guests don’t have access to trackers in this workspace.')).toBeVisible();
  await expect(page.getByRole('link', { name: /Trackers/ })).toHaveCount(0);
  await page.goto(`/workspaces/${ws}/trackers/${type.slug}`);
  await expect(page.getByRole('grid')).toHaveCount(0);
  await expect(page.getByText('Applications', { exact: true })).toHaveCount(0);
});

/* ── Task modal regression: custom fields now use the shared inputs ──────── */

test('task custom fields still load and save through the shared field inputs', async ({ page }) => {
  const owner = await registerUser('cf-owner');
  const ws = await createWorkspace(owner.token, 'CF WS');
  const project = await createProject(owner.token, ws, 'CF project');
  const defs: Record<string, string> = {};
  for (const [name, field_type, options] of [
    ['Notes', 'text', undefined], ['Points', 'number', undefined], ['Due on', 'date', undefined],
    ['Stage', 'select', ['Draft', 'Review', 'Final']], ['Blocked', 'checkbox', undefined],
  ] as const) {
    const r = await api<{ id: string }>('POST', `/workspaces/${ws}/projects/${project}/custom-fields`, owner.token, { name, field_type, options });
    expect(r.status, JSON.stringify(r.data)).toBe(201);
    defs[name] = r.data.id;
  }
  const task = await api<{ id: string }>('POST', `/workspaces/${ws}/projects/${project}/tasks`, owner.token, { title: 'Field task' });
  expect((await api('PUT', `/tasks/${task.data.id}/custom-fields`, owner.token, {
    values: { [defs.Notes]: 'first', [defs.Points]: '3', [defs['Due on']]: '2027-01-15', [defs.Stage]: 'Draft', [defs.Blocked]: '0' },
  })).status).toBeLessThan(300);

  const crashes: string[] = [];
  page.on('pageerror', (e) => crashes.push(`${e.message}\n${e.stack ?? ''}`));
  await loginAs(page, owner.token);
  await page.goto(`/workspaces/${ws}/projects/${project}`);
  await page.getByText('Field task').first().click();
  const panel = page.getByRole('dialog', { name: /Field task/ });
  // Regression: the modal read `field_definition`, but the API sends `definition`, so any
  // task with a custom-field value crashed the modal into the error boundary.
  await expect(panel.getByText('Custom fields')).toBeVisible();
  expect(crashes, crashes.join('\n')).toEqual([]);
  await expect(panel.getByLabel('Notes', { exact: true })).toHaveValue('first');
  await expect(panel.getByLabel('Points', { exact: true })).toHaveValue('3');
  await expect(panel.getByLabel('Due on', { exact: true })).toHaveValue('2027-01-15');
  await expect(panel.getByRole('button', { name: 'Stage' })).toContainText('Draft');

  await panel.getByLabel('Notes', { exact: true }).fill('second');
  await panel.getByLabel('Points', { exact: true }).fill('1,250');
  await panel.getByLabel('Due on', { exact: true }).fill('2027-02-01');
  await panel.getByRole('button', { name: 'Stage' }).click();
  await page.getByRole('option', { name: /Review/ }).click();
  await panel.getByRole('checkbox', { name: 'Blocked' }).click();
  await panel.getByRole('button', { name: 'Save fields' }).click();
  await expect(panel.getByRole('button', { name: 'Save fields' })).toBeHidden();
  expect(await axe(page, 'task-modal-custom-fields')).toEqual([]);

  const got = await api<{ custom_field_values: { value: string; definition: { id: string } }[] }>(
    'GET', `/workspaces/${ws}/projects/${project}/tasks/${task.data.id}`, owner.token);
  const byId = Object.fromEntries(got.data.custom_field_values.map((v) => [v.definition.id, v.value]));
  expect(crashes, crashes.join('\n')).toEqual([]);
  expect(byId).toEqual({ [defs.Notes]: 'second', [defs.Points]: '1250', [defs['Due on']]: '2027-02-01', [defs.Stage]: 'Review', [defs.Blocked]: '1' });
});
