'use client';

import { useState } from 'react';
import { Check, ChevronDown, Eye, Star, Users } from 'lucide-react';
import { toast } from 'sonner';

import api from '@/lib/api';
import { cn } from '@/lib/utils';
import { errorMessage } from '@/lib/records';
import type { SavedView } from '@/types/records';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';

/** What a view stores (everything that shapes the table except page and archived). */
export interface ViewPayload {
  columns: SavedView['columns'];
  filters: SavedView['filters'];
  sort: SavedView['sort'];
  search: string | null;
}

interface Props {
  base: string; // /workspaces/{ws}/record-types/{type}
  views: SavedView[];
  current: SavedView | null;
  dirty: boolean;
  payload: ViewPayload;
  onSelect: (view: SavedView | null) => void;
  onViewsChanged: (views: SavedView[], select?: SavedView | null) => void;
  onReset: () => void;
}

type Dialog = { kind: 'save' } | { kind: 'rename'; view: SavedView } | { kind: 'delete'; view: SavedView } | null;

export function ViewSwitcher({ base, views, current, dirty, payload, onSelect, onViewsChanged, onReset }: Props) {
  const [dialog, setDialog] = useState<Dialog>(null);
  const shared = views.filter((v) => v.is_shared);
  const mine = views.filter((v) => !v.is_shared);

  const reload = async (select?: SavedView | null) => {
    const { data } = await api.get<SavedView[]>(`${base}/views`);
    onViewsChanged(data, select === undefined ? undefined : select && (data.find((v) => v.id === select.id) ?? null));
  };

  const update = async () => {
    if (!current) return;
    try {
      const { data } = await api.patch<SavedView>(`${base}/views/${current.id}`, payload);
      await reload(data);
      toast.success(`Saved “${data.name}”`);
    } catch (e) {
      toast.error(errorMessage(e, 'Could not save the view.'));
    }
  };

  const setDefault = async (view: SavedView, on: boolean) => {
    try {
      if (on) await api.put(`${base}/views/${view.id}/default`);
      else await api.delete(`${base}/views/default`);
      await reload();
      toast.success(on ? `“${view.name}” opens first for you` : 'Default view cleared');
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const item = (v: SavedView) => (
    <DropdownMenuItem key={v.id} onClick={() => onSelect(v)} className="flex items-center gap-2">
      <span className="flex h-4 w-4 items-center justify-center" aria-hidden>{current?.id === v.id && <Check className="h-4 w-4" />}</span>
      <span className="flex-1 truncate">{v.name}</span>
      {v.is_default && <Star className="h-3.5 w-3.5 fill-current text-amber-500" aria-label="Your default" />}
    </DropdownMenuItem>
  );

  return (
    <>
      <div className="flex items-center gap-1.5">
        <DropdownMenu>
          <DropdownMenuTrigger
            className="inline-flex h-8 max-w-56 items-center gap-1.5 rounded-md border border-border px-2.5 text-sm font-medium outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={`View: ${current?.name ?? 'All rows'}${dirty ? ', unsaved changes' : ''}`}
          >
            {current?.is_shared ? <Users className="h-4 w-4 flex-shrink-0" aria-hidden /> : <Eye className="h-4 w-4 flex-shrink-0" aria-hidden />}
            <span className="truncate">{current?.name ?? 'All rows'}</span>
            {dirty && <span className="h-1.5 w-1.5 flex-shrink-0 rounded-full bg-primary" aria-hidden />}
            <ChevronDown className="h-3.5 w-3.5 flex-shrink-0 opacity-60" aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-64">
            <DropdownMenuItem onClick={() => onSelect(null)} className="flex items-center gap-2">
              <span className="flex h-4 w-4 items-center justify-center" aria-hidden>{!current && <Check className="h-4 w-4" />}</span>
              All rows
            </DropdownMenuItem>
            {shared.length > 0 && (
              <DropdownMenuGroup>
                <DropdownMenuSeparator />
                <DropdownMenuLabel>Shared views</DropdownMenuLabel>
                {shared.map(item)}
              </DropdownMenuGroup>
            )}
            {mine.length > 0 && (
              <DropdownMenuGroup>
                <DropdownMenuSeparator />
                <DropdownMenuLabel>My views</DropdownMenuLabel>
                {mine.map(item)}
              </DropdownMenuGroup>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => setDialog({ kind: 'save' })}>Save as new view…</DropdownMenuItem>
            {current && (
              <>
                {current.is_default
                  ? <DropdownMenuItem onClick={() => void setDefault(current, false)}>Stop opening this view first</DropdownMenuItem>
                  : <DropdownMenuItem onClick={() => void setDefault(current, true)}>Open this view first</DropdownMenuItem>}
                {current.can_edit && <DropdownMenuItem onClick={() => setDialog({ kind: 'rename', view: current })}>Rename or share…</DropdownMenuItem>}
                {current.can_edit && <DropdownMenuItem variant="destructive" onClick={() => setDialog({ kind: 'delete', view: current })}>Delete view…</DropdownMenuItem>}
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>

        {dirty && (
          <>
            {current?.can_edit
              ? <Button size="sm" variant="outline" className="h-8" onClick={() => void update()}>Save view</Button>
              : <Button size="sm" variant="outline" className="h-8" onClick={() => setDialog({ kind: 'save' })}>Save view…</Button>}
            <Button size="sm" variant="ghost" className="h-8" onClick={onReset}>Reset</Button>
          </>
        )}
      </div>

      {dialog?.kind === 'save' && (
        <ViewNameDialog title="Save as a new view" submitLabel="Save view" initialName="" initialShared={false}
                        onClose={() => setDialog(null)}
                        onSubmit={async (name, isShared) => {
                          const { data } = await api.post<SavedView>(`${base}/views`, { name, is_shared: isShared, ...payload });
                          await reload(data);
                          toast.success(`Saved “${data.name}”`);
                        }} />
      )}
      {dialog?.kind === 'rename' && (
        <ViewNameDialog title="Rename view" submitLabel="Save" initialName={dialog.view.name} initialShared={dialog.view.is_shared}
                        onClose={() => setDialog(null)}
                        onSubmit={async (name, isShared) => {
                          const { data } = await api.patch<SavedView>(`${base}/views/${dialog.view.id}`, { name, is_shared: isShared });
                          await reload(data);
                        }} />
      )}
      <AlertDialog open={dialog?.kind === 'delete'} onOpenChange={(o) => { if (!o) setDialog(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{dialog?.kind === 'delete' ? dialog.view.name : ''}”?</AlertDialogTitle>
            <AlertDialogDescription>The view is removed for everyone who uses it. No rows are deleted.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={async () => {
                if (dialog?.kind !== 'delete') return;
                try {
                  await api.delete(`${base}/views/${dialog.view.id}`);
                  await reload(null);
                  toast.success('View deleted');
                } catch (e) {
                  toast.error(errorMessage(e));
                }
                setDialog(null);
              }}
            >Delete view</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function ViewNameDialog({ title, submitLabel, initialName, initialShared, onClose, onSubmit }: {
  title: string; submitLabel: string; initialName: string; initialShared: boolean;
  onClose: () => void; onSubmit: (name: string, isShared: boolean) => Promise<void>;
}) {
  const [name, setName] = useState(initialName);
  const [isShared, setShared] = useState(initialShared);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) { setError('Name the view.'); return; }
    setBusy(true);
    try {
      await onSubmit(name.trim(), isShared);
      onClose();
    } catch (err) {
      setError(errorMessage(err, 'Could not save the view.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>Saves the current columns, filters, sort and search.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4" noValidate>
          <div className="space-y-1.5">
            <label htmlFor="view-name" className="text-sm font-medium">View name</label>
            <Input id="view-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus
                   aria-invalid={!!error} aria-describedby={error ? 'view-name-error' : undefined} />
            {error && <p id="view-name-error" className="text-sm text-destructive">{error}</p>}
          </div>
          <label className={cn('flex items-center justify-between gap-3 text-sm')}>
            <span>
              <span className="font-medium">Share with the workspace</span>
              <span className="block text-xs text-foreground-tertiary">Members can open it; owners and admins can change it.</span>
            </span>
            <Switch checked={isShared} onCheckedChange={setShared} aria-label="Share with the workspace" />
          </label>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy}>{busy ? 'Saving…' : submitLabel}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
