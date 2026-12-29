'use client';

import { useFieldArray, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Archive, ArchiveRestore, Plus } from 'lucide-react';

import api from '@/lib/api';
import { cn } from '@/lib/utils';
import { DEFAULT_CURRENCY, FIELD_TYPES, OPTION_COLORS, errorMessage, fieldErrors } from '@/lib/records';
import type { FieldType, RecordField } from '@/types/records';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { OptionChip } from '@/components/fields/FieldValue';

const optionSchema = z.object({
  id: z.string().optional(),
  label: z.string().trim().min(1, 'Name the option.').max(80),
  color: z.enum(OPTION_COLORS),
  group: z.enum(['open', 'closed']),
  archived: z.boolean(),
});

const schema = z.object({
  label: z.string().trim().min(1, 'Name the column.').max(80, 'Use at most 80 characters.'),
  type: z.enum(FIELD_TYPES.map((t) => t.type) as [FieldType, ...FieldType[]]),
  required: z.boolean(),
  options: z.array(optionSchema).max(200),
  currency: z.string().trim().regex(/^[A-Za-z]{3}$/, 'Use a 3-letter ISO code, e.g. BDT.'),
  period: z.enum(['', 'year', 'month', 'hour']),
  dashboard: z.boolean(),
}).superRefine((v, ctx) => {
  if ((v.type === 'select' || v.type === 'multi_select') && v.options.filter((o) => !o.archived).length === 0) {
    ctx.addIssue({ code: 'custom', path: ['options'], message: 'Add at least one option.' });
  }
  const labels = v.options.map((o) => o.label.trim().toLowerCase());
  labels.forEach((l, i) => {
    if (l && labels.indexOf(l) !== i) ctx.addIssue({ code: 'custom', path: ['options', i, 'label'], message: 'Each option needs a different name.' });
  });
});
type FormValues = z.infer<typeof schema>;

const usesOptions = (t: FieldType) => t === 'select' || t === 'multi_select';
const usesMoney = (t: FieldType) => t === 'money' || t === 'money_range';

/** Add a column, or edit one (label, required, options, currency). Changing a type is a separate, checked step. */
export function FieldEditor({ base, field, isTitle, onClose, onSaved }: {
  base: string; field: RecordField | null; isTitle: boolean; onClose: () => void; onSaved: () => void;
}) {
  const editing = !!field;
  const { register, handleSubmit, control, setError, setValue, formState: { errors, isSubmitting } } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      label: field?.label ?? '',
      type: field?.type ?? 'text',
      required: field?.required ?? false,
      options: (field?.config.options ?? []).map((o) => ({
        id: o.id, label: o.label, color: (OPTION_COLORS as readonly string[]).includes(o.color ?? '') ? o.color as typeof OPTION_COLORS[number] : 'gray',
        group: o.group ?? 'open', archived: !!o.archived,
      })),
      currency: field?.config.currency ?? DEFAULT_CURRENCY,
      period: field?.config.period ?? '',
      dashboard: !!field?.config.dashboard,
    },
  });
  const { fields: options, append, update } = useFieldArray({ control, name: 'options' });
  const type = useWatch({ control, name: 'type' });
  const required = useWatch({ control, name: 'required' });
  const dashboard = useWatch({ control, name: 'dashboard' });
  const optionValues = useWatch({ control, name: 'options' });

  const submit = handleSubmit(async (v) => {
    const config = usesOptions(v.type)
      ? { options: v.options.map((o) => ({ ...(o.id ? { id: o.id } : {}), label: o.label, color: o.color, group: o.group, archived: o.archived })) }
      : usesMoney(v.type)
        ? { currency: v.currency.toUpperCase(), ...(v.period ? { period: v.period } : {}) }
        : v.type === 'date' && v.dashboard ? { dashboard: true } : {};
    try {
      if (editing) await api.patch(`${base}/fields/${field.id}`, { label: v.label, required: v.required, config });
      else await api.post(`${base}/fields`, { label: v.label, type: v.type, required: v.required, config });
      onSaved();
    } catch (e) {
      const errs = fieldErrors(e);
      if (errs.label) setError('label', { message: errs.label });
      else setError('root', { message: errorMessage(e, 'Could not save the column.') });
    }
  });

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing ? `Edit “${field.label}”` : 'Add a column'}</DialogTitle>
          <DialogDescription>
            {editing ? 'Renaming a column or an option keeps every value.' : 'Every row gets this column. Existing rows start empty.'}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4" noValidate>
          <div className="space-y-1.5">
            <label htmlFor="field-label" className="text-sm font-medium">Column name</label>
            <Input id="field-label" autoFocus maxLength={80} aria-invalid={!!errors.label}
                   aria-describedby={errors.label ? 'field-label-error' : undefined} {...register('label')} />
            {errors.label && <p id="field-label-error" className="text-sm text-destructive">{errors.label.message}</p>}
          </div>

          {!editing && (
            <div className="space-y-1.5">
              <label htmlFor="field-type" className="text-sm font-medium">Type</label>
              <select id="field-type" {...register('type')}
                      className="h-8 w-full rounded-lg border border-input bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">
                {FIELD_TYPES.map((t) => <option key={t.type} value={t.type}>{t.label}</option>)}
              </select>
            </div>
          )}

          {!isTitle && type !== 'checkbox' && (
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={required} onCheckedChange={(c) => setValue('required', Boolean(c))} />
              Required: a row can’t be saved without it
            </label>
          )}

          {type === 'date' && (
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={dashboard} onCheckedChange={(c) => setValue('dashboard', Boolean(c))} />
              Show on the dashboard when it is due or overdue
            </label>
          )}

          {usesMoney(type) && (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label htmlFor="field-currency" className="text-sm font-medium">Default currency</label>
                <Input id="field-currency" maxLength={3} className="uppercase" aria-invalid={!!errors.currency}
                       aria-describedby="field-currency-help" {...register('currency')} />
                <p id="field-currency-help" className="text-xs text-foreground-tertiary">
                  {errors.currency ? <span className="text-destructive">{errors.currency.message}</span> : 'Each value can use another currency.'}
                </p>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="field-period" className="text-sm font-medium">Per</label>
                <select id="field-period" {...register('period')}
                        className="h-8 w-full rounded-lg border border-input bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <option value="">—</option>
                  <option value="year">Year</option>
                  <option value="month">Month</option>
                  <option value="hour">Hour</option>
                </select>
              </div>
            </div>
          )}

          {usesOptions(type) && (
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Options</legend>
              <p className="text-xs text-foreground-tertiary">
                “Closed” options mark a finished row (for example Rejected or Offer accepted). An option in use can only be archived.
              </p>
              <ul className="space-y-1.5">
                {options.map((o, i) => {
                  const opt = optionValues[i] ?? o;
                  const err = errors.options?.[i]?.label?.message;
                  return (
                    <li key={o.id} className={cn('flex flex-wrap items-center gap-1.5', opt.archived && 'opacity-60')}>
                      <OptionChip option={{ label: opt.label || '…', color: opt.color }} className="w-20 justify-center" />
                      <Input aria-label={`Option ${i + 1} name`} className="h-8 min-w-0 flex-1" maxLength={80} aria-invalid={!!err}
                             {...register(`options.${i}.label`)} />
                      <select aria-label={`Option ${i + 1} colour`} {...register(`options.${i}.color`)}
                              className="h-8 rounded-md border border-input bg-background px-1 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">
                        {OPTION_COLORS.map((c) => <option key={c} value={c}>{c}</option>)}
                      </select>
                      <select aria-label={`Option ${i + 1} group`} {...register(`options.${i}.group`)}
                              className="h-8 rounded-md border border-input bg-background px-1 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">
                        <option value="open">Open</option>
                        <option value="closed">Closed</option>
                      </select>
                      <button type="button" aria-label={opt.archived ? `Restore option ${opt.label}` : `Archive option ${opt.label}`}
                              onClick={() => update(i, { ...opt, archived: !opt.archived })}
                              className="flex h-8 w-8 items-center justify-center rounded-md text-foreground-muted hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                        {opt.archived ? <ArchiveRestore className="h-4 w-4" aria-hidden /> : <Archive className="h-4 w-4" aria-hidden />}
                      </button>
                      {err && <p className="w-full text-xs text-destructive">{err}</p>}
                    </li>
                  );
                })}
              </ul>
              {errors.options?.message && <p className="text-sm text-destructive">{errors.options.message}</p>}
              {errors.options?.root?.message && <p className="text-sm text-destructive">{errors.options.root.message}</p>}
              <button type="button"
                      onClick={() => append({ label: '', color: OPTION_COLORS[options.length % OPTION_COLORS.length], group: 'open', archived: false })}
                      className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-sm font-medium text-primary hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <Plus className="h-4 w-4" aria-hidden />Add option
              </button>
            </fieldset>
          )}

          {errors.root && <p role="alert" className="text-sm text-destructive">{errors.root.message}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={isSubmitting}>{isSubmitting ? 'Saving…' : editing ? 'Save column' : 'Add column'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
