'use client';

import { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { Download, FileUp, Loader2, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';

import api from '@/lib/api';
import { cn } from '@/lib/utils';
import type { ImportJob, ImportReport } from '@/types';
import { Button } from '@/components/ui/button';

type Phase = 'idle' | 'previewing' | 'previewed' | 'importing' | 'done';

const ROWS = [
  ['statuses', 'Statuses'],
  ['milestones', 'Milestones'],
  ['sprints', 'Sprints'],
  ['tasks', 'Tasks'],
] as const;

function show(v: unknown): string {
  if (v === null || v === undefined || v === '') return '—';
  const s = String(v);
  return s.length > 80 ? `${s.slice(0, 77)}…` : s;
}

function errorMessages(err: unknown): string[] {
  if (axios.isAxiosError(err)) {
    const d = err.response?.data as { message?: string; errors?: unknown } | undefined;
    const list = Array.isArray(d?.errors)
      ? (d.errors as string[])
      : d?.errors && typeof d.errors === 'object'
        ? Object.values(d.errors as Record<string, string[]>).flat()
        : [];
    return [d?.message ?? err.message, ...list];
  }
  return [String(err)];
}

/**
 * Project settings → Import / Export.
 * JSON imports always run a preview (dry run) first; applying is idempotent on
 * the server, so re-importing the same plan only adds what is missing.
 */
export default function ImportExportSection({ workspaceId, projectId }: { workspaceId: string; projectId: string }) {
  const base = `/workspaces/${workspaceId}/projects/${projectId}`;
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [report, setReport] = useState<ImportReport | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [job, setJob] = useState<ImportJob | null>(null);
  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => { if (pollRef.current) clearTimeout(pollRef.current); }, []);

  const format = file?.name.toLowerCase().endsWith('.csv') ? 'csv' : 'json';

  const reset = (f: File | null) => {
    setFile(f);
    setPhase('idle');
    setReport(null);
    setErrors([]);
    setJob(null);
  };

  const send = (dryRun: boolean) => {
    const fd = new FormData();
    fd.append('file', file as File);
    fd.append('format', format);
    fd.append('dry_run', dryRun ? '1' : '0');
    return api.post(`${base}/import`, fd, { headers: { 'Content-Type': 'multipart/form-data' } });
  };

  const preview = async () => {
    if (!file) return;
    setPhase('previewing');
    setErrors([]);
    try {
      const r = await send(true);
      setReport(r.data as ImportReport);
      setPhase('previewed');
    } catch (err) {
      setErrors(errorMessages(err));
      setPhase('idle');
    }
  };

  const poll = (id: string, attempt = 0) => {
    api.get<ImportJob>(`/import-jobs/${id}`)
      .then((r) => {
        setJob(r.data);
        if (r.data.status === 'completed' || r.data.status === 'failed') {
          setPhase('done');
          if (r.data.status === 'completed') toast.success(`Import finished: ${r.data.tasks_created ?? 0} tasks created`);
          else toast.error('Import failed — nothing was saved');
          return;
        }
        if (attempt < 150) pollRef.current = setTimeout(() => poll(id, attempt + 1), 2000);
        else setErrors(['Still processing. Check back later — a queue worker may not be running.']);
      })
      .catch((err) => { setErrors(errorMessages(err)); setPhase('done'); });
  };

  const apply = async () => {
    if (!file) return;
    setPhase('importing');
    setErrors([]);
    try {
      const r = await send(false);
      poll((r.data as { job_id: string }).job_id);
    } catch (err) {
      setErrors(errorMessages(err));
      setPhase(format === 'json' ? 'previewed' : 'idle');
    }
  };

  const download = async (fmt: 'json' | 'csv') => {
    try {
      const r = await api.get(`${base}/export?format=${fmt}`, { responseType: 'blob' });
      const url = URL.createObjectURL(r.data as Blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `project-${projectId}-export.${fmt}`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error('Export failed');
    }
  };

  const toCreate = report
    ? ROWS.reduce((n, [k]) => n + report.summary[k].create, 0) + Object.values(report.linked).reduce((a, b) => a + b, 0)
    : 0;
  const finalReport = job?.report && 'summary' in job.report ? job.report : null;

  return (
    <div>
      <div className="mb-8">
        <h1 className="text-xl font-semibold">Import / Export</h1>
        <p className="text-sm text-foreground-tertiary mt-1">
          Import a JSON plan (statuses, milestones, sprints, tasks) or a CSV of tasks. JSON imports are previewed first and
          are safe to repeat: existing records — including their progress and your edits — are never overwritten.
        </p>
      </div>

      {/* ── Import ─────────────────────────────────────────────── */}
      <section className="rounded-lg border border-border bg-card p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <input
            ref={inputRef}
            type="file"
            accept=".json,.csv,application/json,text/csv"
            className="hidden"
            aria-label="Import file"
            onChange={(e) => reset(e.target.files?.[0] ?? null)}
          />
          <Button type="button" variant="outline" size="sm" onClick={() => inputRef.current?.click()}>
            <FileUp className="w-4 h-4 mr-1.5" />
            {file ? 'Change file' : 'Choose file'}
          </Button>
          <span className="text-sm text-foreground-secondary truncate min-w-0">
            {file ? `${file.name} (${format.toUpperCase()})` : 'No file selected'}
          </span>
        </div>

        {file && format === 'json' && (
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="secondary" disabled={phase === 'previewing' || phase === 'importing'} onClick={() => void preview()}>
              {phase === 'previewing' && <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />}
              Preview import
            </Button>
            {report && phase !== 'done' && (
              <Button
                type="button"
                size="sm"
                disabled={phase === 'importing' || report.blocking || toCreate === 0}
                onClick={() => void apply()}
              >
                {phase === 'importing' && <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />}
                {toCreate === 0 ? 'Nothing to import' : 'Apply import'}
              </Button>
            )}
          </div>
        )}

        {file && format === 'csv' && phase !== 'done' && (
          <div className="space-y-2">
            <p className="text-xs text-warning">
              CSV imports have no preview and always create new tasks — importing the same CSV twice duplicates them.
            </p>
            <Button type="button" size="sm" disabled={phase === 'importing'} onClick={() => void apply()}>
              {phase === 'importing' && <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />}
              Import CSV
            </Button>
          </div>
        )}

        {errors.length > 0 && (
          <div role="alert" className="rounded-md border border-destructive/40 bg-destructive-subtle p-3 text-sm text-destructive space-y-1">
            {errors.slice(0, 20).map((e, i) => <p key={i} className={i === 0 ? 'font-medium' : 'text-xs'}>{e}</p>)}
          </div>
        )}

        {report && phase !== 'done' && <ReportView report={report} />}

        {phase === 'done' && job && (
          <div
            role="status"
            className={cn(
              'rounded-md border p-3 text-sm space-y-2',
              job.status === 'completed' ? 'border-success/40 text-foreground' : 'border-destructive/40 text-destructive',
            )}
          >
            <p className="flex items-center gap-2 font-medium">
              {job.status === 'completed' ? <CheckCircle2 className="w-4 h-4 text-success" /> : <AlertTriangle className="w-4 h-4" />}
              {job.status === 'completed' ? 'Import completed' : `Import failed: ${job.error_message ?? 'unknown error'}`}
            </p>
            {finalReport?.applied && (
              <p className="text-xs text-foreground-secondary">
                Created {finalReport.applied.tasks_created} tasks, {finalReport.applied.sprints_created} sprints,{' '}
                {finalReport.applied.milestones_created} milestones, {finalReport.applied.statuses_created} statuses;
                linked {finalReport.applied.records_linked} existing records. Run Preview again to confirm nothing is left to import.
              </p>
            )}
            {job.status === 'completed' && !finalReport && (
              <p className="text-xs text-foreground-secondary">{job.tasks_created ?? 0} tasks created.</p>
            )}
            <Button type="button" size="sm" variant="outline" onClick={() => { setPhase('idle'); setJob(null); void preview(); }}>
              Preview again
            </Button>
          </div>
        )}
      </section>

      {/* ── Export ─────────────────────────────────────────────── */}
      <section className="mt-6 rounded-lg border border-border bg-card p-4 sm:p-5">
        <h2 className="text-sm font-medium">Export</h2>
        <p className="text-xs text-foreground-tertiary mt-1 mb-3">Download this project as a backup before large changes.</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => void download('json')}>
            <Download className="w-4 h-4 mr-1.5" /> JSON
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => void download('csv')}>
            <Download className="w-4 h-4 mr-1.5" /> CSV
          </Button>
        </div>
      </section>
    </div>
  );
}

function ReportView({ report }: { report: ImportReport }) {
  const linked = report.linked as Record<string, number>;
  return (
    <div className="space-y-4">
      {report.blocking && (
        <div role="alert" className="rounded-md border border-destructive/40 bg-destructive-subtle p-3 text-sm text-destructive">
          Some statuses, milestones or sprints match more than one existing record, so this plan cannot be applied safely.
          Rename or remove the duplicates listed below, then preview again.
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-foreground-tertiary border-b border-border">
              <th className="py-1.5 pr-3 font-medium">Type</th>
              <th className="py-1.5 px-2 font-medium text-right">In file</th>
              <th className="py-1.5 px-2 font-medium text-right">New</th>
              <th className="py-1.5 px-2 font-medium text-right">Already there</th>
              <th className="py-1.5 px-2 font-medium text-right">Differs (kept)</th>
              <th className="py-1.5 pl-2 font-medium text-right">Ambiguous</th>
            </tr>
          </thead>
          <tbody>
            {ROWS.map(([k, label]) => {
              const c = report.summary[k];
              return (
                <tr key={k} className="border-b border-border/60">
                  <td className="py-1.5 pr-3">
                    {label}
                    {(linked[k] ?? 0) > 0 && <span className="ml-1 text-xs text-foreground-muted">({linked[k]} to link)</span>}
                  </td>
                  <td className="py-1.5 px-2 text-right tabular-nums">{report.source[k]}</td>
                  <td className="py-1.5 px-2 text-right tabular-nums font-medium">{c.create}</td>
                  <td className="py-1.5 px-2 text-right tabular-nums">{c.match}</td>
                  <td className={cn('py-1.5 px-2 text-right tabular-nums', c.conflict > 0 && 'text-warning')}>{c.conflict}</td>
                  <td className={cn('py-1.5 pl-2 text-right tabular-nums', c.ambiguous > 0 && 'text-destructive')}>{c.ambiguous}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {report.summary.labels && (report.summary.labels.create + report.summary.labels.match) > 0 && (
          <p className="mt-2 text-xs text-foreground-secondary">
            Labels: {report.summary.labels.create} new, {report.summary.labels.match} existing (attached to new tasks only).
          </p>
        )}
      </div>

      {report.ambiguous.length > 0 && (
        <details open className="text-sm">
          <summary className="cursor-pointer font-medium text-destructive">Ambiguous — not imported ({report.ambiguous.length})</summary>
          <ul className="mt-2 space-y-1 text-xs text-foreground-secondary">
            {report.ambiguous.slice(0, 100).map((a, i) => (
              <li key={i}><span className="capitalize">{a.type}</span> “{a.source}” matches {a.candidate_ids.length} existing records</li>
            ))}
          </ul>
        </details>
      )}

      {report.conflicts.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer font-medium text-warning">
            Existing records that differ from the file — kept as they are ({report.conflicts.length})
          </summary>
          <ul className="mt-2 space-y-2 text-xs">
            {report.conflicts.slice(0, 100).map((c) => (
              <li key={`${c.type}-${c.existing_id}`} className="rounded border border-border p-2">
                <p className="font-medium"><span className="capitalize text-foreground-tertiary">{c.type}</span> {c.name}</p>
                {Object.entries(c.fields).map(([f, v]) => (
                  <p key={f} className="text-foreground-secondary break-words">
                    {f}: <span className="text-foreground">{show(v.existing)}</span> (file: {show(v.source)})
                  </p>
                ))}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
