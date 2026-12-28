import { test, expect } from '@playwright/test';
import { registerUser, createWorkspace, createProject, loginAs, shot, noHorizontalOverflow, api, localDate } from './helpers';

/** Every key page at the project's viewport (desktop and mobile) in light and dark: no page-level horizontal overflow. */
for (const scheme of ['light', 'dark'] as const) {
  test(`no horizontal overflow (${scheme})`, async ({ browser }, info) => {
    const owner = await registerUser(`layout-${scheme}`);
    const ws = await createWorkspace(owner.token, 'Layout WS');
    const project = await createProject(owner.token, ws, 'Layout Project');
    for (let i = 0; i < 6; i++) {
      await api('POST', `/workspaces/${ws}/projects/${project}/tasks`, owner.token, { title: `A fairly long synthetic task title number ${i} for wrapping`, due_date: localDate(i - 2) });
    }

    const ctx = await browser.newContext({ ...info.project.use, colorScheme: scheme });
    const page = await ctx.newPage();
    await loginAs(page, owner.token);
    const pages: [string, string][] = [
      ['dashboard', `/workspaces/${ws}/dashboard`],
      ['projects', `/workspaces/${ws}/projects`],
      ['board', `/workspaces/${ws}/projects/${project}`],
      ['project-settings', `/workspaces/${ws}/projects/${project}/settings`],
      ['workspace-settings', `/workspaces/${ws}/settings`],
    ];
    const problems: string[] = [];
    for (const [name, url] of pages) {
      await page.goto(url);
      await page.waitForLoadState('networkidle');
      const o = await noHorizontalOverflow(page);
      if (o) problems.push(`${name}: scrollWidth ${o.scroll} > ${o.width}`);
      await shot(page, `${info.project.name}-${scheme}-${name}`);
    }
    await ctx.close();
    expect(problems).toEqual([]);
  });
}

test('mobile: navigation is reachable', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', 'mobile only');
  const owner = await registerUser('mnav');
  const ws = await createWorkspace(owner.token, 'Mobile WS');
  await createProject(owner.token, ws, 'Mobile Project');
  await loginAs(page, owner.token);
  await page.goto(`/workspaces/${ws}/dashboard`);
  // Either the sidebar links are visible or a menu button opens them.
  const projectsLink = page.getByRole('link', { name: /^projects$/i }).first();
  if (!(await projectsLink.isVisible())) {
    await page.getByRole('button', { name: /menu|navigation|sidebar/i }).first().click();
  }
  const link = page.getByRole('link', { name: /^projects$/i }).first();
  await expect(link).toBeVisible();
  // The drawer is sized to its content (no empty strip beside the sidebar).
  const drawer = page.getByRole('dialog', { name: 'Navigation' });
  const aside = drawer.locator('aside');
  const [d, a] = [await drawer.boundingBox(), await aside.boundingBox()];
  expect(Math.abs((d?.width ?? 0) - (a?.width ?? 0))).toBeLessThanOrEqual(2);
  await shot(page, 'mobile-light-nav-open');
  // Following a link navigates and closes the drawer.
  await link.click();
  await page.waitForURL(new RegExp(`/workspaces/${ws}/projects$`));
  await expect(drawer).toBeHidden();
});
