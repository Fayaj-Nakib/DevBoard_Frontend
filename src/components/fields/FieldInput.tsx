'use client';

import { useId, useState } from 'react';
import { Check, ChevronDown, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { OptionChip } from '@/components/fields/FieldValue';
import { DEFAULT_CURRENCY, formatDate, optionsOf, parseDateInput } from '@/lib/records';
import type { FieldType, FieldValue, Money, MoneyRange, RecordField } from '@/types/records';

/**
 * The editable form of a value. Text-like values are strings while typing; money is
 * {amount, currency}; ranges {min, max, currency}; selects an id (or ids); checkbox a boolean.
 */
export type Draft = string | boolean | string[] | { amount: string; currency: string } | { min: string; max: string; currency: string } | null;

export function toDraft(type: FieldType, field: RecordField | undefined, v: FieldValue | undefined): Draft {
  const currency = field?.config.currency ?? DEFAULT_CURRENCY;
  switch (type) {
    case 'checkbox': return Boolean(v);
    case 'multi_select': return Array.isArray(v) ? v : [];
    case 'select': return typeof v === 'string' ? v : null;
    case 'money': {
      const m = v as Money | null | undefined;
      return { amount: m?.amount ?? '', currency: m?.currency ?? currency };
    }
    case 'money_range': {
      const r = v as MoneyRange | null | undefined;
      return { min: r?.min ?? '', max: r?.max ?? '', currency: r?.currency ?? currency };
    }
    default: return v === null || v === undefined ? '' : String(v);
  }
}

export class DraftError extends Error {}

/** The API value for a draft (null clears the field). Throws DraftError for an unreadable date. */
export function fromDraft(type: FieldType, d: Draft): FieldValue {
  switch (type) {
    case 'checkbox': return Boolean(d);
    case 'multi_select': return Array.isArray(d) && d.length ? d : null;
    case 'select': return typeof d === 'string' && d ? d : null;
    case 'money': {
      const m = d as { amount: string; currency: string };
      return m.amount.trim() === '' ? null : { amount: m.amount.trim().replace(/,/g, ''), currency: m.currency.trim().toUpperCase() };
    }
    case 'money_range': {
      const r = d as { min: string; max: string; currency: string };
      const min = r.min.trim().replace(/,/g, '');
      const max = r.max.trim().replace(/,/g, '');
      if (!min && !max) return null;
      return { ...(min ? { min } : {}), ...(max ? { max } : {}), currency: r.currency.trim().toUpperCase() } as MoneyRange;
    }
    case 'number': {
      const s = String(d ?? '').trim().replace(/,/g, '');
      if (s === '') return null;
      const n = Number(s);
      return Number.isFinite(n) ? n : s; // the API explains a bad number
    }
    case 'date': {
      const s = String(d ?? '').trim();
      if (s === '') return null;
      const iso = parseDateInput(s);
      if (!iso) throw new DraftError('Enter a date like 2027-03-31, today, tomorrow or +7d.');
      return iso;
    }
    default: {
      const s = String(d ?? '');
      return s.trim() === '' ? null : s;
    }
  }
}

interface Props {
  type: FieldType;
  field?: RecordField;
  value: Draft;
  onChange: (d: Draft) => void;
  /** A final choice was made (an option picked, Enter in a single-line input): save it. */
  onCommit?: (d: Draft) => void;
  /** Accessible name; visually hidden in table cells. */
  label: string;
  id?: string;
  autoFocus?: boolean;
  /** "cell" is compact for inline table editing; "form" is the drawer and dialogs. */
  variant?: 'cell' | 'form';
  invalid?: boolean;
  describedBy?: string;
}

export function FieldInput({ type, field, value, onChange, onCommit, label, id, autoFocus, variant = 'form', invalid, describedBy }: Props) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const common = {
    id: inputId,
    'aria-label': label,
    'aria-invalid': invalid || undefined,
    'aria-describedby': describedBy,
    autoFocus,
  };
  const cell = variant === 'cell';
  const box = cell ? 'h-8 rounded-none border-0 shadow-none focus-visible:ring-2 focus-visible:ring-inset' : '';

  switch (type) {
    case 'checkbox':
      return (
        <Checkbox
          {...common}
          checked={Boolean(value)}
          onCheckedChange={(c) => { onChange(Boolean(c)); onCommit?.(Boolean(c)); }}
        />
      );

    case 'long_text':
      return (
        <Textarea {...common} value={String(value ?? '')} onChange={(e) => onChange(e.target.value)}
                  className={cn('min-h-24', cell && 'min-h-20 rounded-none')} rows={cell ? 3 : 5} />
      );

    case 'select':
    case 'multi_select':
      return cell ? (
        <OptionPicker type={type} field={field} value={value} onChange={onChange} onCommit={onCommit}
                      label={label} autoFocus={autoFocus} compact />
      ) : (
        <OptionPopover type={type} field={field} value={value} onChange={onChange} onCommit={onCommit}
                       label={label} id={inputId} autoFocus={autoFocus} invalid={invalid} describedBy={describedBy} />
      );

    case 'money': {
      const m = value as { amount: string; currency: string };
      return (
        <div className={cn('flex gap-1', cell && 'bg-background')}>
          <Input {...common} inputMode="decimal" placeholder="Amount" value={m.amount} className={cn(box, 'min-w-0 flex-1 tabular-nums')}
                 onChange={(e) => onChange({ ...m, amount: e.target.value })}
                 onKeyDown={(e) => { if (e.key === 'Enter') onCommit?.({ ...m, amount: e.currentTarget.value }); }} />
          <CurrencyInput value={m.currency} onChange={(c) => onChange({ ...m, currency: c })} label={`${label} currency`} className={box} />
        </div>
      );
    }

    case 'money_range': {
      const r = value as { min: string; max: string; currency: string };
      return (
        <div className={cn('flex items-center gap-1', cell && 'bg-background')}>
          <Input {...common} aria-label={`${label} minimum`} inputMode="decimal" placeholder="Min" value={r.min} className={cn(box, 'min-w-0 flex-1 tabular-nums')}
                 onChange={(e) => onChange({ ...r, min: e.target.value })} />
          <span aria-hidden className="text-foreground-muted">–</span>
          <Input id={`${inputId}-max`} aria-label={`${label} maximum`} inputMode="decimal" placeholder="Max" value={r.max} className={cn(box, 'min-w-0 flex-1 tabular-nums')}
                 onChange={(e) => onChange({ ...r, max: e.target.value })}
                 onKeyDown={(e) => { if (e.key === 'Enter') onCommit?.({ ...r, max: e.currentTarget.value }); }} />
          <CurrencyInput value={r.currency} onChange={(c) => onChange({ ...r, currency: c })} label={`${label} currency`} className={box} />
        </div>
      );
    }

    case 'date':
      return <DateInput {...common} value={String(value ?? '')} onChange={onChange} onCommit={onCommit} className={box} cell={cell} />;

    default: {
      const htmlType = type === 'url' ? 'url' : type === 'email' ? 'email' : 'text';
      return (
        <Input {...common} type={htmlType} inputMode={type === 'number' ? 'decimal' : undefined}
               value={String(value ?? '')} className={cn(box, type === 'number' && 'tabular-nums')}
               placeholder={type === 'url' ? 'https://' : undefined}
               onChange={(e) => onChange(e.target.value)}
               onKeyDown={(e) => { if (e.key === 'Enter') onCommit?.(e.currentTarget.value); }} />
      );
    }
  }
}

function CurrencyInput({ value, onChange, label, className }: { value: string; onChange: (v: string) => void; label: string; className?: string }) {
  return (
    <Input aria-label={label} value={value} maxLength={3} spellCheck={false} autoComplete="off"
           className={cn('w-16 shrink-0 uppercase', className)} title="ISO 4217 currency code, e.g. BDT, EUR, USD"
           onChange={(e) => onChange(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))} />
  );
}

/** A text box that also understands today / tomorrow / +7d, with a native date picker beside it. */
function DateInput({ value, onChange, onCommit, className, cell, ...common }: {
  value: string; onChange: (d: Draft) => void; onCommit?: (d: Draft) => void; className?: string; cell: boolean;
  id: string; 'aria-label': string; 'aria-invalid'?: boolean; 'aria-describedby'?: string; autoFocus?: boolean;
}) {
  const parsed = parseDateInput(value);
  const hintId = `${common.id}-hint`;
  return (
    <div className={cn('flex items-center gap-1', cell && 'bg-background')}>
      <Input {...common} value={value} placeholder="YYYY-MM-DD, today, +7d" autoComplete="off"
             aria-describedby={[common['aria-describedby'], hintId].filter(Boolean).join(' ')}
             className={cn(className, 'min-w-0 flex-1')}
             onChange={(e) => onChange(e.target.value)}
             onKeyDown={(e) => { if (e.key === 'Enter') onCommit?.(e.currentTarget.value); }} />
      <input type="date" aria-label={`${common['aria-label']}: pick from calendar`} tabIndex={cell ? -1 : 0}
             value={parsed ?? ''} onChange={(e) => { onChange(e.target.value); if (cell) onCommit?.(e.target.value); }}
             className="h-8 w-9 shrink-0 cursor-pointer rounded-md border border-input bg-transparent px-1 text-transparent [color-scheme:light] dark:[color-scheme:dark] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
      <span id={hintId} className="sr-only" aria-live="polite">
        {value && parsed && parsed !== value ? `Means ${formatDate(parsed)}` : ''}
      </span>
      {!cell && value && parsed && parsed !== value && (
        <span className="shrink-0 text-xs text-foreground-tertiary" aria-hidden>{formatDate(parsed)}</span>
      )}
    </div>
  );
}

/** Forms: a button showing the current choice; the type-ahead list opens in a popover. */
function OptionPopover({ type, field, value, onChange, onCommit, label, id, autoFocus, invalid, describedBy }: {
  type: 'select' | 'multi_select'; field?: RecordField; value: Draft; onChange: (d: Draft) => void;
  onCommit?: (d: Draft) => void; label: string; id: string; autoFocus?: boolean; invalid?: boolean; describedBy?: string;
}) {
  const [open, setOpen] = useState(false);
  const options = optionsOf(field);
  const selected = type === 'multi_select' ? (value as string[]) : value ? [value as string] : [];
  // The name includes what the button shows, so speech input ("click Interview") works too.
  const shown = selected.length === 0 ? 'Choose…' : selected.map((sid) => options.find((o) => o.id === sid)?.label ?? sid).join(', ');
  return (
    <Popover open={open} onOpenChange={(o) => {
      setOpen(o);
      // Multi select: closing the list is the moment to save the toggled set.
      if (!o && type === 'multi_select') onCommit?.(selected);
    }}>
      <PopoverTrigger id={id} autoFocus={autoFocus} aria-label={`${label}: ${shown}`} aria-invalid={invalid || undefined} aria-describedby={describedBy}
                      className="flex min-h-8 w-full items-center gap-1 rounded-lg border border-input bg-transparent px-2 py-1 text-left text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive dark:bg-input/30">
        <span className="flex min-w-0 flex-1 flex-wrap gap-1">
          {selected.length === 0
            ? <span className="text-muted-foreground">Choose…</span>
            : selected.map((sid) => <OptionChip key={sid} option={options.find((o) => o.id === sid) ?? { label: sid }} />)}
        </span>
        <ChevronDown className="h-4 w-4 flex-shrink-0 opacity-60" aria-hidden />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-0">
        <OptionPicker type={type} field={field} value={value} label={label} autoFocus compact={false}
                      onChange={onChange}
                      onCommit={(d) => { onCommit?.(d); setOpen(false); }} />
      </PopoverContent>
    </Popover>
  );
}

/** Type-ahead list of options. Single select: picking commits. Multi select: toggles, chips above. */
function OptionPicker({ type, field, value, onChange, onCommit, label, autoFocus, compact }: {
  type: 'select' | 'multi_select'; field?: RecordField; value: Draft; onChange: (d: Draft) => void;
  onCommit?: (d: Draft) => void; label: string; autoFocus?: boolean; compact: boolean;
}) {
  const [search, setSearch] = useState('');
  const options = optionsOf(field);
  const selected = type === 'multi_select' ? (value as string[]) : value ? [value as string] : [];
  const pickable = options.filter((o) => !o.archived || selected.includes(o.id));

  const pick = (id: string | null) => {
    if (type === 'select') {
      onChange(id);
      onCommit?.(id);
      return;
    }
    const next = id === null ? [] : selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id];
    // Keep the tracker's option order, as the API stores it.
    const ordered = options.map((o) => o.id).filter((oid) => next.includes(oid));
    onChange(ordered);
  };

  return (
    <Command className={cn('h-auto rounded-lg border border-border bg-popover', compact && 'w-64 shadow-lg')} label={label}>
      {type === 'multi_select' && selected.length > 0 && (
        <div className="flex flex-wrap gap-1 px-2 pt-2">
          {selected.map((id) => {
            const o = options.find((x) => x.id === id);
            return (
              <button key={id} type="button" onClick={() => pick(id)} aria-label={`Remove ${o?.label ?? id}`}
                      className="inline-flex items-center gap-0.5 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <OptionChip option={o ?? { label: id }} />
                <X className="h-3 w-3 text-foreground-muted" aria-hidden />
              </button>
            );
          })}
        </div>
      )}
      <CommandInput value={search} onValueChange={setSearch} placeholder={`Find ${label.toLowerCase()}…`} autoFocus={autoFocus} aria-label={label} />
      <CommandList className="max-h-56">
        <CommandEmpty>No matching option.</CommandEmpty>
        {pickable.map((o) => (
          <CommandItem key={o.id} value={`${o.label} ${o.id}`} onSelect={() => pick(o.id)} className="flex items-center gap-2">
            <span className="flex h-4 w-4 shrink-0 items-center justify-center" aria-hidden>
              {selected.includes(o.id) && <Check className="h-3.5 w-3.5" />}
            </span>
            <OptionChip option={o} />
            {o.archived && <span className="text-xs text-foreground-muted">(archived)</span>}
          </CommandItem>
        ))}
        {selected.length > 0 && (
          <CommandItem value="__clear__ clear none" onSelect={() => pick(null)} className="text-foreground-secondary">
            <span className="h-4 w-4" aria-hidden />Clear
          </CommandItem>
        )}
      </CommandList>
      {type === 'multi_select' && onCommit && (
        <div className="flex justify-end border-t border-border p-1.5">
          <button type="button" onClick={() => onCommit(selected)}
                  className="rounded px-2 py-1 text-xs font-medium text-primary hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            Done
          </button>
        </div>
      )}
    </Command>
  );
}
