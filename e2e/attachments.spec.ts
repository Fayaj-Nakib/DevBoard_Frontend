import { test, expect, type Page } from '@playwright/test';
import { API, api, registerUser, createWorkspace, createProject, loginAs } from './helpers';

/** Who sees the attachment delete button: the same rule the API enforces. All data is synthetic. */

async function upload(token: string, taskId: string, name: string) {
  const fd = new FormData();
  fd.append('file', new Blob([`synthetic ${name}`], { type: 'text/plain' }), name);
  const r = await fetch(`${API}/tasks/${taskId}/attachments`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    body: fd,
  });
  expect(r.status, name).toBe(201);
}

async function openTask(page: Page, ws: string, project: string, title: string) {
  await page.goto(`/workspaces/${ws}/projects/${project}`);
  await page.getByText(title).first().click();
  const panel = page.getByRole('dialog', { name: title });
  await expect(panel).toBeVisible();
  return panel;
}

test('members delete their own attachments, admins delete any', async ({ page }) => {
  test.setTimeout(240_000); // three sign-ins and panel loads on the single-threaded local server
  const owner = await registerUser('att-owner');
  const admin = await registerUser('att-admin');
  const member = await registerUser('att-member');
  const ws = await createWorkspace(owner.token, 'Attachment WS');
  const project = await createProject(owner.token, ws, 'Attachment Project');
  for (const [u, role] of [[admin, 'admin'], [member, 'member']] as const) {
    expect((await api('POST', `/workspaces/${ws}/members`, owner.token, { email: u.email, role })).status).toBeLessThan(300);
  }
  const task = await api<{ id: string }>('POST', `/workspaces/${ws}/projects/${project}/tasks`, owner.token, { title: 'Task with files' });
  await upload(owner.token, task.data.id, 'owner-file.txt');
  await upload(member.token, task.data.id, 'member-file.txt');

  const tile = (panel: ReturnType<Page['getByRole']>, name: string) =>
    panel.locator('div.group').filter({ hasText: name });

  // A member: delete on their own file only.
  await loginAs(page, member.token);
  let panel = await openTask(page, ws, project, 'Task with files');
  await expect(tile(panel, 'member-file.txt').getByRole('button', { name: 'Delete' })).toHaveCount(1);
  await expect(tile(panel, 'owner-file.txt')).toBeVisible();
  await expect(tile(panel, 'owner-file.txt').getByRole('button', { name: 'Delete' })).toHaveCount(0);

  // An admin: delete on every file, and deleting someone else's works.
  await loginAs(page, admin.token);
  panel = await openTask(page, ws, project, 'Task with files');
  await expect(tile(panel, 'owner-file.txt').getByRole('button', { name: 'Delete' })).toHaveCount(1);
  await tile(panel, 'member-file.txt').hover();
  const deleted = page.waitForResponse((r) => r.request().method() === 'DELETE' && r.url().includes('/attachments/'), { timeout: 90_000 });
  await tile(panel, 'member-file.txt').getByRole('button', { name: 'Delete' }).click();
  expect((await deleted).status()).toBe(204);
  await expect(tile(panel, 'member-file.txt')).toHaveCount(0);
  await expect(tile(panel, 'owner-file.txt')).toBeVisible();

  const left = await api<{ original_name: string }[]>('GET', `/tasks/${task.data.id}/attachments`, owner.token);
  expect(left.data.map((a) => a.original_name)).toEqual(['owner-file.txt']);
});

test('several files upload at once, and images preview through the signed link', async ({ page }) => {
  test.setTimeout(240_000);
  const owner = await registerUser('att-multi');
  const ws = await createWorkspace(owner.token, 'Upload WS');
  const project = await createProject(owner.token, ws, 'Upload Project');
  await api('POST', `/workspaces/${ws}/projects/${project}/tasks`, owner.token, { title: 'Task for uploads' });

  await loginAs(page, owner.token);
  const panel = await openTask(page, ws, project, 'Task for uploads');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
  await panel.getByLabel('Upload file attachments').setInputFiles([
    { name: 'pixel.png', mimeType: 'image/png', buffer: png },
    { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('synthetic notes') },
  ]);

  // Both files arrive (the input used to send only the last one).
  const img = panel.getByRole('img', { name: 'pixel.png' });
  await expect(img).toBeVisible({ timeout: 90_000 });
  await expect(panel.locator('div.group').filter({ hasText: 'notes.txt' })).toBeVisible();
  // The preview is served by the API from the database, through a signed link.
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth), { timeout: 30_000 }).toBe(1);
  expect(await img.getAttribute('src')).toMatch(/\/api\/attachments\/[0-9a-f-]+\/file\?expires=\d+&signature=/);

  // The text file downloads with its content.
  const href = await panel.locator('div.group').filter({ hasText: 'notes.txt' }).getByRole('link', { name: 'Download' }).getAttribute('href');
  const res = await page.request.get(href!);
  expect(res.status()).toBe(200);
  expect(await res.text()).toBe('synthetic notes');
  expect(res.headers()['content-disposition']).toMatch(/^attachment;/);
});
