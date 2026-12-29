import { test, expect } from '@playwright/test';
import { api, registerUser, createWorkspace, loginAs, axe, shot, localDate, noHorizontalOverflow } from './helpers';

/**
 * M5: templates, the Higher Education setup, row ↔ task links, the dashboard card and
 * workflow suggestions. All data is synthetic and created by the tests on the local stack.
 */

type RecordType = { id: string; slug: string; name: string; template_key: string | null };
type Rec = { id: string; title: string; version: number; values: Record<string, unknown> };
type Project = { id: string; name: string };

const base = (ws: string) => `/workspaces/${ws}/record-types`;

async function jobsTracker(token: string, ws: string): Promise<RecordType> {
  const list = await api<RecordType[]>('GET', base(ws), token);
  const t = list.data.find((x) => x.template_key === 'job_applications');
  expect(t, 'job applications tracker').toBeTruthy();
  return t!;
}

test('install Job Applications, add an application, create a follow-up task, see it on the board and the dashboard', async ({ page }) => {
  test.setTimeout(240_000);
  const owner = await registerUser('m5-owner');
  const ws = await createWorkspace(owner.token, 'Job hunt WS');
  await loginAs(page, owner.token);

  // Install from the gallery.
  await page.goto(`/workspaces/${ws}/trackers`);
  await page.getByRole('button', { name: 'Use template: Job Applications' }).click();
  await page.waitForURL(/\/trackers\/job-applications$/, { timeout: 30_000 });
  await expect(page.getByRole('heading', { level: 1, name: 'Job Applications' })).toBeVisible();
  const type = await jobsTracker(owner.token, ws);
  const views = await api<{ name: string }[]>('GET', `${base(ws)}/${type.id}/views`, owner.token);
  expect(views.data.map((v) => v.name)).toEqual(['Active pipeline', 'Follow-ups due', 'Applied in the last 30 days', 'Offers', 'Archive']);

  // Add an application from the new-row line.
  const newRow = page.getByLabel('New row: Company');
  await newRow.fill('Synthetic Co');
  await newRow.press('Enter');
  await expect(page.getByRole('grid').getByText('Synthetic Co', { exact: true })).toBeVisible();

  // In the drawer: follow-up today, then "Create follow-up task".
  await page.getByRole('button', { name: 'Open Synthetic Co' }).click({ force: true });
  const drawer = page.getByRole('dialog', { name: 'Synthetic Co' });
  await expect(drawer).toBeVisible();
  const followUp = drawer.getByLabel('Follow-up date', { exact: true });
  await followUp.fill('today');
  await followUp.press('Enter');
  await expect.poll(async () => {
    const r = await api<{ data: Rec[] }>('GET', `${base(ws)}/${type.id}/records`, owner.token);
    return r.data.data[0]?.values.follow_up_on;
  }, { timeout: 30_000 }).toBe(localDate());

  await drawer.getByRole('button', { name: 'Create follow-up task' }).click();
  const dlg = page.getByRole('dialog', { name: 'Create task' });
  await expect(dlg.getByLabel('Title')).toHaveValue('Follow up: Synthetic Co');
  await expect(dlg.getByLabel('Due date')).toHaveValue(localDate());
  expect(await axe(page, 'm5-create-task-dialog')).toEqual([]);
  await dlg.getByRole('button', { name: 'Create task' }).click();
  await expect(dlg).toBeHidden();
  const linked = drawer.getByRole('list', { name: 'Linked tasks' });
  await expect(linked.getByRole('link', { name: 'Follow up: Synthetic Co' })).toBeVisible();
  expect(await axe(page, 'm5-drawer-links')).toEqual([]);
  await shot(page, 'm5-drawer-links');

  // The task went to a "Job search" project, made on first use.
  const projects = await api<Project[]>('GET', `/workspaces/${ws}/projects`, owner.token);
  const jobSearch = projects.data.find((p) => p.name === 'Job search');
  expect(jobSearch, 'Job search project').toBeTruthy();

  // Task board.
  await page.keyboard.press('Escape');
  await page.goto(`/workspaces/${ws}/projects/${jobSearch!.id}`);
  await expect(page.getByText('Follow up: Synthetic Co').first()).toBeVisible();

  // Task modal shows the linked row.
  await page.getByText('Follow up: Synthetic Co').first().click();
  const chip = page.getByRole('link', { name: /Synthetic Co in Job Applications/ });
  await expect(chip).toBeVisible();

  // Dashboard: the task is due today, and the row's follow-up is on the card.
  await page.goto(`/workspaces/${ws}/dashboard`);
  await expect(page.getByText('Follow up: Synthetic Co').first()).toBeVisible();
  const card = page.getByRole('region', { name: /Follow-ups & deadlines/ });
  await expect(card.getByRole('link', { name: /Synthetic Co/ })).toBeVisible();
  await expect(card.getByText('Today')).toBeVisible();
  expect(await axe(page, 'm5-dashboard')).toEqual([]);
  await shot(page, 'm5-dashboard');
  await card.getByRole('link', { name: /Synthetic Co/ }).click();
  await expect(page.getByRole('dialog', { name: 'Synthetic Co' })).toBeVisible();
});

test('marking an application Applied suggests a follow-up a week later', async ({ page }) => {
  test.setTimeout(180_000);
  const owner = await registerUser('m5-suggest');
  const ws = await createWorkspace(owner.token, 'Suggest WS');
  const inst = await api<RecordType>('POST', `/workspaces/${ws}/record-templates/job_applications/install`, owner.token, {});
  expect(inst.status).toBe(201);
  const row = await api<Rec>('POST', `${base(ws)}/${inst.data.id}/records`, owner.token, { values: { company: 'Suggest Co', stage: 'opt_stage_saved' } });
  expect(row.status).toBe(201);
  await loginAs(page, owner.token);

  await page.goto(`/workspaces/${ws}/trackers/${inst.data.slug}`);
  await page.getByRole('button', { name: 'Open Suggest Co' }).click({ force: true });
  const drawer = page.getByRole('dialog', { name: 'Suggest Co' });
  await drawer.getByRole('button', { name: /^Stage:/ }).click();
  await page.getByRole('option', { name: 'Applied' }).click();

  await page.getByRole('button', { name: 'Set follow-up' }).click();
  await expect.poll(async () => (await api<Rec>('GET', `${base(ws)}/${inst.data.id}/records/${row.data.id}`, owner.token)).data.values, { timeout: 30_000 })
    .toMatchObject({ stage: 'opt_stage_applied', applied_on: localDate(), follow_up_on: localDate(7) });
  // The drawer picked up the new version: a further edit saves without a conflict.
  await expect(drawer.getByLabel('Follow-up date', { exact: true })).toHaveValue(localDate(7));
  const role = drawer.getByLabel('Role', { exact: true });
  await role.fill('Engineer');
  await role.press('Enter');
  await expect.poll(async () => (await api<Rec>('GET', `${base(ws)}/${inst.data.id}/records/${row.data.id}`, owner.token)).data.title, { timeout: 30_000 })
    .toBe('Suggest Co · Engineer');
});

test('Higher Education setup makes one workspace with two trackers; scholarship document tasks', async ({ page }) => {
  test.setTimeout(240_000);
  const owner = await registerUser('m5-higher');
  const ws = await createWorkspace(owner.token, 'Start WS');
  await loginAs(page, owner.token);

  await page.goto(`/workspaces/${ws}/trackers`);
  await page.getByRole('button', { name: 'Set up Higher Education' }).click();
  await page.waitForURL((u) => /^\/workspaces\/[0-9a-f-]+\/trackers$/.test(u.pathname) && !u.pathname.includes(ws), { timeout: 30_000 });
  const higher = page.url().match(/workspaces\/([0-9a-f-]+)\/trackers/)![1];
  expect(higher).not.toBe(ws);
  await expect(page.getByRole('button', { name: /Global Scholarships/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /University Applications/ })).toBeVisible();
  expect(await axe(page, 'm5-higher-education-trackers')).toEqual([]);

  // A second setup is refused and points at the first.
  const again = await api<{ workspace_id: string }>('POST', '/higher-education/setup', owner.token, {});
  expect(again.status).toBe(409);
  expect(again.data.workspace_id).toBe(higher);

  // Missing documents become tasks in Application Preparation.
  const types = await api<RecordType[]>('GET', base(higher), owner.token);
  const grants = types.data.find((t) => t.template_key === 'global_scholarships')!;
  const r = await api<Rec>('POST', `${base(higher)}/${grants.id}/records`, owner.token, { values: {
    scholarship: 'Synthetic Grant', status: 'opt_status_preparing', deadline: localDate(20),
    documents_required: ['opt_doc_cv', 'opt_doc_transcript', 'opt_doc_passport'], documents_ready: ['opt_doc_cv'],
  } });
  expect(r.status).toBe(201);
  await page.goto(`/workspaces/${higher}/trackers/${grants.slug}`);
  await page.getByRole('button', { name: 'Open Synthetic Grant' }).click({ force: true });
  const drawer = page.getByRole('dialog', { name: 'Synthetic Grant' });
  await drawer.getByRole('button', { name: 'Create 2 document tasks' }).click();
  const linked = drawer.getByRole('list', { name: 'Linked tasks' });
  await expect(linked.getByRole('link')).toHaveCount(2);
  await expect(linked.getByRole('link', { name: 'Transcript: Synthetic Grant' })).toBeVisible();
  await expect(drawer.getByRole('button', { name: /document task/ })).toHaveCount(0);

  const projects = await api<Project[]>('GET', `/workspaces/${higher}/projects`, owner.token);
  expect(projects.data.map((p) => p.name)).toEqual(['Application Preparation']);
});

test('M5 screens pass axe in light and dark and fit 360 px', async ({ browser }) => {
  test.setTimeout(240_000);
  const owner = await registerUser('m5-a11y');
  const ws = await createWorkspace(owner.token, 'A11y M5 WS');
  const report: Record<string, unknown> = {};

  for (const scheme of ['light', 'dark'] as const) {
    const ctx = await browser.newContext({ colorScheme: scheme, viewport: { width: 1366, height: 900 } });
    const page = await ctx.newPage();
    await loginAs(page, owner.token);
    await page.goto(`/workspaces/${ws}/trackers`);
    await expect(page.getByRole('button', { name: 'Use template: Job Applications' })).toBeVisible();
    if (scheme === 'dark') await expect(page.locator('html')).toHaveClass(/dark/);
    report[`${scheme}-gallery`] = await axe(page, `${scheme}-m5-gallery`);
    await shot(page, `${scheme}-m5-gallery`);
    await ctx.close();
  }

  const inst = await api<RecordType>('POST', `/workspaces/${ws}/record-templates/job_applications/install`, owner.token, {});
  await api('POST', `${base(ws)}/${inst.data.id}/records`, owner.token, { values: { company: 'Narrow Co', follow_up_on: localDate(-2) } });
  const ctx = await browser.newContext({ viewport: { width: 360, height: 780 } });
  const page = await ctx.newPage();
  await loginAs(page, owner.token);
  await page.goto(`/workspaces/${ws}/trackers`);
  await expect(page.getByRole('main').getByText('Job Applications').first()).toBeVisible();
  report['360-trackers'] = await noHorizontalOverflow(page);
  await page.goto(`/workspaces/${ws}/dashboard`);
  const card = page.getByRole('region', { name: /Follow-ups & deadlines/ });
  await expect(card.getByText('2 days overdue')).toBeVisible();
  report['360-dashboard'] = await noHorizontalOverflow(page);
  report['360-dashboard-axe'] = await axe(page, '360-m5-dashboard');
  await shot(page, '360-m5-dashboard');
  await ctx.close();

  for (const [k, v] of Object.entries(report)) expect(v, k).toEqual(k.startsWith('360-') && !k.endsWith('axe') ? null : []);
});
