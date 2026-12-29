'use client';

import { useEffect, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Archive, Download, Plus, Table2, Upload } from 'lucide-react';
import { toast } from 'sonner';

import api from '@/lib/api';
import { cn, formatRelativeTime } from '@/lib/utils';
import { errorMessage, fieldErrors } from '@/lib/records';
import { notifyTrackersChanged, useTrackers, useWorkspaceRole } from '@/hooks/useTrackers';
import type { RecordType } from '@/types/records';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { TRACKER_ICONS, TrackerIcon } from '@/components/trackers/TrackerIcon';
import { TemplateGallery } from '@/components/trackers/TemplateGallery';
import { blobErrorMessage, downloadFile, restoreBackup } from '@/lib/imports';

const schema = z.object({
  name: z.string().trim().min(1, 'Give the tracker a name.').max(80, 'Use at most 80 characters.'),
  titleLabel: z.string().trim().min(1, 'Name the title column.').max(80, 'Use at most 80 characters.'),
  icon: z.string(),
});
type FormValues = z.infer<typeof schema>;

function NewTrackerDialog({ workspaceId, open, onOpenChange, onCreated }: {
  workspaceId: string; open: boolean; onOpenChange: (v: boolean) => void; onCreated: (t: RecordType) => void;
}) {
  const { register, handleSubmit, reset, setError, control, setValue, formState: { errors, isSubmitting } } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { name: '', titleLabel: 'Name', icon: 'table' },
  });
  const icon = useWatch({ control, name: 'icon' });

  const submit = handleSubmit(async (v) => {
    try {
      const { data } = await api.post<RecordType>(`/workspaces/${workspaceId}/record-types`, {
        name: v.name, icon: v.icon, fields: [{ label: v.titleLabel, type: 'text', required: true }],
      });
      notifyTrackersChanged();
      reset();
      onCreated(data);
    } catch (e) {
      const errs = fieldErrors(e);
      if (errs.name) setError('name', { message: errs.name });
      else setError('root', { message: errorMessage(e, 'Could not create the tracker.') });
    }
  });

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) reset(); onOpenChange(v); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>New tracker</DialogTitle>
          <DialogDescription>A table with your own columns. You can add and change columns at any time.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4" noValidate>
          <div className="space-y-1.5">
            <label htmlFor="tracker-name" className="text-sm font-medium">Tracker name</label>
            <Input id="tracker-name" placeholder="e.g. Job applications" autoFocus aria-invalid={!!errors.name}
                   aria-describedby={errors.name ? 'tracker-name-error' : undefined} {...register('name')} />
            {errors.name && <p id="tracker-name-error" className="text-sm text-destructive">{errors.name.message}</p>}
          </div>
          <div className="space-y-1.5">
            <label htmlFor="tracker-title" className="text-sm font-medium">What does each row describe?</label>
            <Input id="tracker-title" placeholder="e.g. Company" aria-invalid={!!errors.titleLabel}
                   aria-describedby="tracker-title-help" {...register('titleLabel')} />
            <p id="tracker-title-help" className="text-xs text-foreground-tertiary">
              {errors.titleLabel ? <span className="text-destructive">{errors.titleLabel.message}</span> : 'This becomes the first column, which names each row.'}
            </p>
          </div>
          <fieldset>
            <legend className="mb-1.5 text-sm font-medium">Icon</legend>
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Icon">
              {Object.entries(TRACKER_ICONS).map(([key, { icon: Icon, label }]) => (
                <button key={key} type="button" role="radio" aria-checked={icon === key} aria-label={label}
                        onClick={() => setValue('icon', key)}
                        className={cn('flex h-9 w-9 items-center justify-center rounded-md border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                          icon === key ? 'border-primary bg-primary-subtle text-primary' : 'border-border text-foreground-secondary hover:bg-accent')}>
                  <Icon className="h-4 w-4" aria-hidden />
                </button>
              ))}
            </div>
          </fieldset>
          {errors.root && <p role="alert" className="text-sm text-destructive">{errors.root.message}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={isSubmitting}>{isSubmitting ? 'Creating…' : 'Create tracker'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function TrackersPage() {
  const { workspaceId } = useParams<{ workspaceId: string }>();
  const router = useRouter();
  const { canUse, canManage, loading: roleLoading, role } = useWorkspaceRole(workspaceId);
  const [showArchived, setShowArchived] = useState(false);
  const { trackers, loading, reload } = useTrackers(workspaceId, { includeArchived: showArchived, enabled: canUse });
  const [open, setOpen] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const restoreInput = useRef<HTMLInputElement>(null);

  /** Every tracker of the workspace as one JSON file (owners and admins). */
  const downloadBackup = async () => {
    setBackupBusy(true);
    try {
      await downloadFile(`/workspaces/${workspaceId}/tracker-backup`, {}, 'devboard-trackers.json');
    } catch (e) {
      toast.error(await blobErrorMessage(e, 'The backup failed. Try again.'));
    } finally {
      setBackupBusy(false);
    }
  };

  /** Restore a backup into this workspace; the API allows it only while there are no trackers. */
  const restore = async (file: File | null) => {
    if (!file) return;
    setBackupBusy(true);
    try {
      const r = await restoreBackup(workspaceId, file);
      toast.success(`Restored ${r.trackers} tracker${r.trackers === 1 ? '' : 's'} with ${r.records} row${r.records === 1 ? '' : 's'}`);
      notifyTrackersChanged();
      reload();
    } catch (e) {
      toast.error(errorMessage(e, 'Could not restore the backup.'));
    } finally {
      setBackupBusy(false);
    }
  };

  // /trackers?new=1 (command palette) opens the dialog.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('new') !== '1') return;
    window.history.replaceState(null, '', window.location.pathname);
    void Promise.resolve().then(() => setOpen(true));
  }, []);

  const created = (t: RecordType) => {
    setOpen(false);
    toast.success(`Created ${t.name}`);
    router.push(`/workspaces/${workspaceId}/trackers/${t.slug}`);
  };

  if (!roleLoading && !canUse) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-center">
        <div>
          <h1 className="text-lg font-semibold">Trackers</h1>
          <p className="mt-1 text-sm text-foreground-tertiary">
            {role === 'guest' ? 'Guests don’t have access to trackers in this workspace.' : 'You are not a member of this workspace.'}
          </p>
        </div>
      </div>
    );
  }

  const busy = loading || roleLoading;
  const live = trackers.filter((t) => !t.archived_at);
  const archived = trackers.filter((t) => t.archived_at);

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-shrink-0 flex-wrap items-center justify-between gap-3 border-b border-border bg-background px-4 py-4 sm:px-6">
        <div>
          <h1 className="text-lg font-semibold text-foreground">Trackers</h1>
          <p className="mt-0.5 text-sm text-foreground-tertiary">
            {busy ? '' : `${live.length} tracker${live.length !== 1 ? 's' : ''}`}
          </p>
        </div>
        <div className="flex items-center gap-3">
          {canManage && (
            <label className="flex items-center gap-2 text-sm text-foreground-secondary">
              <Switch checked={showArchived} onCheckedChange={setShowArchived} aria-label="Show archived trackers" />
              Archived
            </label>
          )}
          {canManage && trackers.length > 0 && (
            <Button size="sm" variant="outline" onClick={() => void downloadBackup()} disabled={backupBusy}>
              <Download className="mr-1.5 h-4 w-4" aria-hidden />Backup
            </Button>
          )}
          {canManage && (
            <Button size="sm" onClick={() => setOpen(true)}>
              <Plus className="mr-1.5 h-4 w-4" />New tracker
            </Button>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-auto px-4 py-6 sm:px-6">
        {busy ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-24 rounded-xl" />)}
          </div>
        ) : live.length === 0 && archived.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-24 text-center">
            <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-primary-subtle">
              <Table2 className="h-8 w-8 text-primary" aria-hidden />
            </div>
            <h2 className="mb-1 text-base font-semibold">No trackers yet</h2>
            <p className="mb-6 max-w-sm text-sm text-foreground-tertiary">
              Track job applications, scholarships or anything else. Start from a template below, or build your own table.
            </p>
            {canManage ? (
              <div className="flex flex-wrap justify-center gap-2">
                <Button variant="outline" onClick={() => setOpen(true)}><Plus className="mr-1.5 h-4 w-4" />Create your own</Button>
                <Button variant="outline" onClick={() => restoreInput.current?.click()} disabled={backupBusy}>
                  <Upload className="mr-1.5 h-4 w-4" aria-hidden />Restore a backup
                </Button>
                <input ref={restoreInput} type="file" accept=".json,application/json" className="sr-only" aria-label="Tracker backup file"
                       tabIndex={-1} onChange={(e) => { void restore(e.target.files?.[0] ?? null); e.target.value = ''; }} />
              </div>
            ) : <p className="text-sm text-foreground-secondary">Ask a workspace owner or admin to create one.</p>}
            <div className="mt-10 w-full max-w-5xl text-left"><TemplateGallery workspaceId={workspaceId} canManage={canManage} /></div>
          </div>
        ) : (
          <>
          <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[...live, ...archived].map((t) => (
              <li key={t.id}>
                <button type="button" onClick={() => router.push(`/workspaces/${workspaceId}/trackers/${t.slug}`)}
                        className="group flex w-full items-start gap-3 rounded-xl border border-border bg-card p-5 text-left transition-all hover:border-border-strong hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <span className={cn('flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg', t.archived_at ? 'bg-muted text-foreground-tertiary' : 'bg-primary-subtle text-primary')}>
                    <TrackerIcon name={t.icon} className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold group-hover:text-primary">{t.name}</span>
                    <span className="mt-0.5 block text-xs text-foreground-tertiary">
                      {t.record_count ?? 0} row{t.record_count === 1 ? '' : 's'} · {t.fields.filter((f) => !f.archived_at).length} columns · updated {formatRelativeTime(t.updated_at)}
                    </span>
                    {t.archived_at && (
                      <span className="mt-1.5 inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium text-foreground-secondary">
                        <Archive className="h-3 w-3" aria-hidden />Archived
                      </span>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <TemplateGallery workspaceId={workspaceId} canManage={canManage} compact />
          </>
        )}
      </div>

      <NewTrackerDialog workspaceId={workspaceId} open={open && canManage} onOpenChange={setOpen} onCreated={created} />
    </div>
  );
}
