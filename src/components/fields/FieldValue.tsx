'use client';

import { Check, Minus } from 'lucide-react';
import { cn } from '@/lib/utils';
import { displayValue, isEmpty, optionsOf } from '@/lib/records';
import type { FieldOption, FieldType, FieldValue as Value, RecordField } from '@/types/records';

/** Chip colours: text on a tinted background, AA contrast in light and dark. */
const CHIP: Record<string, string> = {
  gray: 'bg-zinc-100 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-100',
  red: 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200',
  orange: 'bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-200',
  amber: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200',
  green: 'bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-200',
  teal: 'bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-200',
  blue: 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200',
  indigo: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200',
  purple: 'bg-purple-100 text-purple-800 dark:bg-purple-950 dark:text-purple-200',
  pink: 'bg-pink-100 text-pink-800 dark:bg-pink-950 dark:text-pink-200',
};

export function OptionChip({ option, className }: { option: Pick<FieldOption, 'label' | 'color'>; className?: string }) {
  return (
    <span className={cn('inline-flex max-w-full items-center rounded px-1.5 py-0.5 text-xs font-medium', CHIP[option.color ?? 'gray'] ?? CHIP.gray, className)}>
      <span className="truncate">{option.label}</span>
    </span>
  );
}

/**
 * Read-only rendering of one value. Links open in a new tab; colour is never the only
 * signal (chips carry their label).
 */
export function FieldValue({ field, type, value, className }: {
  field?: RecordField;
  type: FieldType;
  value: Value | undefined;
  className?: string;
}) {
  if (type === 'checkbox') {
    return value
      ? <span className={cn('inline-flex items-center gap-1 text-foreground', className)}><Check className="h-4 w-4" aria-hidden /><span className="sr-only">Yes</span></span>
      : <span className={cn('inline-flex items-center text-foreground-muted', className)}><Minus className="h-4 w-4" aria-hidden /><span className="sr-only">No</span></span>;
  }
  if (isEmpty(value)) return <span className={cn('text-foreground-muted', className)} aria-label="Empty" />;

  if (type === 'select' || type === 'multi_select') {
    const opts = optionsOf(field);
    const ids = type === 'select' ? [value as string] : (value as string[]);
    return (
      <span className={cn('flex min-w-0 flex-wrap gap-1', className)}>
        {ids.map((id) => <OptionChip key={id} option={opts.find((o) => o.id === id) ?? { label: id }} />)}
      </span>
    );
  }
  if (type === 'url') {
    const href = String(value);
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}
         className={cn('truncate text-primary underline-offset-2 hover:underline', className)}>
        {href.replace(/^https?:\/\/(www\.)?/, '')}
      </a>
    );
  }
  if (type === 'email') {
    return (
      <a href={`mailto:${String(value)}`} onClick={(e) => e.stopPropagation()}
         className={cn('truncate text-primary underline-offset-2 hover:underline', className)}>
        {String(value)}
      </a>
    );
  }
  const text = displayValue(field, type, value);
  return (
    <span className={cn('truncate', (type === 'number' || type === 'money' || type === 'money_range') && 'tabular-nums', type === 'long_text' && 'line-clamp-2 whitespace-pre-line', className)}>
      {text}
    </span>
  );
}
