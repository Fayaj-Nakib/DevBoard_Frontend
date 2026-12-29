import { localDateString, parseDate } from '@/lib/utils';
import type {
  FieldType, FieldValue, Filters, FilterRule, Money, MoneyRange, RecordField, RecordType,
  SavedView, SortKey, ViewColumn,
} from '@/types/records';

/* ── Field types: the same rules as app/Fields/FieldType.php ─────────────── */

export const FIELD_TYPES: { type: FieldType; label: string }[] = [
  { type: 'text', label: 'Text' },
  { type: 'long_text', label: 'Long text' },
  { type: 'number', label: 'Number' },
  { type: 'money', label: 'Money' },
  { type: 'money_range', label: 'Money range' },
  { type: 'date', label: 'Date' },
  { type: 'select', label: 'Single select' },
  { type: 'multi_select', label: 'Multi select' },
  { type: 'checkbox', label: 'Checkbox' },
  { type: 'url', label: 'URL' },
  { type: 'email', label: 'Email' },
];

export const DEFAULT_CURRENCY = 'BDT';
export const OPTION_COLORS = ['gray', 'red', 'orange', 'amber', 'green', 'teal', 'blue', 'indigo', 'purple', 'pink'] as const;

export function typeLabel(t: FieldType): string {
  return FIELD_TYPES.find((f) => f.type === t)?.label ?? t;
}

export const sortable = (t: FieldType) => t !== 'long_text' && t !== 'multi_select';

/** Type changes the API accepts (FieldType::canConvertTo). */
export function convertTargets(from: FieldType): FieldType[] {
  const extra: Partial<Record<FieldType, FieldType[]>> = {
    text: ['select', 'multi_select', 'url', 'email', 'number', 'date'],
    long_text: ['select', 'multi_select', 'url', 'email', 'number', 'date'],
    select: ['multi_select'],
    multi_select: ['select'],
    number: ['money'],
  };
  const targets = new Set<FieldType>(['text', 'long_text', ...(extra[from] ?? [])]);
  targets.delete(from);
  return FIELD_TYPES.map((t) => t.type).filter((t) => targets.has(t));
}

/** Dedup can use these types (FieldType::dedupable). */
export const dedupable = (t: FieldType) => ['text', 'url', 'email', 'number', 'date', 'select'].includes(t);

const OPS: Record<FieldType, string[]> = {
  text: ['contains', 'not_contains', 'equals'],
  url: ['contains', 'not_contains', 'equals'],
  email: ['contains', 'not_contains', 'equals'],
  long_text: ['contains', 'not_contains'],
  number: ['eq', 'ne', 'lt', 'lte', 'gt', 'gte', 'between'],
  money: ['eq', 'lt', 'lte', 'gt', 'gte', 'between', 'currency_is'],
  money_range: ['overlaps', 'min_gte', 'max_lte', 'currency_is'],
  date: ['on', 'before', 'after', 'between', 'within_next_days', 'within_last_days', 'past_due'],
  select: ['is', 'is_not', 'is_any_of', 'is_none_of'],
  multi_select: ['has_any', 'has_all', 'has_none', 'not_superset_of_field'],
  checkbox: ['is_true', 'is_false'],
};

export function operators(t: FieldType): string[] {
  return t === 'checkbox' ? OPS[t] : [...OPS[t], 'is_empty', 'not_empty'];
}

export const OP_LABELS: Record<string, string> = {
  contains: 'contains', not_contains: 'does not contain', equals: 'is exactly',
  eq: '=', ne: '≠', lt: '<', lte: '≤', gt: '>', gte: '≥', between: 'is between',
  currency_is: 'currency is', overlaps: 'overlaps', min_gte: 'minimum ≥', max_lte: 'maximum ≤',
  on: 'is on', before: 'is before', after: 'is after', within_next_days: 'is within the next', within_last_days: 'is within the last',
  past_due: 'is past due', is: 'is', is_not: 'is not', is_any_of: 'is any of', is_none_of: 'is none of',
  has_any: 'has any of', has_all: 'has all of', has_none: 'has none of', not_superset_of_field: 'is missing some of',
  is_true: 'is checked', is_false: 'is not checked', is_empty: 'is empty', not_empty: 'is not empty',
};

/** Operators that take no value. */
export const VALUELESS = new Set(['is_empty', 'not_empty', 'past_due', 'is_true', 'is_false']);
/** Operators whose value is a [from, to] pair. */
export const PAIR_OPS = new Set(['between', 'overlaps']);
/** Operators whose value is a list of option ids. */
export const LIST_OPS = new Set(['is_any_of', 'is_none_of', 'has_any', 'has_all', 'has_none']);

/** System columns every tracker has (sortable; _title is also filterable). */
export const SYSTEM_COLUMNS: { key: string; label: string; type: FieldType }[] = [
  { key: '_title', label: 'Title', type: 'text' },
  { key: '_created_at', label: 'Created', type: 'date' },
  { key: '_updated_at', label: 'Updated', type: 'date' },
];
export const SYSTEM_DATE_OPS = ['on', 'before', 'after', 'between'];

/** A column descriptor for the table, filters and sort: a live field or a system column. */
export interface Column { key: string; label: string; type: FieldType; field?: RecordField }

export function liveFields(type: RecordType): RecordField[] {
  return type.fields.filter((f) => !f.archived_at).sort((a, b) => a.position - b.position);
}

export function allColumns(type: RecordType): Column[] {
  return [
    ...liveFields(type).map((f) => ({ key: f.key, label: f.label, type: f.type, field: f })),
    ...SYSTEM_COLUMNS.filter((c) => c.key !== '_title'),
  ];
}

export function columnFor(type: RecordType, key: string): Column | undefined {
  if (key === '_title') return SYSTEM_COLUMNS[0];
  return allColumns(type).find((c) => c.key === key);
}

export function operatorsFor(col: Column): string[] {
  if (col.key.startsWith('_')) return col.type === 'date' ? SYSTEM_DATE_OPS : OPS.text;
  return operators(col.type);
}

/* ── Values ────────────────────────────────────────────────────────────── */

export function isEmpty(v: FieldValue | undefined): boolean {
  return v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0);
}

export function optionsOf(field?: RecordField) {
  return field?.config.options ?? [];
}

const nf = (min = 0, max = 2) => new Intl.NumberFormat(undefined, { minimumFractionDigits: min, maximumFractionDigits: max });

export function formatMoney(amount: string | number | undefined, currency?: string): string {
  if (amount === undefined || amount === '') return '';
  const n = Number(amount);
  const text = Number.isFinite(n) ? nf(Number.isInteger(n) ? 0 : 2, 2).format(n) : String(amount);
  return currency ? `${currency} ${text}` : text;
}

const PERIOD_SHORT: Record<string, string> = { year: '/yr', month: '/mo', hour: '/hr' };

/** Plain-text rendering of a value (cells, cards, history, screen readers). */
export function displayValue(field: RecordField | undefined, type: FieldType, v: FieldValue | undefined): string {
  if (isEmpty(v)) return '';
  switch (type) {
    case 'select': return optionsOf(field).find((o) => o.id === v)?.label ?? String(v);
    case 'multi_select': {
      const opts = optionsOf(field);
      return (v as string[]).map((id) => opts.find((o) => o.id === id)?.label ?? id).join(', ');
    }
    case 'checkbox': return v ? 'Yes' : 'No';
    case 'number': return nf(0, 6).format(Number(v));
    case 'money': {
      const m = v as Money;
      return formatMoney(m.amount, m.currency) + (field?.config.period ? PERIOD_SHORT[field.config.period] : '');
    }
    case 'money_range': {
      const r = v as MoneyRange;
      const period = r.period ?? field?.config.period;
      const lo = r.min !== undefined ? formatMoney(r.min) : '';
      const hi = r.max !== undefined ? formatMoney(r.max) : '';
      const span = lo && hi ? `${lo}–${hi}` : lo ? `${lo}+` : `up to ${hi}`;
      return `${r.currency} ${span}${period ? PERIOD_SHORT[period] : ''}`;
    }
    case 'date': return formatDate(String(v));
    default: return String(v);
  }
}

export function formatDate(iso: string): string {
  if (!iso) return '';
  return parseDate(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

/**
 * Date entry: YYYY-MM-DD, or a keyword: today, tomorrow, yesterday, +7d / -3d, +2w, +1m.
 * Returns YYYY-MM-DD, or null if the text is not a date.
 */
export function parseDateInput(text: string, today: Date = new Date()): string | null {
  const t = text.trim().toLowerCase();
  if (!t) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) {
    const d = parseDate(t);
    return Number.isNaN(d.getTime()) || localDateString(d) !== t ? null : t;
  }
  const base = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const words: Record<string, number> = { today: 0, tomorrow: 1, yesterday: -1 };
  if (t in words) { base.setDate(base.getDate() + words[t]); return localDateString(base); }
  const m = /^([+-])\s*(\d{1,4})\s*([dwm])$/.exec(t);
  if (!m) return null;
  const n = Number(m[2]) * (m[1] === '-' ? -1 : 1);
  if (m[3] === 'm') base.setMonth(base.getMonth() + n);
  else base.setDate(base.getDate() + n * (m[3] === 'w' ? 7 : 1));
  return localDateString(base);
}

/* ── Query spec in the URL ─────────────────────────────────────────────── */

/** base64url without padding, UTF-8 safe. */
export function encodeB64(data: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(data));
  let bin = '';
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeB64<T>(s: string | null): T | null {
  if (!s) return null;
  try {
    const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))) as T;
  } catch {
    return null;
  }
}

export function sortToString(sort: SortKey[]): string {
  return sort.map((s) => `${s.field}:${s.dir}`).join(',');
}

export function sortFromString(s: string | null): SortKey[] | null {
  if (s === null) return null;
  if (s === '') return [];
  return s.split(',').map((part) => {
    const [field, dir] = part.split(':');
    return { field, dir: dir === 'desc' ? 'desc' : 'asc' } as SortKey;
  }).filter((k) => k.field);
}

export const EMPTY_FILTERS: Filters = { match: 'all', rules: [] };

export type Archived = 'exclude' | 'only' | 'include';

/** Everything that decides what the table shows. A saved view stores all but page/archived. */
export interface TableState {
  q: string;
  filters: Filters;
  sort: SortKey[];
  columns: ViewColumn[];
  page: number;
  archived: Archived;
}

/** The columns a tracker shows when nothing is saved: every live field, then Updated. */
export function defaultColumns(type: RecordType): ViewColumn[] {
  return [...liveFields(type).filter((f) => f.key !== type.title_field_key).map((f) => ({ key: f.key })), { key: '_updated_at' }];
}

/** A view's columns, dropping keys the tracker no longer has and adding new fields at the end, hidden. */
export function reconcileColumns(type: RecordType, cols: ViewColumn[] | undefined): ViewColumn[] {
  if (!cols || cols.length === 0) return defaultColumns(type);
  const valid = new Set(allColumns(type).map((c) => c.key));
  valid.delete(type.title_field_key);
  const kept = cols.filter((c) => valid.has(c.key));
  const seen = new Set(kept.map((c) => c.key));
  const added = [...valid].filter((k) => !seen.has(k)).map((key) => ({ key, hidden: true }));
  return [...kept, ...added];
}

export function viewState(type: RecordType, view: SavedView | null): Omit<TableState, 'page' | 'archived'> {
  return {
    q: view?.search ?? '',
    filters: view?.filters?.rules ? view.filters : EMPTY_FILTERS,
    sort: view?.sort ?? [],
    columns: reconcileColumns(type, view?.columns),
  };
}

/** Read the table state from the URL; anything absent comes from the view. */
export function stateFromParams(params: URLSearchParams, type: RecordType, view: SavedView | null): TableState {
  const base = viewState(type, view);
  const archived = params.get('a');
  return {
    q: params.has('q') ? params.get('q') ?? '' : base.q,
    filters: decodeB64<Filters>(params.get('f')) ?? base.filters,
    sort: sortFromString(params.get('s')) ?? base.sort,
    columns: params.has('c') ? reconcileColumns(type, decodeB64<ViewColumn[]>(params.get('c')) ?? undefined) : base.columns,
    page: Math.max(1, Number(params.get('p')) || 1),
    archived: archived === 'only' || archived === 'include' ? archived : 'exclude',
  };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** URL params for a state, writing only what differs from the view (so a saved view has a clean URL). */
export function paramsFromState(state: TableState, type: RecordType, view: SavedView | null, viewId: string | null): URLSearchParams {
  const base = viewState(type, view);
  const p = new URLSearchParams();
  if (viewId) p.set('v', viewId);
  if (state.q !== base.q) p.set('q', state.q);
  if (!same(state.filters, base.filters)) p.set('f', encodeB64(state.filters));
  if (!same(state.sort, base.sort)) p.set('s', sortToString(state.sort));
  if (!same(state.columns, base.columns)) p.set('c', encodeB64(state.columns));
  if (state.page > 1) p.set('p', String(state.page));
  if (state.archived !== 'exclude') p.set('a', state.archived);
  return p;
}

/** True when the table differs from the saved view (shows "Save view"). */
export function isDirty(state: TableState, type: RecordType, view: SavedView | null): boolean {
  const base = viewState(type, view);
  return state.q !== base.q || !same(state.filters, base.filters) || !same(state.sort, base.sort) || !same(state.columns, base.columns);
}

/** Rules complete enough to send: an incomplete rule in the builder is not applied yet. */
export function completeRules(filters: Filters): Filters {
  return {
    match: filters.match,
    rules: filters.rules.filter((r: FilterRule) => {
      if (VALUELESS.has(r.op)) return true;
      if (PAIR_OPS.has(r.op)) return Array.isArray(r.value) && r.value.some((x) => x !== '' && x !== null && x !== undefined);
      if (LIST_OPS.has(r.op)) return Array.isArray(r.value) && r.value.length > 0;
      return r.value !== '' && r.value !== null && r.value !== undefined;
    }),
  };
}

/* ── Errors ────────────────────────────────────────────────────────────── */

type ApiError = { response?: { status?: number; data?: { message?: string; errors?: Record<string, string[]> } } };

export function errorStatus(err: unknown): number | undefined {
  return (err as ApiError)?.response?.status;
}

/** The first validation message, or the API message, or a fallback. */
export function errorMessage(err: unknown, fallback = 'Something went wrong. Try again.'): string {
  const data = (err as ApiError)?.response?.data;
  const first = data?.errors ? Object.values(data.errors)[0]?.[0] : undefined;
  return first ?? data?.message ?? fallback;
}

export function fieldErrors(err: unknown): Record<string, string> {
  const errors = (err as ApiError)?.response?.data?.errors ?? {};
  return Object.fromEntries(Object.entries(errors).map(([k, v]) => [k, v[0]]));
}
