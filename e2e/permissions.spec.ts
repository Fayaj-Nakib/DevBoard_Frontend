import { test, expect } from '@playwright/test';
import { api, registerUser, createWorkspace, createProject, loginAs } from './helpers';

/** Project roles and cross-workspace isolation, in the UI and the API. */
test('viewer gets a read-only board and the API refuses writes', async ({ page }) => {
  const owner = await registerUser('perm-owner');
  const viewer = await registerUser('perm-viewer');
  const ws = await createWorkspace(owner.token, 'Perm WS');
  const project = await createProject(owner.token, ws, 'Perm Project');
  const task = await api<{ id: string }>('POST', `/workspaces/${ws}/projects/${project}/tasks`, owner.token, { title: 'Owner task' });

  expect((await api('POST', `/workspaces/${ws}/members`, owner.token, { email: viewer.email, role: 'member' })).status).toBeLessThan(300);
  expect((await api('POST', `/workspaces/${ws}/projects/${project}/members`, owner.token, { user_id: viewer.id, role: 'viewer' })).status).toBeLessThan(300);

  await loginAs(page, viewer.token);
  await page.goto(`/workspaces/${ws}/projects/${project}`);
  await expect(page.getByText('View only')).toBeVisible();
  await expect(page.getByRole('button', { name: 'New task' })).toHaveCount(0);
  await expect(page.getByText('Owner task')).toBeVisible();

  expect((await api('POST', `/workspaces/${ws}/projects/${project}/tasks`, viewer.token, { title: 'x' })).status).toBe(403);
  expect((await api('PATCH', `/workspaces/${ws}/projects/${project}/tasks/${task.data.id}`, viewer.token, { status: 'done' })).status).toBe(403);
});

test('an outsider cannot read another workspace', async ({ page }) => {
  const owner = await registerUser('iso-owner');
  const stranger = await registerUser('iso-stranger');
  const ws = await createWorkspace(owner.token, 'Private WS');
  const project = await createProject(owner.token, ws, 'Private Project');
  const task = await api<{ id: string }>('POST', `/workspaces/${ws}/projects/${project}/tasks`, owner.token, { title: 'Secret title' });

  for (const url of [
    `/workspaces/${ws}/projects`,
    `/workspaces/${ws}/dashboard`,
    `/workspaces/${ws}/projects/${project}/tasks`,
    `/tasks/${task.data.id}/dependencies`,
    `/tasks/${task.data.id}/comments`,
  ]) {
    const r = await api('GET', url, stranger.token);
    expect([403, 404], url).toContain(r.status);
  }

  await loginAs(page, stranger.token);
  await page.goto(`/workspaces/${ws}/projects/${project}`);
  await expect(page.getByText('Secret title')).toHaveCount(0);
});
