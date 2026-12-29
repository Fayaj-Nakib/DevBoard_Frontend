'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { FileUp, Loader2, RotateCcw, Undo2 } from 'lucide-react';
import { toast } from 'sonner';

import api from '@/lib/api';
import { cn, formatRelativeTime } from '@/lib/utils';
import { displayValue, errorMessage, errorStatus } from '@/lib/records';
import {
  ACTION_LABELS, MAX_FILE_BYTES, applyImport, importHistory, previewImport, undoImport,
  type DateOrder, type ImportAction, type ImportBatch, type ImportPreview, type Mapping, type PreviewRow,
} from '@/lib/imports';
import { useTrackerBySlug, useWorkspaceRole, notifyTrackersChanged } from '@/hooks/useTrackers';
import type { FieldValue, RecordType } from '@/types/records';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Skeleton } from '@/components/ui/skeleton';
import { TrackerIcon } from '@/components/trackers/TrackerIcon';

const ACTION_STYLES: Record<ImportAction, string> = {
  create: 'bg-success-subtle text-success',
  update: 'bg-primary-subtle text-primary',
  unchanged: 'bg-muted text-foreground-secondary',
  restore: 'bg-warning-subtle text-warning',
  duplicate: 'bg-muted text-foreground-secondary',
  invalid: 'bg-destructive-subtle text-destructive',
};
const ORDER: ImportAction[] = ['invalid', 'create', 'update', 'restore', 'duplicate', 'unchanged'];

function plural(n: number, word: string) {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

/** A value from a preview diff, in the words the table uses. */
function shown(type: RecordType, key: string, v: FieldValue | undefined): string {
  if (v === null || v === undefined || v === '') return '—';
  const field = type.fields.find((f) => f.key === key);
  if (!field) return typeof v === 'object' ? JSON.stringify(v) : String(v);
  return displayValue(field, field.type, v) || '—';
}

export function ImportWizard({ workspaceId, slug }: { workspaceId: string; slug: string }) {
  const { canUse, canManage, loading: roleLoading, role } = useWorkspaceRole(workspaceId);
  const { type, missing, reload } = useTrackerBySlug(workspaceId, slug, canUse);
  const base = type ? `/workspaces/${workspaceId}/record-types/${type.id}` : '';
  const trackerUrl = `/workspaces/${workspaceId}/trackers/${slug}`;

  const [file, setFile] = useState<File | null>(null);
  const [mapping, setMapping] = useState<Mapping | undefined>();
  const [dateOrder, setDateOrder] = useState<DateOrder | null>(null);
  const [blankClears, setBlankClears] = useState(false);
  const [skipInvalid, setSkipInvalid] = useState(false);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);
  const [result, setResult] = useState<ImportBatch | null>(null);
  const [history, setHistory] = useState<ImportBatch[] | null>(null);
  const [filter, setFilter] = useState<ImportAction | 'all'>('all');
  const [addingOptions, setAddingOptions] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const seq = useRef(0);

  const loadHistory = useCallback(() => {
    if (!base) return;
    importHistory(base).then(setHistory).catch(() => setHistory([]));
  }, [base]);
  useEffect(() => { loadHistory(); }, [loadHistory]);

  /** Preview again whenever the file, mapping or options change (latest request wins). */
  const runPreview = useCallback(async (f: File, m: Mapping | undefined, order: DateOrder | null, clears: boolean) => {
    if (!base) return;
    const n = ++seq.current;
    setPreviewing(true);
    setProblem(null);
    try {
      const p = await previewImport(base, f, { mapping: m, dateOrder: order, blankClears: clears });
      if (n !== seq.current) return;
      setPreview(p);
      if (!m) setMapping(p.mapping);
    } catch (e) {
      if (n !== seq.current) return;
      setPreview(null);
      setProblem(errorStatus(e) === 429
        ? 'You have previewed many files in the last hour. Wait a while and try again.'
        : errorMessage(e, 'Could not read the file.'));
    } finally {
      if (n === seq.current) setPreviewing(false);
    }
  }, [base]);

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const schedule = (m: Mapping | undefined, order: DateOrder | null, clears: boolean) => {
    if (!file) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void runPreview(file, m, order, clears), 350);
  };
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const choose = (f: File | null) => {
    setResult(null);
    setPreview(null);
    setMapping(undefined);
    setFilter('all');
    setProblem(null);
    if (!f) { setFile(null); return; }
    if (f.size > MAX_FILE_BYTES) { setFile(null); setProblem('The file is larger than 2 MB. Split it into smaller files.'); return; }
    if (!/\.(csv|tsv|txt|json)$/i.test(f.name)) { setFile(null); setProblem('Choose a .csv or .json file. From Excel or Google Sheets, save or download as "CSV UTF-8".'); return; }
    setFile(f);
    void runPreview(f, undefined, dateOrder, blankClears);
  };

  const setTarget = (column: string, target: string | null) => {
    if (!mapping) return;
    const next: Mapping = { ...mapping, [column]: target };
    // Each field takes one column: the column that had it lets go.
    if (target) for (const [c, t] of Object.entries(next)) if (c !== column && t === target) next[c] = null;
    setMapping(next);
    schedule(next, dateOrder, blankClears);
  };

  const addOptions = async (fieldKey: string, labels: string[]) => {
    const field = type?.fields.find((f) => f.key === fieldKey);
    if (!field || !file) return;
    setAddingOptions(fieldKey);
    try {
      await api.patch(`${base}/fields/${field.id}`, {
        config: { ...field.config, options: [...(field.config.options ?? []), ...labels.map((label) => ({ label }))] },
      });
      toast.success(`Added ${plural(labels.length, 'option')} to ${field.label}`);
      reload();
      await runPreview(file, mapping, dateOrder, blankClears);
    } catch (e) {
      toast.error(errorMessage(e, `Couldn't add the options to ${field.label}.`));
    } finally {
      setAddingOptions(null);
    }
  };

  const apply = async () => {
    if (!file || !preview) return;
    setApplying(true);
    try {
      const batch = await applyImport(base, file, { mapping, dateOrder, blankClears, skipInvalid });
      setResult(batch);
      setPreview(null);
      notifyTrackersChanged();
      loadHistory();
      toast.success(`Imported ${plural(batch.created_count, 'new row')}${batch.updated_count ? `, updated ${batch.updated_count}` : ''}`);
    } catch (e) {
      toast.error(errorStatus(e) === 429 ? 'You have imported many files in the last hour. Wait a while and try again.' : errorMessage(e, 'The import failed. Nothing was changed.'));
    } finally {
      setApplying(false);
    }
  };

  const undo = async (batch: ImportBatch) => {
    try {
      const r = await undoImport(base, batch.id);
      const kept = r.kept.length ? ` Kept ${plural(r.kept.length, 'row')} edited since: ${r.kept.slice(0, 3).map((k) => k.title).join(', ')}${r.kept.length > 3 ? '…' : ''}.` : '';
      toast.success(`Archived ${plural(r.archived, 'imported row')}.${kept}`, { duration: 8000 });
      if (result?.id === batch.id) setResult(r.batch);
      notifyTrackersChanged();
      loadHistory();
    } catch (e) {
      toast.error(errorMessage(e, 'Could not undo the import.'));
    }
  };

  const rows = useMemo(() => {
    const all = preview?.rows ?? [];
    return filter === 'all' ? [...all].sort((a, b) => ORDER.indexOf(a.action) - ORDER.indexOf(b.action) || a.row - b.row) : all.filter((r) => r.action === filter);
  }, [preview, filter]);

  /* ── Render ───────────────────────────────────────────────────────────── */

  if (!roleLoading && !canUse) {
    return <p className="p-6 text-sm text-foreground-tertiary">{role === 'guest' ? 'Guests don’t have access to trackers in this workspace.' : 'You don’t have access to this tracker.'}</p>;
  }
  if (missing) {
    return (
      <div className="p-6 text-sm">
        <p className="text-foreground-secondary">This tracker doesn’t exist or was deleted.</p>
        <Link href={`/workspaces/${workspaceId}/trackers`} className="font-medium text-primary hover:underline">All trackers</Link>
      </div>
    );
  }
  if (!type) {
    return <div className="space-y-3 p-6" aria-busy="true"><Skeleton className="h-7 w-56" /><Skeleton className="h-32 w-full max-w-2xl" /></div>;
  }

  const counts = preview?.counts;
  const writes = counts ? counts.create + counts.update + counts.restore : 0;
  const blocked = !!counts && counts.invalid > 0 && !skipInvalid;
  const targets = preview ? Object.entries(preview.targets) : [];

  return (
    <div className="flex h-full min-w-0 flex-col">
      <div className="flex flex-shrink-0 flex-wrap items-center gap-2 border-b border-border px-4 py-3 sm:px-6">
        <Link href={trackerUrl} className="flex min-w-0 items-center gap-1.5 text-sm text-foreground-tertiary hover:text-foreground">
          <TrackerIcon name={type.icon} className="h-4 w-4 flex-shrink-0" /><span className="truncate">{type.name}</span>
        </Link>
        <span aria-hidden className="text-foreground-muted">/</span>
        <h1 className="text-lg font-semibold">Import rows</h1>
      </div>

      <div className="min-h-0 flex-1 overflow-auto px-4 py-6 sm:px-6">
        <div className="mx-auto max-w-5xl space-y-8">
          {type.archived_at && <p role="alert" className="rounded-md border border-border bg-muted px-3 py-2 text-sm">This tracker is archived. Restore it to import rows.</p>}

          {/* 1. File */}
          <section aria-labelledby="imp-file" className="space-y-3">
            <h2 id="imp-file" className="text-base font-semibold">1. Choose a file</h2>
            <p className="text-sm text-foreground-secondary">
              CSV (comma, semicolon or tab) or JSON, up to 2 MB and 5,000 rows. From Excel or Google Sheets, save or download as “CSV UTF-8”.
              The file is read for this import only and is not stored.
            </p>
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { e.preventDefault(); choose(e.dataTransfer.files?.[0] ?? null); }}
              className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-border-strong bg-card p-4"
            >
              <FileUp className="h-5 w-5 text-foreground-tertiary" aria-hidden />
              <input ref={inputRef} id="imp-input" type="file" aria-label="Spreadsheet file" tabIndex={-1} accept=".csv,.tsv,.txt,.json,text/csv,application/json" className="sr-only"
                     onChange={(e) => { choose(e.target.files?.[0] ?? null); e.target.value = ''; }} disabled={!!type.archived_at} />
              <Button type="button" variant="outline" size="sm" onClick={() => inputRef.current?.click()} disabled={!!type.archived_at}>
                {file ? 'Choose another file' : 'Choose file'}
              </Button>
              <span className="min-w-0 truncate text-sm text-foreground-secondary" aria-live="polite">
                {file ? `${file.name} · ${(file.size / 1024).toFixed(0)} KB` : 'or drop it here'}
              </span>
              {previewing && <Loader2 className="h-4 w-4 animate-spin text-foreground-tertiary" aria-label="Reading the file" />}
            </div>
            {problem && <p role="alert" className="rounded-md border border-destructive/40 bg-destructive-subtle px-3 py-2 text-sm text-destructive">{problem}</p>}
          </section>

          {/* Result of an apply */}
          {result && (
            <section aria-labelledby="imp-done" className="space-y-3 rounded-lg border border-border bg-card p-4">
              <h2 id="imp-done" className="text-base font-semibold">Import finished</h2>
              <p className="text-sm">
                {plural(result.created_count, 'new row')}, {result.updated_count} updated{result.restored_count ? `, ${result.restored_count} restored` : ''}.
                {result.undone_at && ' Undone: the new rows were archived.'}
              </p>
              <div className="flex flex-wrap gap-2">
                <Link href={trackerUrl} className="inline-flex h-8 items-center rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/90">Open {type.name}</Link>
                {result.can_undo && <Button size="sm" variant="outline" onClick={() => void undo(result)}><Undo2 className="mr-1.5 h-4 w-4" aria-hidden />Undo import</Button>}
                <Button size="sm" variant="ghost" onClick={() => { setResult(null); setFile(null); }}>Import another file</Button>
              </div>
            </section>
          )}

          {preview && (
            <>
              {/* 2. Columns */}
              <section aria-labelledby="imp-map" className="space-y-3">
                <h2 id="imp-map" className="text-base font-semibold">2. Match columns to fields</h2>
                <p className="text-sm text-foreground-secondary">
                  {plural(preview.row_count, 'row')} in {preview.file_name}. Columns were matched by name; change any that are wrong.
                </p>
                <div className="overflow-x-auto rounded-lg border border-border">
                  <table className="w-full min-w-[520px] text-sm">
                    <thead className="bg-muted/50 text-left text-xs text-foreground-secondary">
                      <tr><th scope="col" className="px-3 py-2 font-medium">Column in file</th><th scope="col" className="px-3 py-2 font-medium">Examples</th><th scope="col" className="px-3 py-2 font-medium">Import into</th></tr>
                    </thead>
                    <tbody>
                      {preview.columns.map((c) => (
                        <tr key={c.name} className="border-t border-border">
                          <th scope="row" className="px-3 py-2 text-left font-medium">{c.name}</th>
                          <td className="max-w-[16rem] truncate px-3 py-2 text-foreground-secondary" title={c.samples.join(' · ')}>{c.samples.join(' · ') || '—'}</td>
                          <td className="px-3 py-2">
                            <select aria-label={`Import ${c.name} into`} value={mapping?.[c.name] ?? ''}
                                    onChange={(e) => setTarget(c.name, e.target.value || null)}
                                    className={cn('h-8 w-full min-w-[12rem] rounded-md border border-input bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring', !mapping?.[c.name] && 'text-foreground-tertiary')}>
                              <option value="">Don’t import</option>
                              {targets.map(([t, label]) => <option key={t} value={t}>{label}</option>)}
                            </select>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <fieldset className={cn('space-y-2 rounded-lg border p-3', preview.ambiguous_dates.length && !dateOrder ? 'border-warning bg-warning-subtle/40' : 'border-border')}>
                  <legend className="px-1 text-sm font-medium">Dates like 04/05/2027 mean</legend>
                  {preview.ambiguous_dates.length > 0 && !dateOrder && (
                    <p className="text-sm">Some dates could be day/month or month/day. Choose how your file writes them.</p>
                  )}
                  <div className="flex flex-wrap gap-4 text-sm">
                    {([['dmy', '4 May (day first)'], ['mdy', 'April 5 (month first)']] as const).map(([v, label]) => (
                      <label key={v} className="flex items-center gap-2">
                        <input type="radio" name="date-order" value={v} checked={dateOrder === v}
                               onChange={() => { setDateOrder(v); schedule(mapping, v, blankClears); }} />
                        {label}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <label className="flex items-start gap-2 text-sm">
                  <Checkbox checked={blankClears} onCheckedChange={(v) => { setBlankClears(!!v); schedule(mapping, dateOrder, !!v); }} className="mt-0.5" />
                  <span>Empty cells clear values in existing rows <span className="text-foreground-tertiary">(otherwise empty cells leave a row’s value as it is)</span></span>
                </label>
              </section>

              {/* 3. Check */}
              <section aria-labelledby="imp-check" className="space-y-3" aria-busy={previewing}>
                <h2 id="imp-check" className="text-base font-semibold">3. Check and import</h2>
                {preview.already_imported_at && (
                  <p className="rounded-md border border-border bg-muted px-3 py-2 text-sm">
                    This exact file was imported {formatRelativeTime(preview.already_imported_at)}. Rows that are already here show as unchanged.
                  </p>
                )}
                <div className="flex flex-wrap gap-2" role="group" aria-label="Show rows">
                  <button type="button" onClick={() => setFilter('all')} aria-pressed={filter === 'all'}
                          className={cn('rounded-full border px-3 py-1 text-sm', filter === 'all' ? 'border-primary bg-primary-subtle text-primary' : 'border-border')}>
                    All {preview.row_count}
                  </button>
                  {ORDER.filter((a) => counts![a] > 0).map((a) => (
                    <button key={a} type="button" onClick={() => setFilter(a)} aria-pressed={filter === a}
                            className={cn('rounded-full border px-3 py-1 text-sm', filter === a ? 'border-primary bg-primary-subtle text-primary' : 'border-border')}>
                      {ACTION_LABELS[a]} {counts![a]}
                    </button>
                  ))}
                </div>

                {preview.unknown_options.length > 0 && (
                  <div className="space-y-2 rounded-lg border border-warning bg-warning-subtle/40 p-3 text-sm" role="region" aria-label="Values that are not options">
                    <p className="font-medium">Some values are not options of their field yet. Those rows need fixing.</p>
                    {preview.unknown_options.map((u) => (
                      <div key={u.field} className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{u.label}:</span>
                        <span className="text-foreground-secondary">{u.values.map((v) => `${v.label} (${v.count})`).join(', ')}</span>
                        {canManage ? (
                          <Button size="sm" variant="outline" className="h-7" disabled={addingOptions !== null}
                                  onClick={() => void addOptions(u.field, u.values.map((v) => v.label))}>
                            {addingOptions === u.field && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" aria-hidden />}
                            Add as options
                          </Button>
                        ) : <span className="text-foreground-tertiary">Ask an owner or admin to add them, or skip those rows.</span>}
                      </div>
                    ))}
                  </div>
                )}

                {/* Focusable so keyboard users can scroll it sideways on a phone. */}
                <div className="overflow-x-auto rounded-lg border border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                     tabIndex={0} role="region" aria-label="Preview of the rows">
                  <table className="w-full min-w-[560px] text-sm">
                    <caption className="sr-only">Rows in the file and what the import will do</caption>
                    <thead className="bg-muted/50 text-left text-xs text-foreground-secondary">
                      <tr><th scope="col" className="w-16 px-3 py-2 font-medium">Line</th><th scope="col" className="w-36 px-3 py-2 font-medium">Result</th><th scope="col" className="px-3 py-2 font-medium">Row</th><th scope="col" className="px-3 py-2 font-medium">Details</th></tr>
                    </thead>
                    <tbody>
                      {rows.slice(0, 200).map((r) => <PreviewLine key={r.row} type={type} row={r} />)}
                    </tbody>
                  </table>
                  {(rows.length > 200 || preview.rows_truncated) && (
                    <p className="border-t border-border px-3 py-2 text-xs text-foreground-tertiary">Showing the first {Math.min(rows.length, 200)} lines. The counts above cover the whole file.</p>
                  )}
                </div>

                <div className="space-y-3 rounded-lg border border-border bg-card p-4">
                  {counts!.invalid > 0 && (
                    <label className="flex items-start gap-2 text-sm">
                      <Checkbox checked={skipInvalid} onCheckedChange={(v) => setSkipInvalid(!!v)} className="mt-0.5" />
                      <span>Skip the {plural(counts!.invalid, 'row')} that need{counts!.invalid === 1 ? 's' : ''} fixing and import the rest</span>
                    </label>
                  )}
                  <p className="text-sm text-foreground-secondary" aria-live="polite">
                    {writes === 0
                      ? 'Nothing to import: every row is already here or needs fixing.'
                      : `${plural(counts!.create, 'new row')}, ${counts!.update} updated${counts!.restore ? `, ${counts!.restore} restored` : ''}.`}
                    {(counts!.update > 0 || counts!.restore > 0) && ' Undo archives the new rows only; updates to existing rows stay.'}
                  </p>
                  <Button onClick={() => void apply()} disabled={applying || previewing || blocked || writes === 0 || !!type.archived_at}>
                    {applying && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden />}
                    Import {plural(writes, 'row')}
                  </Button>
                  {blocked && <p className="text-sm text-destructive">Fix the rows marked “Needs fixing” (or change the column matching), or choose to skip them.</p>}
                </div>
              </section>
            </>
          )}

          {/* History */}
          <section aria-labelledby="imp-history" className="space-y-3">
            <h2 id="imp-history" className="text-base font-semibold">Earlier imports</h2>
            {history === null ? <Skeleton className="h-16 w-full" /> : history.length === 0 ? (
              <p className="text-sm text-foreground-tertiary">No imports into this tracker yet.</p>
            ) : (
              <ul className="divide-y divide-border rounded-lg border border-border">
                {history.map((b) => (
                  <li key={b.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2 text-sm">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{b.file_name}</span>
                      <span className="block text-xs text-foreground-tertiary">
                        {formatRelativeTime(b.created_at)}{b.created_by ? ` · ${b.created_by.name}` : ''} · {b.created_count} new, {b.updated_count} updated{b.restored_count ? `, ${b.restored_count} restored` : ''}
                      </span>
                    </span>
                    {b.undone_at ? <span className="text-xs text-foreground-tertiary"><RotateCcw className="mr-1 inline h-3 w-3" aria-hidden />Undone</span>
                      : b.can_undo ? <Button size="sm" variant="outline" className="h-7" onClick={() => void undo(b)} aria-label={`Undo import of ${b.file_name}`}>Undo</Button>
                        : <span className="text-xs text-foreground-tertiary">{b.created_count === 0 ? 'Nothing to undo' : 'Undo expired'}</span>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

function PreviewLine({ type, row }: { type: RecordType; row: PreviewRow }) {
  const label = (key: string) => {
    if (key === '_row') return '';
    if (key === '_external_id' || key === 'external_id') return 'External ID';
    return type.fields.find((f) => f.key === key)?.label ?? key;
  };
  return (
    <tr className="border-t border-border align-top">
      <td className="px-3 py-2 tabular-nums text-foreground-secondary">{row.row}</td>
      <td className="px-3 py-2"><span className={cn('inline-block rounded px-1.5 py-0.5 text-xs font-medium', ACTION_STYLES[row.action])}>{ACTION_LABELS[row.action]}</span></td>
      <td className="max-w-[14rem] truncate px-3 py-2">{row.title || <span className="text-foreground-muted">—</span>}</td>
      <td className="px-3 py-2">
        {row.errors ? (
          <ul className="space-y-0.5">
            {Object.entries(row.errors).map(([k, m]) => <li key={k} className={row.action === 'invalid' ? 'text-destructive' : 'text-foreground-secondary'}>{label(k) && <span className="font-medium">{label(k)}: </span>}{m}</li>)}
          </ul>
        ) : row.changes && Object.keys(row.changes).length ? (
          <ul className="space-y-0.5 text-foreground-secondary">
            {Object.entries(row.changes).slice(0, 4).map(([k, c]) => (
              <li key={k}><span className="font-medium text-foreground">{label(k)}:</span> {k === '_external_id' ? String(c.from ?? '—') : shown(type, k, c.from)} → {k === '_external_id' ? String(c.to) : shown(type, k, c.to)}</li>
            ))}
            {Object.keys(row.changes).length > 4 && <li>and {Object.keys(row.changes).length - 4} more</li>}
          </ul>
        ) : <span className="text-foreground-muted">—</span>}
      </td>
    </tr>
  );
}
