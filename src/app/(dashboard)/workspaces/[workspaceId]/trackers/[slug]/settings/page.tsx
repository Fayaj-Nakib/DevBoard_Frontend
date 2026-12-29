'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ArrowDown, ArrowUp, Archive, ArchiveRestore, GripVertical, Pencil, Plus, Repeat, Trash2 } from 'lucide-react';
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { toast } from 'sonner';

import api from '@/lib/api';
import { cn } from '@/lib/utils';
import { convertTargets, dedupable, errorMessage, typeLabel } from '@/lib/records';
import { notifyTrackersChanged, useWorkspaceRole } from '@/hooks/useTrackers';
import type { FieldType, RecordField, RecordType } from '@/types/records';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { FieldEditor } from '@/components/trackers/FieldEditor';
import { TRACKER_ICONS, TrackerIcon } from '@/components/trackers/TrackerIcon';

export default function TrackerSettingsPage() {
  const { workspaceId, slug } = useParams<{ workspaceId: string; slug: string }>();
  const router = useRouter();
  const { canManage, isOwner, loading: roleLoading } = useWorkspaceRole(workspaceId);
  const [type, setType] = useState<RecordType | null>(null);
  const [missing, setMissing] = useState(false);
  const [editor, setEditor] = useState<{ field: RecordField | null } | null>(null);
  const [converting, setConverting] = useState<RecordField | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [tick, setTick] = useState(0);
  /** Re-read the tracker after a change. */
  const load = async () => { setTick((t) => t + 1); };

  useEffect(() => {
    if (!canManage) return;
    let cancelled = false;
    api.get<RecordType[]>(`/workspaces/${workspaceId}/record-types`, { params: { archived: 1 } })
      .then((list) => {
        const found = list.data.find((t) => t.slug === slug);
        if (!found) throw new Error('missing');
        return api.get<RecordType>(`/workspaces/${workspaceId}/record-types/${found.id}`);
      })
      .then((r) => { if (!cancelled) setType(r.data); })
      .catch(() => { if (!cancelled) setMissing(true); });
    return () => { cancelled = true; };
  }, [canManage, workspaceId, slug, tick]);

  if (!roleLoading && !canManage) {
    return <p className="p-6 text-sm text-foreground-tertiary">Only workspace owners and admins can change a tracker’s columns.</p>;
  }
  if (missing) return <p className="p-6 text-sm text-foreground-secondary">This tracker doesn’t exist or was deleted.</p>;
  if (!type) return <div className="space-y-3 p-6"><Skeleton className="h-7 w-64" />{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-12 w-full max-w-3xl" />)}</div>;

  const base = `/workspaces/${workspaceId}/record-types/${type.id}`;
  const live = type.fields.filter((f) => !f.archived_at).sort((a, b) => a.position - b.position);
  const archived = type.fields.filter((f) => f.archived_at);

  const patchType = async (body: Record<string, unknown>, done = 'Saved') => {
    try {
      const { data } = await api.patch<RecordType>(base, body);
      setType(data);
      notifyTrackersChanged();
      toast.success(done);
      if (data.slug !== slug) router.replace(`/workspaces/${workspaceId}/trackers/${data.slug}/settings`);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const fieldAction = async (f: RecordField, action: 'archive' | 'restore') => {
    try {
      await api.post(`${base}/fields/${f.id}/${action}`);
      await load();
      toast.success(action === 'archive' ? `Archived “${f.label}”. Its values are kept.` : `Restored “${f.label}”`);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const reorder = async (ids: string[]) => {
    setType({ ...type, fields: type.fields.map((f) => ({ ...f, position: ids.indexOf(f.id) >= 0 ? ids.indexOf(f.id) : f.position + 1000 })) });
    try {
      await api.post(`${base}/fields/reorder`, { ids: [...ids, ...archived.map((f) => f.id)] });
      await load();
    } catch (e) {
      toast.error(errorMessage(e, 'Could not reorder columns.'));
      await load();
    }
  };

  const setArchivedTracker = async (archive: boolean) => {
    try {
      await api.post(`${base}/${archive ? 'archive' : 'restore'}`);
      await load();
      notifyTrackersChanged();
      toast.success(archive ? 'Tracker archived: it is read only until restored.' : 'Tracker restored');
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-3xl space-y-8 px-4 py-6 sm:px-6">
        <div>
          <nav className="text-sm text-foreground-tertiary" aria-label="Breadcrumb">
            <Link href={`/workspaces/${workspaceId}/trackers`} className="hover:text-foreground">Trackers</Link>
            <span aria-hidden> / </span>
            <Link href={`/workspaces/${workspaceId}/trackers/${type.slug}`} className="hover:text-foreground">{type.name}</Link>
          </nav>
          <h1 className="mt-1 text-lg font-semibold">Tracker settings</h1>
        </div>

        <GeneralSection key={`${type.name}|${type.dedup_fields.join(',')}`} type={type} live={live} onSave={patchType} />

        <section aria-labelledby="columns-heading" className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 id="columns-heading" className="text-base font-semibold">Columns</h2>
            {!type.archived_at && <Button size="sm" onClick={() => setEditor({ field: null })}><Plus className="mr-1.5 h-4 w-4" aria-hidden />Add column</Button>}
          </div>
          <p className="text-sm text-foreground-tertiary">Drag to reorder, or use the arrows. Archiving hides a column and keeps its values.</p>
          <FieldList fields={live} type={type} onReorder={reorder}
                     onEdit={(f) => setEditor({ field: f })} onConvert={setConverting} onArchive={(f) => void fieldAction(f, 'archive')} />
          {archived.length > 0 && (
            <div>
              <h3 className="mb-2 mt-4 text-sm font-medium text-foreground-secondary">Archived columns</h3>
              <ul className="divide-y divide-border rounded-lg border border-border">
                {archived.map((f) => (
                  <li key={f.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                    <span className="flex-1 text-foreground-secondary">{f.label} <span className="text-xs text-foreground-tertiary">· {typeLabel(f.type)}</span></span>
                    <Button size="sm" variant="outline" className="h-7" onClick={() => void fieldAction(f, 'restore')}>
                      <ArchiveRestore className="mr-1 h-3.5 w-3.5" aria-hidden />Restore
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        <section aria-labelledby="danger-heading" className="space-y-3 rounded-lg border border-destructive/40 p-4">
          <h2 id="danger-heading" className="text-base font-semibold">Archive or delete</h2>
          {type.archived_at ? (
            <>
              <p className="text-sm text-foreground-secondary">This tracker is archived: everyone can read it, nobody can add or change rows.</p>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={() => void setArchivedTracker(false)}><ArchiveRestore className="mr-1.5 h-4 w-4" aria-hidden />Restore tracker</Button>
                {isOwner && <Button variant="destructive" size="sm" onClick={() => setDeleting(true)}><Trash2 className="mr-1.5 h-4 w-4" aria-hidden />Delete permanently…</Button>}
              </div>
            </>
          ) : (
            <>
              <p className="text-sm text-foreground-secondary">Archiving makes the tracker read only. You can restore it at any time. Only an archived tracker can be deleted.</p>
              <Button variant="outline" size="sm" onClick={() => void setArchivedTracker(true)}><Archive className="mr-1.5 h-4 w-4" aria-hidden />Archive tracker</Button>
            </>
          )}
        </section>
      </div>

      {editor && (
        <FieldEditor base={base} field={editor.field} isTitle={editor.field?.key === type.title_field_key}
                     onClose={() => setEditor(null)}
                     onSaved={() => { setEditor(null); void load(); toast.success(editor.field ? 'Column saved' : 'Column added'); }} />
      )}
      {converting && <ConvertDialog base={base} field={converting} onClose={() => setConverting(null)} onDone={() => { setConverting(null); void load(); }} />}
      {deleting && (
        <DeleteDialog base={base} name={type.name} onClose={() => setDeleting(false)}
                      onDeleted={() => { notifyTrackersChanged(); router.push(`/workspaces/${workspaceId}/trackers`); toast.success(`Deleted ${type.name}`); }} />
      )}
    </div>
  );
}

function GeneralSection({ type, live, onSave }: { type: RecordType; live: RecordField[]; onSave: (b: Record<string, unknown>, done?: string) => Promise<void> }) {
  // Reset by the parent's key when the saved name or dedup fields change.
  const [name, setName] = useState(type.name);
  const textFields = live.filter((f) => f.type === 'text');
  const dedupCandidates = live.filter((f) => dedupable(f.type));
  const [dedup, setDedup] = useState<string[]>(type.dedup_fields);
  const dedupChanged = JSON.stringify([...dedup].sort()) !== JSON.stringify([...type.dedup_fields].sort());

  return (
    <section aria-labelledby="general-heading" className="space-y-4">
      <h2 id="general-heading" className="text-base font-semibold">General</h2>
      <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (name.trim() && name !== type.name) void onSave({ name: name.trim() }, 'Renamed'); }}>
        <div className="flex-1 space-y-1.5">
          <label htmlFor="tracker-name" className="text-sm font-medium">Name</label>
          <Input id="tracker-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
        </div>
        <Button type="submit" variant="outline" disabled={!name.trim() || name === type.name}>Rename</Button>
      </form>

      <fieldset>
        <legend className="mb-1.5 text-sm font-medium">Icon</legend>
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Icon">
          {Object.entries(TRACKER_ICONS).map(([key, { label }]) => (
            <button key={key} type="button" role="radio" aria-checked={(type.icon ?? 'table') === key} aria-label={label}
                    onClick={() => void onSave({ icon: key }, 'Icon changed')}
                    className={cn('flex h-9 w-9 items-center justify-center rounded-md border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      (type.icon ?? 'table') === key ? 'border-primary bg-primary-subtle text-primary' : 'border-border text-foreground-secondary hover:bg-accent')}>
              <TrackerIcon name={key} className="h-4 w-4" />
            </button>
          ))}
        </div>
      </fieldset>

      <div className="space-y-1.5">
        <label htmlFor="title-field" className="text-sm font-medium">Row title</label>
        <select id="title-field" value={type.title_field_key} aria-describedby="title-field-help"
                onChange={(e) => void onSave({ title_field_key: e.target.value }, 'Row title changed')}
                className="h-8 w-full max-w-xs rounded-lg border border-input bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {textFields.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
        </select>
        <p id="title-field-help" className="text-xs text-foreground-tertiary">The text column that names each row and stays pinned on the left.</p>
      </div>

      <fieldset className="space-y-1.5">
        <legend className="text-sm font-medium">Duplicate check</legend>
        <p className="text-xs text-foreground-tertiary">
          A new row is flagged as a possible duplicate when all of these match an existing row (ignoring case, accents and tracking links). Rows are never merged or blocked.
        </p>
        <div className="flex flex-wrap gap-x-4 gap-y-1.5 pt-1">
          {dedupCandidates.map((f) => (
            <label key={f.key} className="flex items-center gap-1.5 text-sm">
              <Checkbox checked={dedup.includes(f.key)} disabled={!dedup.includes(f.key) && dedup.length >= 5}
                        onCheckedChange={(v) => setDedup(v ? [...dedup, f.key] : dedup.filter((k) => k !== f.key))} />
              {f.label}
            </label>
          ))}
        </div>
        {dedupChanged && (
          <Button size="sm" variant="outline" className="mt-2" onClick={() => void onSave({ dedup_fields: dedup }, dedup.length ? 'Duplicate check saved' : 'Duplicate check turned off')}>
            Save duplicate check
          </Button>
        )}
      </fieldset>
    </section>
  );
}

function FieldList({ fields, type, onReorder, onEdit, onConvert, onArchive }: {
  fields: RecordField[]; type: RecordType; onReorder: (ids: string[]) => void;
  onEdit: (f: RecordField) => void; onConvert: (f: RecordField) => void; onArchive: (f: RecordField) => void;
}) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const ids = fields.map((f) => f.id);
  const onDragEnd = (e: DragEndEvent) => {
    if (e.over && e.active.id !== e.over.id) onReorder(arrayMove(ids, ids.indexOf(String(e.active.id)), ids.indexOf(String(e.over.id))));
  };
  const move = (i: number, d: number) => onReorder(arrayMove(ids, i, i + d));
  const locked = !!type.archived_at;
  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <ul className="divide-y divide-border rounded-lg border border-border">
          {fields.map((f, i) => (
            <FieldRow key={f.id} field={f} index={i} count={fields.length} locked={locked}
                      isTitle={f.key === type.title_field_key} inDedup={type.dedup_fields.includes(f.key)}
                      onMove={(d) => move(i, d)} onEdit={() => onEdit(f)} onConvert={() => onConvert(f)} onArchive={() => onArchive(f)} />
          ))}
        </ul>
      </SortableContext>
    </DndContext>
  );
}

function FieldRow({ field, index, count, locked, isTitle, inDedup, onMove, onEdit, onConvert, onArchive }: {
  field: RecordField; index: number; count: number; locked: boolean; isTitle: boolean; inDedup: boolean;
  onMove: (d: number) => void; onEdit: () => void; onConvert: () => void; onArchive: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: field.id, disabled: locked });
  const iconBtn = 'flex h-8 w-8 items-center justify-center rounded-md text-foreground-muted hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40';
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }}
        className={cn('flex items-center gap-2 bg-background px-2 py-2', isDragging && 'relative z-10 shadow')}>
      <button type="button" {...attributes} {...listeners} disabled={locked} aria-label={`Drag to reorder ${field.label}`} className={cn(iconBtn, 'cursor-grab')}>
        <GripVertical className="h-4 w-4" aria-hidden />
      </button>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{field.label}{field.required && <span className="text-destructive" aria-label="required"> *</span>}</p>
        <p className="text-xs text-foreground-tertiary">
          {typeLabel(field.type)}{isTitle && ' · row title'}{inDedup && ' · duplicate check'}
          {field.config.currency && ` · ${field.config.currency}`}{field.config.options && ` · ${field.config.options.filter((o) => !o.archived).length} options`}
        </p>
      </div>
      <button type="button" className={iconBtn} disabled={locked || index === 0} onClick={() => onMove(-1)} aria-label={`Move ${field.label} up`}><ArrowUp className="h-4 w-4" aria-hidden /></button>
      <button type="button" className={iconBtn} disabled={locked || index === count - 1} onClick={() => onMove(1)} aria-label={`Move ${field.label} down`}><ArrowDown className="h-4 w-4" aria-hidden /></button>
      <button type="button" className={iconBtn} disabled={locked} onClick={onEdit} aria-label={`Edit ${field.label}`}><Pencil className="h-4 w-4" aria-hidden /></button>
      <button type="button" className={iconBtn} disabled={locked || isTitle} onClick={onConvert} aria-label={`Change type of ${field.label}`}
              title={isTitle ? 'The row title stays a text column' : undefined}><Repeat className="h-4 w-4" aria-hidden /></button>
      <button type="button" className={iconBtn} disabled={locked || isTitle || inDedup} onClick={onArchive} aria-label={`Archive ${field.label}`}
              title={isTitle ? 'Choose another row title first' : inDedup ? 'Remove it from the duplicate check first' : undefined}><Archive className="h-4 w-4" aria-hidden /></button>
    </li>
  );
}

type Report = { records_to_change: number; failure_count: number; failures: { record_id: string; title: string; value: string; reason: string }[]; applied: boolean };

function ConvertDialog({ base, field, onClose, onDone }: { base: string; field: RecordField; onClose: () => void; onDone: () => void }) {
  const targets = convertTargets(field.type);
  const [to, setTo] = useState<FieldType>(targets[0]);
  const [optionsText, setOptionsText] = useState(() => (field.config.options ?? []).map((o) => o.label).join('\n'));
  const [currency, setCurrency] = useState(field.config.currency ?? 'BDT');
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const needsOptions = (to === 'select' || to === 'multi_select') && !(field.type === 'select' || field.type === 'multi_select');

  const config = () => {
    if (to === 'select' || to === 'multi_select') {
      if (!needsOptions) return field.config;
      return { options: optionsText.split('\n').map((l) => l.trim()).filter(Boolean).map((label) => ({ label })) };
    }
    if (to === 'money') return { currency };
    return {};
  };

  const run = async (dryRun: boolean) => {
    setBusy(true);
    setError('');
    try {
      const { data } = await api.post<Report>(`${base}/fields/${field.id}/convert`, { type: to, config: config(), dry_run: dryRun });
      if (dryRun) setReport(data);
      else { toast.success(`“${field.label}” is now ${typeLabel(to)}. ${data.records_to_change} rows changed.`); onDone(); }
    } catch (e) {
      const data = (e as { response?: { status?: number; data?: Report & { message?: string } } }).response?.data;
      if (data && typeof data.failure_count === 'number') setReport(data);
      setError(errorMessage(e, 'Could not change the type.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Change the type of “{field.label}”</DialogTitle>
          <DialogDescription>Every value is checked first. If any can’t be converted, nothing changes.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="convert-to" className="text-sm font-medium">From {typeLabel(field.type)} to</label>
            <select id="convert-to" value={to} onChange={(e) => { setTo(e.target.value as FieldType); setReport(null); }}
                    className="h-8 w-full rounded-lg border border-input bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">
              {targets.map((t) => <option key={t} value={t}>{typeLabel(t)}</option>)}
            </select>
          </div>
          {needsOptions && (
            <div className="space-y-1.5">
              <label htmlFor="convert-options" className="text-sm font-medium">Options, one per line</label>
              <Textarea id="convert-options" rows={5} value={optionsText} onChange={(e) => { setOptionsText(e.target.value); setReport(null); }}
                        aria-describedby="convert-options-help" />
              <p id="convert-options-help" className="text-xs text-foreground-tertiary">Existing values must match an option (ignoring case). {to === 'multi_select' && 'Separate several with ; or ,.'}</p>
            </div>
          )}
          {to === 'money' && (
            <div className="space-y-1.5">
              <label htmlFor="convert-currency" className="text-sm font-medium">Currency</label>
              <Input id="convert-currency" maxLength={3} className="w-24 uppercase" value={currency} onChange={(e) => setCurrency(e.target.value.toUpperCase())} />
            </div>
          )}
          {report && (
            <div role="status" className={cn('rounded-md border px-3 py-2 text-sm', report.failure_count ? 'border-destructive/40 bg-destructive-subtle' : 'border-border bg-muted')}>
              {report.failure_count === 0
                ? <p>{report.records_to_change} row{report.records_to_change === 1 ? '' : 's'} will change. Everything can be converted.</p>
                : (
                  <>
                    <p className="font-medium">{report.failure_count} value{report.failure_count === 1 ? '' : 's'} can’t be converted:</p>
                    <ul className="mt-1 list-disc space-y-0.5 pl-5">
                      {report.failures.map((f) => <li key={f.record_id}>{f.title}: “{f.value}”: {f.reason}</li>)}
                    </ul>
                    <p className="mt-1 text-xs text-foreground-secondary">Fix these rows, or add the missing options, and check again.</p>
                  </>
                )}
            </div>
          )}
          {error && !report && <p role="alert" className="text-sm text-destructive">{error}</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          {report && report.failure_count === 0
            ? <Button onClick={() => void run(false)} disabled={busy}>{busy ? 'Changing…' : 'Change type'}</Button>
            : <Button onClick={() => void run(true)} disabled={busy}>{busy ? 'Checking…' : 'Check values'}</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DeleteDialog({ base, name, onClose, onDeleted }: { base: string; name: string; onClose: () => void; onDeleted: () => void }) {
  const [typed, setTyped] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.delete(base, { data: { confirm_name: typed } });
      onDeleted();
    } catch (err) {
      setError(errorMessage(err, 'Could not delete the tracker.'));
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Delete “{name}” permanently?</DialogTitle>
          <DialogDescription>Every row, its history and every saved view of this tracker are deleted. This can’t be undone.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-3" noValidate>
          <label htmlFor="confirm-name" className="text-sm">Type <strong>{name}</strong> to confirm</label>
          <Input id="confirm-name" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" aria-invalid={!!error}
                 aria-describedby={error ? 'confirm-name-error' : undefined} />
          {error && <p id="confirm-name-error" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" variant="destructive" disabled={busy || typed !== name}>{busy ? 'Deleting…' : 'Delete tracker'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
