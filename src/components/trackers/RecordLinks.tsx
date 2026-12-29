'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, Circle, FileText, Link2, ListPlus, Lock, Plus, Rows3, Unlink } from 'lucide-react';
import { toast } from 'sonner';

import api from '@/lib/api';
import { cn } from '@/lib/utils';
import { errorMessage, formatDate } from '@/lib/records';
import { createLinkedTask, linksUrl, missingDocuments, recordHref, taskDefaults, taskHref } from '@/lib/links';
import type { SearchResults } from '@/types';
import type { RecordLinkList, RecordSummary, RecordType, TrackerRecord } from '@/types/records';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

interface Props {
  workspaceId: string;
  type: RecordType;
  record: TrackerRecord;
  editable: boolean;
  /** Bumped by the drawer when something outside this section added a link. */
  refreshKey?: number;
}

const smallBtn = 'inline-flex h-8 items-center gap-1.5 rounded-md border border-border px-2.5 text-sm font-medium text-foreground-secondary outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';

/** "Linked tasks and rows" in the row drawer: create, link and unlink. */
export function RecordLinks({ workspaceId, type, record, editable, refreshKey = 0 }: Props) {
  const url = linksUrl(workspaceId, type.id, record.id);
  const [links, setLinks] = useState<RecordLinkList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  const reload = () => setTick((t) => t + 1);

  useEffect(() => {
    let cancelled = false;
    api.get<RecordLinkList>(url)
      .then((r) => { if (!cancelled) { setLinks(r.data); setError(null); } })
      .catch((e) => { if (!cancelled) setError(errorMessage(e, 'Could not load links.')); });
    return () => { cancelled = true; };
  }, [url, tick, refreshKey]);

  const unlink = async (linkId: string, what: string) => {
    try {
      await api.delete(`${url}/${linkId}`);
      toast.success(`Unlinked ${what}`);
      reload();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const link = async (body: Record<string, string>, what: string) => {
    try {
      await api.post(url, body);
      toast.success(`Linked ${what}`);
      reload();
    } catch (e) {
      toast.error(errorMessage(e, 'Could not link it.'));
    }
  };

  const missing = missingDocuments(type, record);
  const linkedTitles = new Set((links?.tasks ?? []).flatMap((l) => (l.private ? [] : [l.task.title])));
  const docTasks = missing.map((d) => ({ ...d, title: `${d.label}: ${record.title}` })).filter((d) => !linkedTitles.has(d.title));

  const createDocumentTasks = async () => {
    setBusy(true);
    const due = (record.values.internal_deadline as string | undefined) ?? (record.values.deadline as string | undefined) ?? null;
    let made = 0;
    let projectName = '';
    try {
      for (const d of docTasks) {
        const { project } = await createLinkedTask(workspaceId, type, record.id, { title: d.title, due_date: due, relation: 'document' });
        projectName = project.name;
        made++;
      }
      toast.success(`Added ${made} document task${made === 1 ? '' : 's'} to ${projectName}`);
    } catch (e) {
      toast.error(errorMessage(e, made ? `Added ${made}; the rest failed.` : 'Could not create the tasks.'));
    } finally {
      setBusy(false);
      reload();
    }
  };

  const canEdit = editable && !record.archived_at;
  const tasks = links?.tasks ?? [];
  const rows = links?.records ?? [];

  return (
    <section aria-labelledby="links-heading" className="border-t border-border px-6 py-5">
      <h3 id="links-heading" className="mb-3 text-xs font-semibold uppercase tracking-wider text-foreground-tertiary">Tasks and linked rows</h3>

      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : !links ? (
        <div className="space-y-2"><Skeleton className="h-8 w-full" /><Skeleton className="h-8 w-2/3" /></div>
      ) : (
        <>
          {tasks.length === 0 && rows.length === 0 && (
            <p className="mb-3 text-sm text-foreground-tertiary">No tasks or rows linked yet.</p>
          )}
          {tasks.length > 0 && (
            <ul className="mb-3 space-y-1" aria-label="Linked tasks">
              {tasks.map((l) => l.private ? (
                <li key={l.link_id} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm text-foreground-tertiary">
                  <Lock className="h-4 w-4 flex-shrink-0" aria-hidden />Private task
                </li>
              ) : (
                <li key={l.link_id} className="group flex items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-accent/50">
                  {l.task.done
                    ? <CheckCircle2 className="h-4 w-4 flex-shrink-0 text-success" aria-label="Done" />
                    : <Circle className="h-4 w-4 flex-shrink-0 text-foreground-muted" aria-label="Not done" />}
                  <Link href={taskHref(workspaceId, l.task.project_id, l.task.id)}
                        className={cn('min-w-0 flex-1 truncate rounded hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', l.task.done && 'text-foreground-tertiary line-through')}>
                    {l.task.title}
                  </Link>
                  <span className="hidden flex-shrink-0 text-xs text-foreground-tertiary sm:inline">
                    {l.task.project_name}{l.task.due_date ? ` · ${formatDate(l.task.due_date)}` : ''}
                  </span>
                  {canEdit && (
                    <button type="button" aria-label={`Unlink task ${l.task.title}`} onClick={() => void unlink(l.link_id, 'task')}
                            className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded text-foreground-muted hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      <Unlink className="h-3.5 w-3.5" aria-hidden />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {rows.length > 0 && (
            <ul className="mb-3 space-y-1" aria-label="Linked rows">
              {rows.map((l) => (
                <li key={l.link_id} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-accent/50">
                  <Rows3 className="h-4 w-4 flex-shrink-0 text-foreground-muted" aria-hidden />
                  {l.record.record_type
                    ? <Link href={recordHref(workspaceId, l.record.record_type.slug, l.record.id)}
                            className="min-w-0 flex-1 truncate rounded hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{l.record.title}</Link>
                    : <span className="min-w-0 flex-1 truncate">{l.record.title}</span>}
                  <span className="hidden flex-shrink-0 text-xs text-foreground-tertiary sm:inline">{l.record.record_type?.name}{l.record.archived ? ' · archived' : ''}</span>
                  {canEdit && (
                    <button type="button" aria-label={`Unlink row ${l.record.title}`} onClick={() => void unlink(l.link_id, 'row')}
                            className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded text-foreground-muted hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      <Unlink className="h-3.5 w-3.5" aria-hidden />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}

          {canEdit && (
            <div className="flex flex-wrap gap-2">
              <button type="button" className={smallBtn} onClick={() => setCreateOpen(true)}>
                <Plus className="h-4 w-4" aria-hidden />{type.template_key === 'job_applications' ? 'Create follow-up task' : 'Create task'}
              </button>
              <SearchPicker<{ id: string; title: string; sub?: string }>
                label="Link task" icon={<Link2 className="h-4 w-4" aria-hidden />}
                placeholder="Search tasks…"
                search={async (q) => {
                  const { data } = await api.get<SearchResults>('/search', { params: { q, workspace_id: workspaceId } });
                  const linked = new Set(tasks.flatMap((l) => (l.private ? [] : [l.task.id])));
                  return data.tasks.filter((t) => !linked.has(t.id)).map((t) => ({ id: t.id, title: t.title, sub: t.project_name }));
                }}
                minLength={2}
                onPick={(t) => void link({ task_id: t.id }, `task ${t.title}`)}
              />
              <SearchPicker<RecordSummary & { sub?: string }>
                label="Link row" icon={<Rows3 className="h-4 w-4" aria-hidden />}
                placeholder="Search rows in any tracker…"
                search={async (q) => {
                  const { data } = await api.get<RecordSummary[]>(`/workspaces/${workspaceId}/record-search`, { params: { q, exclude: record.id } });
                  return data.map((r) => ({ ...r, sub: r.record_type?.name }));
                }}
                minLength={1}
                onPick={(r) => void link({ target_record_id: r.id }, `row ${r.title}`)}
              />
              {docTasks.length > 0 && (
                <button type="button" className={smallBtn} disabled={busy} onClick={() => void createDocumentTasks()}>
                  <FileText className="h-4 w-4" aria-hidden />
                  {busy ? 'Creating…' : `Create ${docTasks.length} document task${docTasks.length === 1 ? '' : 's'}`}
                </button>
              )}
            </div>
          )}
        </>
      )}

      {createOpen && (
        <CreateLinkedTaskDialog workspaceId={workspaceId} type={type} record={record}
                                onClose={() => setCreateOpen(false)} onCreated={() => { setCreateOpen(false); reload(); }} />
      )}
    </section>
  );
}

/* ── Create a task for this row ─────────────────────────────────────────── */

function CreateLinkedTaskDialog({ workspaceId, type, record, onClose, onCreated }: {
  workspaceId: string; type: RecordType; record: TrackerRecord; onClose: () => void; onCreated: () => void;
}) {
  const defaults = taskDefaults(type, record);
  const [title, setTitle] = useState(defaults.title);
  const [due, setDue] = useState(defaults.due_date ?? '');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) { setError('Give the task a title.'); return; }
    setSaving(true);
    setError('');
    try {
      const { project } = await createLinkedTask(workspaceId, type, record.id, { title: title.trim(), due_date: due || null, relation: defaults.relation });
      toast.success(`Task added to ${project.name}`);
      onCreated();
    } catch (err) {
      setError(errorMessage(err, 'Could not create the task.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Create task</DialogTitle>
          <DialogDescription>The task is linked to {record.title} and appears on your task board.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4" noValidate>
          <div className="space-y-1.5">
            <label htmlFor="linked-task-title" className="text-sm font-medium">Title</label>
            <Input id="linked-task-title" autoFocus maxLength={255} value={title} aria-invalid={!!error && !title.trim()}
                   onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="linked-task-due" className="text-sm font-medium">Due date</label>
            <Input id="linked-task-due" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={saving}><ListPlus className="mr-1.5 h-4 w-4" aria-hidden />{saving ? 'Creating…' : 'Create task'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ── Search-as-you-type picker ──────────────────────────────────────────── */

function SearchPicker<T extends { id: string; title: string; sub?: string }>({ label, icon, placeholder, search, minLength, onPick }: {
  label: string; icon: React.ReactNode; placeholder: string; minLength: number;
  search: (q: string) => Promise<T[]>; onPick: (item: T) => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [results, setResults] = useState<T[] | null>(null);
  const [loading, setLoading] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const listId = `${label.replace(/\s+/g, '-').toLowerCase()}-results`;

  const change = (value: string) => {
    setQ(value);
    if (timer.current) clearTimeout(timer.current);
    if (value.trim().length < minLength) { setResults(null); return; }
    timer.current = setTimeout(() => {
      setLoading(true);
      search(value.trim())
        .then(setResults)
        .catch(() => setResults([]))
        .finally(() => setLoading(false));
    }, 250);
  };

  return (
    <Popover open={open} onOpenChange={(o) => { setOpen(o); if (!o) { setQ(''); setResults(null); } }}>
      <PopoverTrigger className={smallBtn}>{icon}{label}</PopoverTrigger>
      <PopoverContent align="start" className="w-[min(90vw,22rem)] p-2">
        <Input aria-label={label} placeholder={placeholder} value={q} autoFocus aria-controls={listId}
               onChange={(e) => change(e.target.value)} className="h-8" />
        <div id={listId} role="status" aria-live="polite" className="sr-only">
          {loading ? 'Searching' : results ? `${results.length} result${results.length === 1 ? '' : 's'}` : ''}
        </div>
        {results && results.length === 0 && !loading && <p className="px-1 py-2 text-sm text-foreground-tertiary">Nothing found.</p>}
        {results && results.length > 0 && (
          <ul className="max-h-64 overflow-y-auto" aria-label={`${label} results`}>
            {results.map((r) => (
              <li key={r.id}>
                <button type="button" onClick={() => { onPick(r); setOpen(false); setQ(''); setResults(null); }}
                        className="flex w-full flex-col items-start rounded px-2 py-1.5 text-left text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none">
                  <span className="w-full truncate">{r.title}</span>
                  {r.sub && <span className="w-full truncate text-xs text-foreground-tertiary">{r.sub}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}
