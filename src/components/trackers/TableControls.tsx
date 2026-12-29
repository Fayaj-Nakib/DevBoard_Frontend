'use client';

import { useState } from 'react';
import { ArrowDownUp, Columns3, Filter, Plus, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  LIST_OPS, OP_LABELS, PAIR_OPS, VALUELESS, allColumns, columnFor, completeRules, operatorsFor, optionsOf, sortable,
  type Column,
} from '@/lib/records';
import type { FilterRule, Filters, RecordType, SortKey, ViewColumn } from '@/types/records';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';

const triggerCls = (active: boolean) => cn(
  'inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
  active ? 'border-primary/50 bg-primary-subtle text-primary-subtle-foreground' : 'border-border text-foreground-secondary hover:bg-accent hover:text-foreground',
);

const selectCls = 'h-8 rounded-md border border-input bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring';

/** Columns a rule or sort can use: every live field, plus the system columns. */
function pickable(type: RecordType): Column[] {
  return [columnFor(type, '_title')!, ...allColumns(type)];
}

function defaultValue(col: Column, op: string): unknown {
  if (VALUELESS.has(op)) return undefined;
  if (PAIR_OPS.has(op)) return ['', ''];
  if (LIST_OPS.has(op)) return [];
  if (op === 'within_next_days' || op === 'within_last_days') return op === 'within_next_days' ? 7 : 30;
  if (op === 'currency_is') return col.field?.config.currency ?? 'BDT';
  return '';
}

/* ── Filter ─────────────────────────────────────────────────────────────── */

export function FilterMenu({ type, filters, onChange }: { type: RecordType; filters: Filters; onChange: (f: Filters) => void }) {
  const cols = pickable(type);
  const applied = completeRules(filters).rules.length;

  const update = (i: number, rule: FilterRule) => onChange({ ...filters, rules: filters.rules.map((r, j) => (j === i ? rule : r)) });
  const add = () => {
    const col = cols.find((c) => c.key === type.title_field_key) ?? cols[0];
    const op = operatorsFor(col)[0];
    onChange({ ...filters, rules: [...filters.rules, { field: col.key, op, value: defaultValue(col, op) }] });
  };

  return (
    <Popover>
      <PopoverTrigger className={triggerCls(applied > 0)} aria-label={applied ? `Filter, ${applied} rule${applied > 1 ? 's' : ''} applied` : 'Filter'}>
        <Filter className="h-4 w-4" aria-hidden />Filter{applied > 0 && <span className="rounded bg-primary px-1 text-[11px] text-primary-foreground">{applied}</span>}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(92vw,40rem)] p-3">
        <div className="mb-2 flex items-center gap-2 text-sm">
          <span className="text-foreground-secondary">Show rows matching</span>
          <select aria-label="Match" className={selectCls} value={filters.match}
                  onChange={(e) => onChange({ ...filters, match: e.target.value as 'all' | 'any' })}>
            <option value="all">all rules</option>
            <option value="any">any rule</option>
          </select>
        </div>
        {filters.rules.length === 0 && <p className="py-2 text-sm text-foreground-tertiary">No filters. Add a rule to narrow the table.</p>}
        <ul className="space-y-2">
          {filters.rules.map((rule, i) => {
            const col = columnFor(type, rule.field) ?? cols[0];
            const ops = operatorsFor(col);
            return (
              <li key={i} className="flex flex-wrap items-center gap-1.5" aria-label={`Rule ${i + 1}`}>
                <select aria-label={`Rule ${i + 1} column`} className={cn(selectCls, 'w-40')} value={col.key}
                        onChange={(e) => {
                          const next = columnFor(type, e.target.value)!;
                          const op = operatorsFor(next)[0];
                          update(i, { field: next.key, op, value: defaultValue(next, op) });
                        }}>
                  {cols.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
                </select>
                <select aria-label={`Rule ${i + 1} condition`} className={cn(selectCls, 'w-40')} value={rule.op}
                        onChange={(e) => update(i, { ...rule, op: e.target.value, value: defaultValue(col, e.target.value) })}>
                  {ops.map((o) => <option key={o} value={o}>{OP_LABELS[o] ?? o}</option>)}
                </select>
                <RuleValue type={type} col={col} rule={rule} index={i} onChange={(value) => update(i, { ...rule, value })} />
                <button type="button" aria-label={`Remove rule ${i + 1}`}
                        onClick={() => onChange({ ...filters, rules: filters.rules.filter((_, j) => j !== i) })}
                        className="ml-auto flex h-8 w-8 items-center justify-center rounded-md text-foreground-muted hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <X className="h-4 w-4" aria-hidden />
                </button>
              </li>
            );
          })}
        </ul>
        <div className="mt-3 flex items-center justify-between">
          <button type="button" onClick={add} disabled={filters.rules.length >= 20}
                  className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-sm font-medium text-primary hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50">
            <Plus className="h-4 w-4" aria-hidden />Add rule
          </button>
          {filters.rules.length > 0 && (
            <button type="button" onClick={() => onChange({ ...filters, rules: [] })}
                    className="rounded px-1.5 py-1 text-sm text-foreground-secondary hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              Clear all
            </button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function RuleValue({ type, col, rule, index, onChange }: { type: RecordType; col: Column; rule: FilterRule; index: number; onChange: (v: unknown) => void }) {
  const label = `Rule ${index + 1} value`;
  if (VALUELESS.has(rule.op)) return null;
  const inputType = col.type === 'date' ? 'date' : (col.type === 'number' || col.type === 'money' || col.type === 'money_range') ? 'number' : 'text';

  if (rule.op === 'not_superset_of_field') {
    // Another multi select whose options all exist here (e.g. "Documents ready" vs "Documents required").
    const mine = new Set(optionsOf(col.field).map((o) => o.id));
    const others = allColumns(type).filter((c) => c.type === 'multi_select' && c.key !== col.key
      && optionsOf(c.field).every((o) => mine.has(o.id)));
    return (
      <select aria-label={label} className={cn(selectCls, 'w-48')} value={String(rule.value ?? '')} onChange={(e) => onChange(e.target.value)}>
        <option value="">Choose a column…</option>
        {others.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
      </select>
    );
  }
  if (rule.op === 'within_next_days' || rule.op === 'within_last_days') {
    return (
      <span className="flex items-center gap-1 text-sm">
        <Input aria-label={label} type="number" min={0} max={3650} className="h-8 w-20" value={String(rule.value ?? '')}
               onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))} />days
      </span>
    );
  }
  if (rule.op === 'currency_is') {
    return <Input aria-label={label} maxLength={3} className="h-8 w-20 uppercase" value={String(rule.value ?? '')}
                  onChange={(e) => onChange(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))} />;
  }
  if (PAIR_OPS.has(rule.op)) {
    const pair = Array.isArray(rule.value) ? rule.value : ['', ''];
    return (
      <span className="flex items-center gap-1">
        <Input aria-label={`${label}, from`} type={inputType} className="h-8 w-32" value={String(pair[0] ?? '')}
               onChange={(e) => onChange([e.target.value, pair[1] ?? ''])} />
        <span aria-hidden>–</span>
        <Input aria-label={`${label}, to`} type={inputType} className="h-8 w-32" value={String(pair[1] ?? '')}
               onChange={(e) => onChange([pair[0] ?? '', e.target.value])} />
      </span>
    );
  }
  if (col.type === 'select' || col.type === 'multi_select') {
    const opts = optionsOf(col.field);
    if (LIST_OPS.has(rule.op)) {
      const chosen = Array.isArray(rule.value) ? (rule.value as string[]) : [];
      return (
        <fieldset className="flex max-w-full flex-wrap gap-x-3 gap-y-1" aria-label={label}>
          {opts.map((o) => (
            <label key={o.id} className="flex items-center gap-1.5 text-sm">
              <Checkbox checked={chosen.includes(o.id)}
                        onCheckedChange={(v) => onChange(v ? [...chosen, o.id] : chosen.filter((x) => x !== o.id))} />
              {o.label}
            </label>
          ))}
        </fieldset>
      );
    }
    return (
      <select aria-label={label} className={cn(selectCls, 'w-40')} value={String(rule.value ?? '')} onChange={(e) => onChange(e.target.value)}>
        <option value="">Choose…</option>
        {opts.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
      </select>
    );
  }
  return <Input aria-label={label} type={inputType} className="h-8 w-40" value={String(rule.value ?? '')}
                onChange={(e) => onChange(e.target.value)} />;
}

/* ── Sort ───────────────────────────────────────────────────────────────── */

export function SortMenu({ type, sort, onChange }: { type: RecordType; sort: SortKey[]; onChange: (s: SortKey[]) => void }) {
  const cols = pickable(type).filter((c) => c.key.startsWith('_') || sortable(c.type));
  const unused = cols.filter((c) => !sort.some((s) => s.field === c.key));
  return (
    <Popover>
      <PopoverTrigger className={triggerCls(sort.length > 0)} aria-label={sort.length ? `Sort, ${sort.length} key${sort.length > 1 ? 's' : ''}` : 'Sort'}>
        <ArrowDownUp className="h-4 w-4" aria-hidden />Sort{sort.length > 0 && <span className="rounded bg-primary px-1 text-[11px] text-primary-foreground">{sort.length}</span>}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(92vw,26rem)] p-3">
        {sort.length === 0 && <p className="py-1 text-sm text-foreground-tertiary">Rows are in the order they were last updated.</p>}
        <ol className="space-y-2">
          {sort.map((s, i) => (
            <li key={s.field} className="flex items-center gap-1.5">
              <span className="w-12 text-xs text-foreground-tertiary">{i === 0 ? 'Sort by' : 'then by'}</span>
              <select aria-label={`Sort key ${i + 1}`} className={cn(selectCls, 'flex-1')} value={s.field}
                      onChange={(e) => onChange(sort.map((x, j) => (j === i ? { ...x, field: e.target.value } : x)))}>
                {[columnFor(type, s.field)!, ...unused].filter(Boolean).map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
              </select>
              <select aria-label={`Sort key ${i + 1} direction`} className={selectCls} value={s.dir}
                      onChange={(e) => onChange(sort.map((x, j) => (j === i ? { ...x, dir: e.target.value as 'asc' | 'desc' } : x)))}>
                <option value="asc">Ascending</option>
                <option value="desc">Descending</option>
              </select>
              <button type="button" aria-label={`Remove sort key ${i + 1}`} onClick={() => onChange(sort.filter((_, j) => j !== i))}
                      className="flex h-8 w-8 items-center justify-center rounded-md text-foreground-muted hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <X className="h-4 w-4" aria-hidden />
              </button>
            </li>
          ))}
        </ol>
        {sort.length < 3 && unused.length > 0 && (
          <button type="button" onClick={() => onChange([...sort, { field: unused[0].key, dir: 'asc' }])}
                  className="mt-3 inline-flex items-center gap-1 rounded px-1.5 py-1 text-sm font-medium text-primary hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <Plus className="h-4 w-4" aria-hidden />Add sort
          </button>
        )}
      </PopoverContent>
    </Popover>
  );
}

/* ── Columns ────────────────────────────────────────────────────────────── */

export function ColumnsMenu({ type, columns, onChange }: { type: RecordType; columns: ViewColumn[]; onChange: (c: ViewColumn[]) => void }) {
  const [q, setQ] = useState('');
  const hidden = columns.filter((c) => c.hidden).length;
  const shown = columns.filter((c) => columnFor(type, c.key)?.label.toLowerCase().includes(q.toLowerCase()));
  return (
    <Popover>
      <PopoverTrigger className={triggerCls(hidden > 0)} aria-label={hidden ? `Columns, ${hidden} hidden` : 'Columns'}>
        <Columns3 className="h-4 w-4" aria-hidden />Columns
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 p-2">
        <Input aria-label="Find a column" placeholder="Find a column…" value={q} onChange={(e) => setQ(e.target.value)} className="mb-2 h-8" />
        <ul className="max-h-72 space-y-0.5 overflow-y-auto">
          {shown.map((c) => {
            const col = columnFor(type, c.key)!;
            return (
              <li key={c.key}>
                <label className="flex items-center gap-2 rounded px-1.5 py-1 text-sm hover:bg-accent">
                  <Checkbox checked={!c.hidden} onCheckedChange={(v) => onChange(columns.map((x) => (x.key === c.key ? { ...x, hidden: !v } : x)))} />
                  <span className="truncate">{col.label}</span>
                </label>
              </li>
            );
          })}
        </ul>
        <div className="mt-2 flex justify-between border-t border-border pt-2 text-sm">
          <button type="button" className="rounded px-1.5 py-1 text-primary hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => onChange(columns.map((c) => ({ ...c, hidden: false })))}>Show all</button>
          <button type="button" className="rounded px-1.5 py-1 text-foreground-secondary hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => onChange(columns.map((c) => ({ ...c, hidden: true })))}>Hide all</button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
