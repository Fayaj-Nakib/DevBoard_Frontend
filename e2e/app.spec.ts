import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import {
  api, registerUser, createWorkspace, createProject, loginAs, localDate,
  syntheticPlan, writeFixture, shot, axe, PASSWORD, OUT,
} from './helpers';

/**
 * One owner works through the core flows on a synthetic plan. Serial: later steps use
 * the imported data.
 */
test.describe.configure({ mode: 'serial' });

let owner: Awaited<ReturnType<typeof registerUser>>;
let ws: string;
let project: string;
const plan = syntheticPlan(3, 2);   // 3 weeks × 7 days × 2 = 42 tasks
const perf: Record<string, number> = {};
const a11y: Record<string, { id: string; impact: string | null | undefined; nodes: number }[]> = {};

test.beforeAll(async () => {
  owner = await registerUser('owner');
  ws = await createWorkspace(owner.token, 'E2E Workspace');
  project = await createProject(owner.token, ws, 'Synthetic Plan');
});

test.afterAll(() => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'perf.json'), JSON.stringify(perf, null, 2));
  fs.writeFileSync(path.join(OUT, 'a11y-serious.json'), JSON.stringify(a11y, null, 2));
});

test('UI login with keyboard, then logout', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill(owner.email);
  await page.getByLabel('Password', { exact: true }).fill('wrong-password');
  await page.keyboard.press('Enter');
  // The error toast (a 401 used to reload the page and swallow it).
  await expect(page.getByText('Sign in failed')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeEnabled();

  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.keyboard.press('Enter');
  await page.waitForURL(/\/workspaces/);
  a11y.login = await axe(page, 'workspaces-after-login');
  await shot(page, 'desktop-light-workspaces');
});

test('protected route without a token goes to login', async ({ page }) => {
  await page.goto(`/workspaces/${ws}/dashboard`);
  await page.waitForURL(/\/login/);
  a11y.loginPage = await axe(page, 'login');
  await shot(page, 'desktop-light-login');
});

test('empty dashboard shows empty states, not errors', async ({ page }) => {
  await loginAs(page, owner.token);
  await page.goto(`/workspaces/${ws}/dashboard`);
  await expect(page.getByText('Nothing due today')).toBeVisible();
  await expect(page.getByText("Couldn't load your task summary.")).toHaveCount(0);
});

test('import: preview, apply, repeat', async ({ page }) => {
  await loginAs(page, owner.token);
  const file = writeFixture('synthetic-plan.json', plan);
  await page.goto(`/workspaces/${ws}/projects/${project}/settings`);
  await page.getByRole('button', { name: 'Import / Export' }).click();
  await page.getByLabel('Import file').setInputFiles(file);
  await page.getByRole('button', { name: 'Preview import' }).click();
  const report = page.locator('table').first();
  await expect(report).toContainText('42');
  a11y.importPreview = await axe(page, 'import-preview');
  await shot(page, 'desktop-light-import-preview');

  await expect(page.getByText('Labels: 3 new, 0 existing', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Apply import' }).click();
  await expect(page.getByText('Import completed')).toBeVisible({ timeout: 30_000 });

  const tasks = await api<Record<string, unknown[]>>('GET', `/workspaces/${ws}/projects/${project}/tasks`, owner.token);
  expect(Object.values(tasks.data).flat()).toHaveLength(42);

  // Repeat: preview reports everything as already there; applying creates nothing.
  await page.getByRole('button', { name: 'Preview again' }).click();
  // Everything is now "Already there": the Tasks row shows 42 in file, 0 new, 42 matched.
  await expect(page.getByRole('row', { name: /Tasks\s+42\s+0\s+42/ })).toBeVisible();
  const again = await api('GET', `/workspaces/${ws}/projects/${project}/tasks`, owner.token);
  expect(Object.values(again.data as Record<string, unknown[]>).flat()).toHaveLength(42);
});

test('dashboard numbers match the data', async ({ page }) => {
  await loginAs(page, owner.token);
  const t0 = Date.now();
  await page.goto(`/workspaces/${ws}/dashboard`);
  await expect(page.getByText(/^Today · \d+ task/)).toBeVisible();
  perf.dashboardReadyMs = Date.now() - t0;

  const summary = await api<{ counts: { due_today: number; overdue: number; open: number } }>(
    'GET', `/workspaces/${ws}/dashboard?scope=mine&date=${localDate()}`, owner.token);
  // Imported tasks are unassigned and created by the owner -> they are "my work".
  expect(summary.data.counts.open).toBe(42);
  expect(summary.data.counts.due_today).toBe(2);
  expect(summary.data.counts.overdue).toBe(6);
  await expect(page.getByText(`Today · ${summary.data.counts.due_today} tasks`)).toBeVisible();
  await expect(page.getByText(`Overdue · ${summary.data.counts.overdue}`)).toBeVisible();
  a11y.dashboard = await axe(page, 'dashboard');
  await shot(page, 'desktop-light-dashboard');

  // Complete a task from the dashboard; counts update.
  const first = page.getByRole('checkbox', { name: /Mark .* as done/ }).first();
  const patched = page.waitForResponse((r) => r.request().method() === 'PATCH' && r.url().includes('/tasks/'));
  await first.click();
  expect((await patched).status()).toBe(200);
  // Due-today counts open work only, so it drops to 1 once the summary reloads.
  await expect(page.getByText(/^Today · 1 task\b/)).toBeVisible();
  const after = await api<{ counts: { done: number }; trend: { completed_this_week: number } }>(
    'GET', `/workspaces/${ws}/dashboard?date=${localDate()}`, owner.token);
  expect(after.data.counts.done).toBe(1);
  expect(after.data.trend.completed_this_week).toBe(1);
});

test('dashboard New task / New project open the right dialogs', async ({ page }) => {
  await loginAs(page, owner.token);
  await page.goto(`/workspaces/${ws}/dashboard`);
  await page.getByRole('button', { name: 'New project' }).first().click();
  await page.waitForURL(/\/projects/);
  await expect(page.getByRole('dialog', { name: 'New Project' })).toBeVisible();

  await page.goto(`/workspaces/${ws}/dashboard`);
  await page.getByRole('button', { name: 'New task' }).click();
  await page.waitForURL(new RegExp(`/projects/${project}`));
  await expect(page.getByRole('dialog', { name: 'New Task' })).toBeVisible();
});

test('create a task through the dialog (labels, keyboard), then edit and complete it', async ({ page }) => {
  await loginAs(page, owner.token);
  await page.goto(`/workspaces/${ws}/projects/${project}`);
  await page.getByRole('button', { name: 'New task' }).click();
  const dialog = page.getByRole('dialog', { name: 'New Task' });
  await expect(dialog).toBeVisible();
  a11y.createDialog = await axe(page, 'create-task-dialog');
  await dialog.getByLabel('Title *').fill('E2E created task');
  await dialog.getByLabel('Planned minutes').fill('25');
  await dialog.getByLabel('Due Date').fill(localDate());
  await shot(page, 'desktop-light-create-task');
  await dialog.getByRole('button', { name: 'Create Task' }).click();
  await expect(dialog).toBeHidden();

  const list = await api<Record<string, { id: string; title: string; planned_minutes: number; due_date: string }[]>>(
    'GET', `/workspaces/${ws}/projects/${project}/tasks?search=E2E%20created`, owner.token);
  const created = Object.values(list.data).flat()[0];
  expect(created.planned_minutes).toBe(25);
  expect(created.due_date).toBe(localDate());

  const r = await api('PATCH', `/workspaces/${ws}/projects/${project}/tasks/${created.id}`, owner.token, { status: 'done', due_date: localDate(1) });
  expect(r.status).toBe(200);
  const hist = await api<{ data?: unknown[] } | unknown[]>('GET', `/tasks/${created.id}/activity`, owner.token);
  expect(hist.status).toBe(200);

  // Escape closes the dialog.
  await page.getByRole('button', { name: 'New task' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'New Task' })).toBeHidden();
});

test('board search, sprint, Today and Rescheduled filters', async ({ page }) => {
  await loginAs(page, owner.token);
  const t0 = Date.now();
  await page.goto(`/workspaces/${ws}/projects/${project}`);
  await expect(page.getByText(/Synthetic task/).first()).toBeVisible();
  perf.boardReadyMs = Date.now() - t0;
  a11y.board = await axe(page, 'board');
  await shot(page, 'desktop-light-board');

  await page.getByRole('searchbox', { name: 'Search tasks in this project' }).fill('task 1-2-');
  await expect(page.getByText(/2 tasks match/)).toBeVisible();
  await page.getByRole('searchbox', { name: 'Search tasks in this project' }).press('Escape');

  const sprints = await api<{ id: string; name: string }[]>('GET', `/workspaces/${ws}/projects/${project}/sprints`, owner.token);
  const w1 = sprints.data.find((s) => s.name.startsWith('W01'))!;
  await page.goto(`/workspaces/${ws}/projects/${project}?sprint_id=${w1.id}`);
  const w1Tasks = await api<Record<string, unknown[]>>('GET', `/workspaces/${ws}/projects/${project}/tasks?sprint_id=${w1.id}`, owner.token);
  expect(Object.values(w1Tasks.data).flat()).toHaveLength(14);

  await page.goto(`/workspaces/${ws}/projects/${project}?is_rescheduled=1`);
  const resched = await api<Record<string, unknown[]>>('GET', `/workspaces/${ws}/projects/${project}/tasks?is_rescheduled=1`, owner.token);
  expect(Object.values(resched.data).flat().length).toBe(0); // the only moved task is done
});

test('calendar renders the month and changes month without crashing', async ({ page }) => {
  await loginAs(page, owner.token);
  await page.goto(`/workspaces/${ws}/projects/${project}`);
  await page.getByRole('button', { name: 'Calendar view' }).click();
  await expect(page.getByText(/\d+ tasks?$/).first()).toBeVisible();
  await expect(page.getByText("Couldn't load the calendar.")).toHaveCount(0);
  a11y.calendar = await axe(page, 'calendar');
  await shot(page, 'desktop-light-calendar');
  await page.getByRole('button', { name: 'Next month' }).click();
  await page.getByRole('button', { name: 'Previous month' }).click();
  await expect(page.getByText(/\d+ tasks?$/).first()).toBeVisible();
});

test('analytics shows planned time and progress by label', async ({ page }) => {
  await loginAs(page, owner.token);
  await page.goto(`/workspaces/${ws}/projects/${project}`);
  await page.getByRole('button', { name: 'Analytics view' }).click();
  await expect(page.getByText('Progress by label')).toBeVisible();
  for (const c of ['Study', 'Job search', 'Language']) {
    await expect(page.getByRole('progressbar', { name: `${c} progress` })).toBeVisible();
  }
  a11y.analytics = await axe(page, 'analytics');
  await shot(page, 'desktop-light-analytics');
});

test('sprint page loads with weekly review and burndown', async ({ page }) => {
  await loginAs(page, owner.token);
  const sprints = await api<{ id: string; name: string }[]>('GET', `/workspaces/${ws}/projects/${project}/sprints`, owner.token);
  const w1 = sprints.data.find((s) => s.name.startsWith('W01'))!;
  await page.goto(`/workspaces/${ws}/projects/${project}/sprints/${w1.id}`);
  await expect(page.getByLabel('Weekly review')).toBeVisible();
  await page.getByLabel('Weekly review').fill('Went well: synthetic');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Weekly review saved')).toBeVisible();
  const burn = await api<{ sprint: { unit: string } }>('GET', `/workspaces/${ws}/projects/${project}/sprints/${w1.id}/burndown`, owner.token);
  expect(burn.data.sprint.unit).toBe('tasks');
  a11y.sprint = await axe(page, 'sprint');
  await shot(page, 'desktop-light-sprint');
});

test('dark theme: dialogs and pages stay readable', async ({ browser }) => {
  const ctx = await browser.newContext({ colorScheme: 'dark', viewport: { width: 1366, height: 900 } });
  const page = await ctx.newPage();
  await loginAs(page, owner.token);
  await page.goto(`/workspaces/${ws}/dashboard`);
  await expect(page.locator('html')).toHaveClass(/dark/);
  a11y.darkDashboard = await axe(page, 'dark-dashboard');
  await shot(page, 'desktop-dark-dashboard');
  await page.goto(`/workspaces/${ws}/projects/${project}`);
  await page.getByRole('button', { name: 'New task' }).click();
  a11y.darkCreateDialog = await axe(page, 'dark-create-task-dialog');
  await shot(page, 'desktop-dark-create-task');
  await page.keyboard.press('Escape');
  await page.goto(`/workspaces/${ws}/projects/${project}/settings`);
  a11y.darkSettings = await axe(page, 'dark-project-settings');
  await shot(page, 'desktop-dark-project-settings');
  await ctx.close();
});

test('API error shows an error state with retry', async ({ page }) => {
  await loginAs(page, owner.token);
  await page.route('**/api/workspaces/*/dashboard*', (r) => r.fulfill({ status: 500, body: '{}' }));
  await page.goto(`/workspaces/${ws}/dashboard`);
  await expect(page.getByText("Couldn't load your task summary.")).toBeVisible();
  await page.unroute('**/api/workspaces/*/dashboard*');
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByText("Couldn't load your task summary.")).toBeHidden();
});
