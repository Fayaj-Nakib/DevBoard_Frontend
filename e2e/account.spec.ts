import { test, expect } from '@playwright/test';
import { api, registerUser, mailLink, PASSWORD } from './helpers';

/**
 * M2 account security through the UI: sign-up with verification, the verification gate,
 * and password recovery. Mail comes from the local backend's log mailer; synthetic data only.
 */

test('sign up, blocked until verified, verify from the email link, then create a workspace', async ({ page }) => {
  const email = `signup-${Date.now()}@e2e.test`;
  await page.goto('/register');
  await page.getByLabel('Full name').fill('Signup Tester');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByLabel('Confirm password').fill(PASSWORD);
  await page.getByRole('checkbox', { name: /terms/i }).check();
  // The API refuses forms completed faster than a person could (bot check): pause like one.
  await page.waitForTimeout(2000);
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForURL(/\/workspaces$/);

  const banner = page.getByRole('status').filter({ hasText: 'Verify your email' });
  await expect(banner).toContainText(email);

  // Creating a workspace waits for verification.
  await page.getByRole('textbox', { name: 'Workspace name' }).fill('Unverified WS');
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(page.getByText(/Verify your email first/)).toBeVisible();

  // Open the link from the email (the app sends people to the frontend, which calls the API).
  const link = new URL(await mailLink(email, 'verify-email'));
  await page.goto(link.pathname + link.search);
  await expect(page.getByRole('heading', { name: 'Email verified' })).toBeVisible();
  await page.getByRole('link', { name: 'Go to your workspaces' }).click();
  await page.waitForURL(/\/workspaces$/);
  await expect(banner).toBeHidden();

  await page.getByRole('textbox', { name: 'Workspace name' }).fill('Verified WS');
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  await page.waitForURL(/\/workspaces\/[^/]+\/dashboard/);
});

test('a tampered verification link is refused', async ({ page }) => {
  const u = await registerUser('tamper', { verify: false });
  const link = new URL(await mailLink(u.email, 'verify-email'));
  link.searchParams.set('signature', '0'.repeat(64));
  await page.goto(link.pathname + link.search);
  await expect(page.getByRole('heading', { name: /expired or is invalid/ })).toBeVisible();
  const me = await api<{ email_verified_at: string | null }>('GET', '/auth/me', u.token);
  expect(me.data.email_verified_at).toBeNull();
});

test('forgot password: same answer for unknown addresses, reset once, old sessions end', async ({ page }) => {
  const u = await registerUser('reset');

  // Unknown address: same confirmation, nothing to reveal.
  await page.goto('/login');
  await page.getByRole('link', { name: 'Forgot password?' }).click();
  await page.getByLabel('Email address').fill(`nobody-${Date.now()}@e2e.test`);
  await page.getByRole('button', { name: 'Send reset link' }).click();
  await expect(page.getByText(/If an account exists for/)).toBeVisible();

  await page.getByRole('button', { name: 'Try again' }).click();
  await page.getByLabel('Email address').fill(u.email);
  await page.getByRole('button', { name: 'Send reset link' }).click();
  await expect(page.getByText(/If an account exists for/)).toBeVisible();

  const link = new URL(await mailLink(u.email, 'reset-password'));
  await page.goto(link.pathname + link.search);
  const newPassword = 'Reset-pass-456!';
  await page.getByLabel('New password').fill(newPassword);
  await page.getByLabel('Confirm password').fill(newPassword);
  await page.getByRole('button', { name: 'Reset password' }).click();
  await page.waitForURL(/\/login$/);

  // The old API token was revoked; the new password works; the link cannot be reused.
  expect((await api('GET', '/auth/me', u.token)).status).toBe(401);
  expect((await api('POST', '/auth/login', undefined, { email: u.email, password: newPassword })).status).toBe(200);
  const reuse = await api('POST', '/auth/reset-password', undefined, {
    token: link.searchParams.get('token'), email: u.email, password: 'Third-pass-789!', password_confirmation: 'Third-pass-789!',
  });
  expect(reuse.status).toBe(422);
});

test('a reset link without its token explains what to do', async ({ page }) => {
  await page.goto('/reset-password');
  await expect(page.getByRole('alert').filter({ hasText: 'This reset link is incomplete' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reset password' })).toBeDisabled();
});
