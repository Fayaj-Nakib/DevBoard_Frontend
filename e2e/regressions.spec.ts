import { test, expect, type Page } from '@playwright/test';
import { api, registerUser, createWorkspace, createProject, loginAs, localDate } from './helpers';

/**
 * Regressions for the production audit defects (M1): command palette, legal pages,
 * overdue rules, sprint in List view, task panel width and stray 4xx/5xx and console errors.
 * Synthetic data only.
 */
test.describe.configure({ mode: 'serial' });

let owner: Awaited<ReturnType<typeof registerUser>>;
let ws: string;
let project: string;

test.beforeAll(async () => {
  owner = await registerUser('regress');
  ws = await createWorkspace(owner.token, 'Regression WS');
  project = await createProject(owner.token, ws, 'Regression Project');
  const sprint = await api<{ id: string }>('POST', `/workspaces/${ws}/projects/${project}/sprints`, owner.token, {
    name: 'Regression sprint', start_date: localDate(-3), end_date: localDate(3),
  });
  expect(sprint.status).toBe(201);
  const base = `/workspaces/${ws}/projects/${project}/tasks`;
  await api('POST', base, owner.token, { title: 'Sprint task alpha', sprint_id: sprint.data.id, due_date: localDate(1) });
  await api('POST', base, owner.token, { title: 'Late task bravo', due_date: localDate(-2) });
  const done = await api<{ id: string }>('POST', base, owner.token, { title: 'Done late task charlie', due_date: localDate(-2) });
  await api('PATCH', `${base}/${done.data.id}`, owner.token, { status: 'done' });
});

/** Collect console errors and failed API calls while a page is in use. */
function watch(page: Page) {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(`pageerror: ${String(e).slice(0, 200)}`));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`console: ${m.text().slice(0, 200)}`); });
  page.on('response', (r) => {
    if (r.status() >= 400 && r.url().includes('/api/')) problems.push(`${r.status()} ${r.request().method()} ${r.url()}`);
  });
  return problems;
}

test('D1: the command palette opens, searches and closes without errors', async ({ page }) => {
  const problems = watch(page);
  await loginAs(page, owner.token);
  await page.goto(`/workspaces/${ws}/projects/${project}`);
  await expect(page.getByText('Sprint task alpha').first()).toBeVisible();
  await page.keyboard.press('Control+k');
  const input = page.getByPlaceholder('Search tasks, projects, members…');
  await expect(input).toBeVisible();
  await input.fill('bravo');
  await expect(page.getByRole('option', { name: /Late task bravo/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(input).toBeHidden();
  expect(problems).toEqual([]);
});

test('D2: Terms and Privacy pages exist and are linked from registration', async ({ page }) => {
  for (const [path, heading] of [['/terms', /terms/i], ['/privacy', /privacy/i]] as const) {
    const res = await page.goto(path);
    expect(res?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
  }
  await page.goto('/register');
  await expect(page.getByRole('link', { name: /terms/i }).first()).toHaveAttribute('href', /\/terms/);
  await expect(page.getByRole('link', { name: /privacy/i }).first()).toHaveAttribute('href', /\/privacy/);
});

test('D3/D4: List view shows sprints and marks only open past-due tasks overdue', async ({ page }) => {
  await loginAs(page, owner.token);
  await page.goto(`/workspaces/${ws}/projects/${project}`);
  await page.getByRole('button', { name: 'List view' }).click();
  const sprintRow = page.getByRole('row', { name: /Sprint task alpha/ });
  await expect(sprintRow).toContainText('Regression sprint');

  // The dashboard and the project list agree with the API filter on what is overdue.
  const filtered = await api<Record<string, unknown[]>>('GET', `/workspaces/${ws}/projects/${project}/tasks?is_overdue=1`, owner.token);
  const overdue = Object.values(filtered.data).flat() as { title: string }[];
  expect(overdue.map((t) => t.title)).toEqual(['Late task bravo']);
  const dash = await api<{ counts: { overdue: number } }>('GET', `/workspaces/${ws}/dashboard?scope=all`, owner.token);
  expect(dash.data.counts.overdue).toBe(1);
});

test('D6: the task panel is wide enough to work in', async ({ page }) => {
  await loginAs(page, owner.token);
  await page.goto(`/workspaces/${ws}/projects/${project}`);
  await page.getByText('Sprint task alpha').first().click();
  const panel = page.getByRole('dialog', { name: /Sprint task alpha/ });
  await expect(panel).toBeVisible();
  const box = await panel.boundingBox();
  expect(box?.width ?? 0).toBeGreaterThanOrEqual(700);
});

test('D9/D10: key pages load without failed API calls or console errors', async ({ page }) => {
  const problems = watch(page);
  await loginAs(page, owner.token);
  for (const url of [
    `/workspaces`,
    `/workspaces/${ws}/dashboard`,
    `/workspaces/${ws}/projects/${project}`,
    `/workspaces/${ws}/projects/${project}/settings`,
    `/workspaces/${ws}/settings`,
    `/workspaces/${ws}/settings?tab=webhooks`,
  ]) {
    await page.goto(url);
    await page.waitForLoadState('networkidle');
  }
  expect(problems).toEqual([]);
});
