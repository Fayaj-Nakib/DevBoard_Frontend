import { test, expect } from '@playwright/test';
import { api, registerUser, createWorkspace, loginAs, PASSWORD } from './helpers';

test('change password in Security settings revokes other sessions', async ({ page }) => {
  const u = await registerUser('pw');
  const ws = await createWorkspace(u.token, 'PW WS');
  // A second session (e.g. an old script) that must stop working.
  const other = await api<{ token: string }>('POST', '/auth/login', undefined, { email: u.email, password: PASSWORD });
  const otherToken = other.data.token;

  await loginAs(page, u.token);
  await page.goto(`/workspaces/${ws}/settings?tab=security`);
  await page.getByLabel('Current password').fill('wrong-password');
  await page.getByLabel('New password (min. 8 characters)').fill('brand-new-pass-1');
  await page.getByLabel('Confirm new password').fill('brand-new-pass-1');
  await page.getByRole('button', { name: 'Change password' }).click();
  await expect(page.getByText(/current password is incorrect|password is incorrect/i)).toBeVisible();

  await page.getByLabel('Current password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Change password' }).click();
  await expect(page.getByText(/Password changed\. Signed out 1 other session\./)).toBeVisible();

  expect((await api('GET', '/auth/me', otherToken)).status).toBe(401);
  expect((await api('GET', '/auth/me', u.token)).status).toBe(200);
  expect((await api('POST', '/auth/login', undefined, { email: u.email, password: 'brand-new-pass-1' })).status).toBe(200);
});
