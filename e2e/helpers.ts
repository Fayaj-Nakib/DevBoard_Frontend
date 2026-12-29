import { expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import fs from 'node:fs';
import path from 'node:path';

export const API = process.env.E2E_API_URL ?? 'http://127.0.0.1:8010/api';
export const OUT = process.env.E2E_OUT ?? 'e2e/.out';
export const PASSWORD = 'E2e-pass-123!';

type Json = Record<string, unknown>;

export async function api<T = Json>(method: string, url: string, token?: string, body?: unknown): Promise<{ status: number; data: T }> {
  const res = await fetch(`${API}${url}`, {
    method,
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, data: (text ? JSON.parse(text) : {}) as T };
}

/**
 * Register through the API (terms accepted). By default the account is then verified the
 * way a person would: the verification link is read from the local backend's log mailer
 * (MAIL_MAILER=log) and opened. Pass verify=false for an unverified account.
 */
export async function registerUser(label: string, opts: { verify?: boolean } = {}): Promise<{ email: string; token: string; id: string; name: string }> {
  const email = `${label}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@e2e.test`;
  const name = `${label[0].toUpperCase()}${label.slice(1)} Tester`;
  const r = await api<{ token: string; user: { id: string } }>('POST', '/auth/register', undefined, {
    name, email, password: PASSWORD, password_confirmation: PASSWORD, terms: true,
  });
  expect(r.status, JSON.stringify(r.data)).toBe(201);
  if (opts.verify !== false) {
    const link = new URL(await mailLink(email, 'verify-email'));
    const q = link.searchParams;
    const v = await api('GET', `/auth/email/verify/${q.get('id')}/${q.get('hash')}?expires=${q.get('expires')}&signature=${q.get('signature')}`);
    expect(v.status, JSON.stringify(v.data)).toBe(200);
  }
  return { email, token: r.data.token, id: r.data.user.id, name };
}

/** Backend log the local stack's log mailer writes to (synthetic mail only). */
export const MAIL_LOG = process.env.E2E_MAIL_LOG ?? path.resolve(process.cwd(), '../DevBoard_backend/storage/logs/laravel.log');

/**
 * The newest link of a kind ("verify-email", "reset-password") mailed to an address,
 * read from the log mailer.
 */
export async function mailLink(email: string, kind: 'verify-email' | 'reset-password', timeoutMs = 10_000): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const log = fs.existsSync(MAIL_LOG) ? fs.readFileSync(MAIL_LOG, 'utf8') : '';
    const at = log.lastIndexOf(`To: ${email}`);
    if (at >= 0) {
      const end = log.indexOf('\n[20', at);
      // Undo quoted-printable soft line breaks and "=3D" only: a full QP decode would also
      // turn a literal "=17..." in an unencoded part into a control character.
      const decoded = log.slice(at, end < 0 ? undefined : end)
        .replace(/=\r?\n/g, '')
        .replace(/=3D/g, '=');
      // Stop at whitespace, quotes, tags and the ")" / "]" of the plain-text Markdown link.
      const m = decoded.match(new RegExp(`https?://[^\\s"<>()\\[\\]]+/${kind}\\?[^\\s"<>()\\[\\]]+`));
      if (m) return m[0].replace(/&amp;/g, '&');
    }
    if (Date.now() > deadline) throw new Error(`No ${kind} mail for ${email} in ${MAIL_LOG}`);
    await new Promise((r) => setTimeout(r, 250));
  }
}

export async function createWorkspace(token: string, name: string): Promise<string> {
  const r = await api<{ id: string }>('POST', '/workspaces', token, { name });
  expect(r.status, JSON.stringify(r.data)).toBe(201);
  return r.data.id;
}

export async function createProject(token: string, ws: string, name: string): Promise<string> {
  const r = await api<{ id: string }>('POST', `/workspaces/${ws}/projects`, token, { name });
  expect(r.status).toBe(201);
  return r.data.id;
}

/** Log in by putting the API token where the app keeps it (UI login is tested separately). */
export async function loginAs(page: Page, token: string) {
  await page.goto('/login');
  await page.evaluate((t) => localStorage.setItem('token', t), token);
}

export function localDate(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/**
 * Synthetic plan in the Career Recovery import format: weekly sprints and milestones,
 * daily tasks with "Planned minutes: N" descriptions and category labels. Week 1 starts
 * 3 days ago so Today / overdue / upcoming all have data.
 */
export function syntheticPlan(weeks = 3, perDay = 2) {
  const cats = ['Study', 'Job search', 'Language'];
  const statuses = [
    { id: 'st-todo', name: 'To Do', slug: 'todo', color: '#9CA3AF', position: 1, is_done: false },
    { id: 'st-done', name: 'Done', slug: 'done', color: '#10B981', position: 4, is_done: true },
  ];
  const milestones = [];
  const sprints = [];
  const tasks = [];
  for (let w = 0; w < weeks; w++) {
    const start = -3 + w * 7;
    sprints.push({ id: `sp-${w + 1}`, name: `W${String(w + 1).padStart(2, '0')} | Synthetic week ${w + 1}`, goal: `Goal ${w + 1}`, start_date: localDate(start), end_date: localDate(start + 6), status: 'planned' });
    milestones.push({ id: `ms-${w + 1}`, name: `Week ${w + 1} evidence`, description: 'Synthetic', due_date: localDate(start + 6), status: 'open' });
    for (let d = 0; d < 7; d++) {
      for (let k = 0; k < perDay; k++) {
        const cat = cats[(d + k) % cats.length];
        const day = localDate(start + d);
        tasks.push({
          id: `t-${w}-${d}-${k}`,
          title: `${day} | ${cat} | Synthetic task ${w}-${d}-${k}`,
          description: `Planned minutes: ${30 + 15 * k}\nSynthetic`,
          status: 'todo',
          priority: k === 0 ? 'high' : 'medium',
          due_date: day,
          project_status_id: 'st-todo',
          milestone_id: `ms-${w + 1}`,
          sprint_id: `sp-${w + 1}`,
          labels: [cat],
        });
      }
    }
  }
  return { statuses, milestones, sprints, tasks };
}

export function writeFixture(name: string, data: unknown): string {
  const dir = path.join(OUT, 'fixtures');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, name);
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
  return file;
}

export async function shot(page: Page, name: string) {
  fs.mkdirSync(path.join(OUT, 'screenshots'), { recursive: true });
  await page.screenshot({ path: path.join(OUT, 'screenshots', `${name}.png`), fullPage: true });
}

/** Run axe (WCAG 2.1 A/AA), store the result, and return serious+critical violations. */
export async function axe(page: Page, name: string) {
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  fs.mkdirSync(path.join(OUT, 'axe'), { recursive: true });
  const summary = result.violations.map((v) => ({
    id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.length,
    targets: v.nodes.slice(0, 5).map((n) => n.target.join(' ')),
  }));
  fs.writeFileSync(path.join(OUT, 'axe', `${name}.json`), JSON.stringify(summary, null, 2));
  const detail = result.violations.map((v) => ({
    id: v.id, impact: v.impact,
    nodes: v.nodes.map((n) => ({
      target: n.target.join(' '), html: n.html.slice(0, 200),
      data: (n.any[0]?.data ?? null) as unknown,
    })),
  }));
  fs.writeFileSync(path.join(OUT, 'axe', `${name}.detail.json`), JSON.stringify(detail, null, 2));
  return summary.filter((v) => v.impact === 'serious' || v.impact === 'critical');
}

export async function noHorizontalOverflow(page: Page) {
  const { scroll, width } = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth, width: window.innerWidth,
  }));
  return scroll <= width + 1 ? null : { scroll, width };
}
