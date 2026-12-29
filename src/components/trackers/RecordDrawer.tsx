'use client';

import { useEffect, useRef, useState } from 'react';
import { Archive, ArchiveRestore, Copy, Loader2, MoreHorizontal } from 'lucide-react';
import { toast } from 'sonner';

import api from '@/lib/api';
import { cn, formatRelativeTime } from '@/lib/utils';
import { displayValue, errorMessage, errorStatus, formatDateTime, liveFields } from '@/lib/records';
import type { FieldValue as Value, RecordChange, RecordField, RecordType, RecordWithHistory, TrackerRecord } from '@/types/records';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { DraftError, FieldInput, fromDraft, toDraft, type Draft } from '@/components/fields/FieldInput';
import { RecordLinks } from '@/components/trackers/RecordLinks';
import { offerSuggestions, workflowSuggestions } from '@/lib/workflow';

interface Props {
  workspaceId: string;
  type: RecordType;
  recordId: string;
  editable: boolean;
  /** Focus this field when the drawer opens (e.g. long text opened from a cell). */
  focusField?: string;
  memberNames: Record<string, string>;
  onClose: () => void;
  /** The record changed here: update the table row. */
  onChanged: (r: TrackerRecord) => void;
  onDuplicated: (r: TrackerRecord) => void;
}

export function RecordDrawer({ workspaceId, type, recordId, editable, focusField, memberNames, onClose, onChanged, onDuplicated }: Props) {
  const base = `/workspaces/${workspaceId}/record-types/${type.id}/records/${recordId}`;
  const [record, setRecord] = useState<RecordWithHistory | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [fieldErr, setFieldErr] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<Set<string>>(new Set());
  const [status, setStatus] = useState('');
  const [linksTick, setLinksTick] = useState(0);
  const versionRef = useRef(0);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const fields = liveFields(type);

  const load = () => api.get<RecordWithHistory>(base).then((r) => {
    setRecord(r.data);
    versionRef.current = r.data.version;
    setDrafts(Object.fromEntries(fields.map((f) => [f.key, toDraft(f.type, f, r.data.values[f.key])])));
    return r.data;
  });

  useEffect(() => {
    setRecord(null);
    setError(null);
    load().catch((e) => setError(errorStatus(e) === 404 ? 'This row no longer exists.' : errorMessage(e)));
    const pending = timers.current;
    return () => pending.forEach((t) => clearTimeout(t));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recordId]);

  const saveField = async (f: RecordField, draft: Draft) => {
    if (!record || !editable) return;
    let value: Value;
    try {
      value = fromDraft(f.type, draft);
    } catch (e) {
      if (e instanceof DraftError) { setFieldErr((p) => ({ ...p, [f.key]: e.message })); return; }
      throw e;
    }
    const before = record.values[f.key] ?? null;
    if (JSON.stringify(value) === JSON.stringify(before)) { setFieldErr((p) => ({ ...p, [f.key]: '' })); return; }
    setSaving((s) => new Set(s).add(f.key));
    setStatus(`Saving ${f.label}…`);
    try {
      const { data } = await api.patch<TrackerRecord>(base, { values: { [f.key]: value }, expected_version: versionRef.current });
      versionRef.current = data.version;
      // Show the saved row now; the reload below adds its history.
      setRecord((r) => (r ? { ...r, ...data } : r));
      setFieldErr((p) => ({ ...p, [f.key]: '' }));
      setStatus(`Saved ${f.label}.`);
      onChanged(data);
      offerSuggestions(workflowSuggestions(workspaceId, type, record.values, data), (r) => {
        setLinksTick((t) => t + 1);
        if (r) { onChanged(r); void load(); }
      });
      const fresh = await load();
      onChanged(fresh);
    } catch (e) {
      if (errorStatus(e) === 409) {
        toast.error('Someone else changed this row. It has been reloaded; check the value and try again.');
        setStatus(`Couldn't save ${f.label}: the row changed.`);
        const fresh = await load();
        onChanged(fresh);
      } else {
        const msg = errorMessage(e, `Couldn't save ${f.label}.`);
        setFieldErr((p) => ({ ...p, [f.key]: msg }));
        setStatus(`Couldn't save ${f.label}.`);
      }
    } finally {
      setSaving((s) => { const n = new Set(s); n.delete(f.key); return n; });
    }
  };

  /** Long text autosaves after a pause in typing; other types save when committed or on blur. */
  const change = (f: RecordField, d: Draft) => {
    setDrafts((p) => ({ ...p, [f.key]: d }));
    if (f.type === 'long_text') {
      clearTimeout(timers.current.get(f.key));
      timers.current.set(f.key, setTimeout(() => void saveField(f, d), 800));
    }
  };

  const setArchived = async (archive: boolean) => {
    if (!record) return;
    try {
      const { data } = await api.post<TrackerRecord>(`${base}/${archive ? 'archive' : 'restore'}`);
      onChanged(data);
      await load();
      toast.success(archive ? 'Row archived' : 'Row restored', archive ? {
        action: { label: 'Undo', onClick: () => void setArchived(false) }, duration: 5000,
      } : undefined);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const duplicate = async () => {
    try {
      const { data } = await api.post<TrackerRecord>(`${base}/duplicate`);
      toast.success(`Duplicated ${data.title}`);
      onDuplicated(data);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const titleField = fields.find((f) => f.key === type.title_field_key);
  const others = fields.filter((f) => f.key !== type.title_field_key);

  return (
    <Sheet open onOpenChange={(open) => { if (!open) onClose(); }}>
      <SheetContent side="right"
                    className="flex w-full flex-col gap-0 overflow-hidden p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-[560px]">
        <SheetTitle className="sr-only">{record ? record.title : 'Loading row'}</SheetTitle>
        <SheetDescription className="sr-only">Every field of this row. Changes save automatically.</SheetDescription>
        <div className="sr-only" aria-live="polite">{status}</div>

        {error ? (
          <div className="p-6">
            <p role="alert" className="text-sm text-destructive">{error}</p>
            <Button variant="outline" size="sm" className="mt-4" onClick={onClose}>Close</Button>
          </div>
        ) : !record ? (
          <div className="space-y-4 p-6">
            <Skeleton className="h-7 w-2/3" />
            {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-9 w-full" />)}
          </div>
        ) : (
          <>
            <div className="flex items-start gap-2 border-b border-border px-6 pb-4 pt-5 pr-14">
              <div className="min-w-0 flex-1">
                {titleField && editable && !record.archived_at ? (
                  <div onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) void saveField(titleField, drafts[titleField.key]); }}>
                    <FieldInput type="text" field={titleField} label={titleField.label}
                                value={drafts[titleField.key] ?? ''} invalid={!!fieldErr[titleField.key]}
                                onChange={(d) => change(titleField, d)} onCommit={(d) => void saveField(titleField, d)} />
                  </div>
                ) : (
                  <h2 className="truncate text-lg font-semibold">{record.title}</h2>
                )}
                {fieldErr[titleField?.key ?? ''] && <p className="mt-1 text-xs text-destructive">{fieldErr[titleField!.key]}</p>}
                <p className="mt-1.5 text-xs text-foreground-tertiary">
                  {record.archived_at ? 'Archived · ' : ''}Updated {formatRelativeTime(record.updated_at)}
                  {record.updated_by && memberNames[record.updated_by] ? ` by ${memberNames[record.updated_by]}` : ''}
                </p>
              </div>
              {editable && (
                <DropdownMenu>
                  <DropdownMenuTrigger aria-label="Row actions"
                                       className="flex h-8 w-8 items-center justify-center rounded-md border border-border text-foreground-muted outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                    <MoreHorizontal className="h-4 w-4" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-44">
                    <DropdownMenuItem onClick={() => void duplicate()} disabled={!!type.archived_at}><Copy className="h-4 w-4" />Duplicate</DropdownMenuItem>
                    {record.archived_at
                      ? <DropdownMenuItem onClick={() => void setArchived(false)}><ArchiveRestore className="h-4 w-4" />Restore</DropdownMenuItem>
                      : <DropdownMenuItem onClick={() => void setArchived(true)}><Archive className="h-4 w-4" />Archive</DropdownMenuItem>}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>

            <div className="flex-1 overflow-y-auto">
              {record.archived_at && (
                <p className="mx-6 mt-4 rounded-md bg-muted px-3 py-2 text-xs text-foreground-secondary">
                  This row is archived. Restore it to edit.
                </p>
              )}
              <dl className="grid grid-cols-1 gap-x-4 gap-y-4 px-6 py-5 sm:grid-cols-[9rem_1fr]">
                {others.map((f) => {
                  const id = `field-${f.key}`;
                  const errId = `${id}-error`;
                  const readOnly = !editable || !!record.archived_at;
                  return (
                    <div key={f.key} className="contents">
                      <dt className="pt-1.5 text-xs font-medium text-foreground-secondary sm:text-right">
                        <label htmlFor={id}>{f.label}{f.required && <span aria-hidden className="text-destructive"> *</span>}</label>
                      </dt>
                      <dd className="min-w-0">
                        {readOnly ? (
                          <p id={id} className="pt-1.5 text-sm">{displayValue(f, f.type, record.values[f.key]) || <span className="text-foreground-muted">—</span>}</p>
                        ) : (
                          <div className={cn('flex items-start gap-2', saving.has(f.key) && 'opacity-80')}
                               onBlur={(e) => {
                                 // Save when focus leaves this field's editor (not on every keystroke).
                                 if (f.type === 'long_text' || f.type === 'checkbox' || f.type === 'select' || f.type === 'multi_select') return;
                                 if (!e.currentTarget.contains(e.relatedTarget as Node)) void saveField(f, drafts[f.key]);
                               }}>
                            <div className="min-w-0 flex-1">
                              <FieldInput
                                id={id}
                                type={f.type}
                                field={f}
                                label={f.label}
                                value={drafts[f.key] ?? toDraft(f.type, f, undefined)}
                                invalid={!!fieldErr[f.key]}
                                describedBy={fieldErr[f.key] ? errId : undefined}
                                autoFocus={focusField === f.key}
                                onChange={(d) => {
                                  change(f, d);
                                  // Multi select saves as you toggle.
                                  if (f.type === 'multi_select') void saveField(f, d);
                                }}
                                onCommit={(d) => void saveField(f, d)}
                              />
                            </div>
                            {saving.has(f.key) && <Loader2 className="mt-2 h-4 w-4 flex-shrink-0 animate-spin text-foreground-muted" aria-hidden />}
                          </div>
                        )}
                        {fieldErr[f.key] && <p id={errId} className="mt-1 text-xs text-destructive">{fieldErr[f.key]}</p>}
                      </dd>
                    </div>
                  );
                })}
              </dl>

              <RecordLinks workspaceId={workspaceId} type={type} record={record} editable={editable} refreshKey={linksTick} />

              <section aria-labelledby="history-heading" className="border-t border-border px-6 py-5">
                <h3 id="history-heading" className="mb-3 text-xs font-semibold uppercase tracking-wider text-foreground-tertiary">Recent activity</h3>
                <ol className="space-y-3">
                  {record.changes.map((c) => <HistoryItem key={c.id} change={c} type={type} />)}
                </ol>
              </section>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

const ACTION_TEXT: Record<RecordChange['action'], string> = {
  created: 'created this row', updated: 'changed', archived: 'archived this row', restored: 'restored this row', converted: 'converted',
};

function HistoryItem({ change, type }: { change: RecordChange; type: RecordType }) {
  const who = change.user?.name ?? 'Someone';
  const entries = Object.entries(change.changes ?? {});
  const fieldOf = (key: string) => type.fields.find((f) => f.key === key);
  return (
    <li className="text-sm">
      <p>
        <span className="font-medium">{who}</span>{' '}
        <span className="text-foreground-secondary">{ACTION_TEXT[change.action]}</span>
        {change.action === 'updated' && entries.length > 0 && (
          <span className="text-foreground-secondary"> {entries.map(([k]) => fieldOf(k)?.label ?? k).join(', ')}</span>
        )}
        <time dateTime={change.created_at} className="ml-2 text-xs text-foreground-tertiary">{formatDateTime(change.created_at)}</time>
      </p>
      {change.action === 'updated' && entries.length > 0 && (
        <ul className="mt-1 space-y-0.5 text-xs text-foreground-tertiary">
          {entries.slice(0, 6).map(([k, v]) => {
            const f = fieldOf(k);
            const show = (x: Value) => (f ? displayValue(f, f.type, x) : String(x ?? '')) || 'empty';
            return <li key={k}><span className="text-foreground-secondary">{f?.label ?? k}:</span> {show(v.from)} → {show(v.to)}</li>;
          })}
        </ul>
      )}
    </li>
  );
}
