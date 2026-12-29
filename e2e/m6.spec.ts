import fs from 'fs';
import path from 'path';
import { test, expect } from '@playwright/test';
import { api, registerUser, createWorkspace, loginAs, axe, shot, noHorizontalOverflow, OUT } from './helpers';

/**
 * M6: import a 300-row synthetic job spreadsheet through the wizard (fix a mapping, choose the
 * date order, add unknown options), apply, undo, re-import, and export. All data is synthetic.
 */

type RecordType = { id: string; slug: string };
type Page_ = { data: { id: string; title: string; values: Record<string, unknown> }[]; meta: { total: number } };

const STAGES = ['Saved', 'Applied', 'Interviewing', 'Rejected', 'Ghosted'];

function syntheticJobs(n = 300): string {
  const lines = ['Company Name;Role;Stage;Applied on;Salary;Link;Work mode'];
  for (let i = 1; i <= n; i++) {
    const day = (i % 12) + 1;   // day and month both ≤ 12: ambiguous until a date order is chosen
    const month = (i % 9) + 1;
    lines.push([
      `Synthetic Co ${String(i).padStart(3, '0')}`,
      `Analyst ${i % 5}`,
      STAGES[i % STAGES.length],
      `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/2027`,
      `${40 + (i % 20)}k–${60 + (i % 20)}k EUR`,
      `jobs.example/${i}`,
      ['Remote', 'Hybrid', 'On-site'][i % 3],
    ].join(';'));
  }
  return lines.join('\r\n') + '\r\n';
}

test('import 300 synthetic job rows: fix a mapping, apply, undo, re-import, export', async ({ page, browser }) => {
  test.setTimeout(300_000);
  const owner = await registerUser('m6-owner');
  const ws = await createWorkspace(owner.token, 'Import WS');
  const inst = await api<RecordType>('POST', `/workspaces/${ws}/record-templates/job_applications/install`, owner.token, {});
  const type = inst.data;
  const records = (archived = 'exclude') => api<Page_>('GET', `/workspaces/${ws}/record-types/${type.id}/records?per_page=1&archived=${archived}`, owner.token);

  const dir = path.join(OUT, 'fixtures');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'synthetic-jobs-300.csv');
  fs.writeFileSync(file, syntheticJobs());

  await loginAs(page, owner.token);
  await page.goto(`/workspaces/${ws}/trackers/${type.slug}`);
  await page.getByRole('link', { name: 'Import' }).click();
  await page.waitForURL(/\/import$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Import rows' })).toBeVisible();

  // Upload: "Company Name" and "Link" are not field names, so they start unmapped.
  await page.getByLabel('Spreadsheet file').setInputFiles(file);
  const company = page.getByLabel('Import Company Name into');
  await expect(company).toHaveValue('');
  await expect(page.getByLabel('Import Role into')).toHaveValue('role');
  await expect(page.getByLabel('Import Salary into')).toHaveValue('');
  await expect(page.getByText(/Some dates could be day\/month or month\/day/)).toBeVisible();

  // Fix the mapping.
  await company.selectOption('company');
  await page.getByLabel('Import Link into').selectOption('posting_url');
  await page.getByLabel('Import Salary into').selectOption('salary_range');
  await page.getByLabel('4 May (day first)').check();

  // "Ghosted" is not a stage yet: those rows need fixing until it is added.
  const unknown = page.getByRole('region', { name: 'Values that are not options' });
  await expect(unknown).toContainText('Ghosted (60)');
  await expect(page.getByRole('button', { name: 'Import 240 rows' })).toBeDisabled();
  expect(await axe(page, 'm6-import-preview')).toEqual([]);
  await shot(page, 'm6-import-preview');
  await unknown.getByRole('button', { name: 'Add as options' }).click();
  await expect(unknown).toBeHidden({ timeout: 30_000 });

  const importBtn = page.getByRole('button', { name: 'Import 300 rows' });
  await expect(importBtn).toBeEnabled();
  await importBtn.click();
  await expect(page.getByRole('heading', { name: 'Import finished' })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText('300 new rows, 0 updated.')).toBeVisible();
  expect((await records()).data.meta.total).toBe(300);
  const one = await api<Page_>('GET', `/workspaces/${ws}/record-types/${type.id}/records?q=${encodeURIComponent('Synthetic Co 007')}`, owner.token);
  expect(one.data.data[0].values).toMatchObject({
    applied_on: '2027-08-08', posting_url: 'https://jobs.example/7', stage: 'opt_stage_interviewing',
    salary_range: { min: '47000.00', max: '67000.00', currency: 'EUR', period: 'year' },
  });
  expect(await axe(page, 'm6-import-done')).toEqual([]);

  // Undo archives the 300 new rows.
  await page.getByRole('button', { name: 'Undo import', exact: true }).click();
  await expect(page.getByText('Archived 300 imported rows.')).toBeVisible({ timeout: 30_000 });
  expect((await records()).data.meta.total).toBe(0);
  expect((await records('only')).data.meta.total).toBe(300);
  await expect(page.getByRole('list').getByText('Undone')).toBeVisible();

  // Re-import: the tracker remembered the mapping.
  await page.getByRole('button', { name: 'Import another file' }).click();
  await page.getByLabel('Spreadsheet file').setInputFiles(file);
  await expect(page.getByLabel('Import Company Name into')).toHaveValue('company');
  await expect(page.getByLabel('Import Link into')).toHaveValue('posting_url');
  await page.getByLabel('4 May (day first)').check();
  await page.getByRole('button', { name: 'Import 300 rows' }).click();
  await expect(page.getByText('300 new rows, 0 updated.')).toBeVisible({ timeout: 60_000 });
  expect((await records()).data.meta.total).toBe(300);

  // The same file again: nothing to do.
  await page.getByRole('button', { name: 'Import another file' }).click();
  await page.getByLabel('Spreadsheet file').setInputFiles(file);
  await page.getByLabel('4 May (day first)').check();
  await expect(page.getByText('Nothing to import: every row is already here or needs fixing.')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('button', { name: 'Unchanged 300' })).toBeVisible();
  await expect(page.getByText(/This exact file was imported/)).toBeVisible();

  // Export from the table.
  await page.goto(`/workspaces/${ws}/trackers/${type.slug}`);
  await page.getByRole('button', { name: 'Export' }).click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('menuitem', { name: 'All rows as CSV' }).click(),
  ]);
  const csv = fs.readFileSync(await download.path());
  expect(csv.subarray(0, 3).toString('hex')).toBe('efbbbf');
  const text = csv.toString('utf8');
  expect(text).toContain('Company,Role,Stage');
  expect(text.split('\r\n').length + text.split('\n').length).toBeGreaterThan(300);

  // 360 px: the wizard fits without sideways scrolling.
  const ctx = await browser.newContext({ viewport: { width: 360, height: 780 } });
  const narrow = await ctx.newPage();
  await loginAs(narrow, owner.token);
  await narrow.goto(`/workspaces/${ws}/trackers/${type.slug}/import`);
  await narrow.getByLabel('Spreadsheet file').setInputFiles(file);
  await expect(narrow.getByLabel('Import Company Name into')).toHaveValue('company');
  expect(await noHorizontalOverflow(narrow)).toBeNull();
  expect(await axe(narrow, '360-m6-import')).toEqual([]);
  await shot(narrow, '360-m6-import');
  await ctx.close();
});
