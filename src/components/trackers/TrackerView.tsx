'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Archive, ArchiveRestore, ChevronDown, ChevronLeft, ChevronRight, Download, LayoutList, Rows3, Search, Settings, Table2, Upload, X } from 'lucide-react';
import { toast } from 'sonner';

import api from '@/lib/api';
import { cn } from '@/lib/utils';
import {
  completeRules, columnFor, errorMessage, errorStatus, isDirty, paramsFromState, sortToString,
  stateFromParams, type Archived, type TableState,
} from '@/lib/records';
import { notifyTrackersChanged, useTrackerBySlug, useWorkspaceRole } from '@/hooks/useTrackers';
import type { FieldValue as Value, RecordPage, RecordType, SavedView, TrackerRecord, ViewColumn } from '@/types/records';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { FieldValue } from '@/components/fields/FieldValue';
import { RecordTable, type Density, type RecordTableHandle } from '@/components/trackers/RecordTable';
import { RecordDrawer } from '@/components/trackers/RecordDrawer';
import { ColumnsMenu, FilterMenu, SortMenu } from '@/components/trackers/TableControls';
import { ViewSwitcher } from '@/components/trackers/ViewSwitcher';
import { TrackerIcon } from '@/components/trackers/TrackerIcon';
import { offerSuggestions, workflowSuggestions } from '@/lib/workflow';
import { blobErrorMessage, downloadFile } from '@/lib/imports';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';

const PER_PAGE = 50;
const DENSITY_KEY = 'devboard:tracker-density';
const LAYOUT_KEY = 'devboard:tracker-layout';

type Layout = 'table' | 'cards';

function useIsNarrow() {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 639px)');
    const update = () => setNarrow(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);
  return narrow;
}

export function TrackerView({ workspaceId, slug }: { workspaceId: string; slug: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const { canUse, canManage, loading: roleLoading, role } = useWorkspaceRole(workspaceId);
  const { type, missing } = useTrackerBySlug(workspaceId, slug, canUse);
  const base = type ? `/workspaces/${workspaceId}/record-types/${type.id}` : '';

  const [views, setViews] = useState<SavedView[] | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [page, setPage] = useState<RecordPage | null>(null);
  const [loading, setLoading] = useState(false);
  const [slow, setSlow] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [savingKeys, setSavingKeys] = useState<Set<string>>(new Set());
  const tableRef = useRef<RecordTableHandle>(null);
  const [density, setDensity] = useState<Density>('comfortable');
  const [layoutPref, setLayoutPref] = useState<Layout | null>(null);
  const narrow = useIsNarrow();
  const layout: Layout = layoutPref ?? (narrow ? 'cards' : 'table');

  useEffect(() => {
    const d = localStorage.getItem(DENSITY_KEY);
    if (d === 'compact' || d === 'comfortable') setDensity(d);
    const l = localStorage.getItem(LAYOUT_KEY);
    if (l === 'table' || l === 'cards') setLayoutPref(l);
  }, []);

  /* ── Views and the current view ───────────────────────────────────────── */

  useEffect(() => {
    if (!type) return;
    api.get<SavedView[]>(`${base}/views`).then((r) => setViews(r.data)).catch(() => setViews([]));
    api.get<{ id: string; name: string }[]>(`/workspaces/${workspaceId}/members`)
      .then((r) => setNames(Object.fromEntries(r.data.map((m) => [m.id, m.name])))).catch(() => {});
  }, [type, base, workspaceId]);

  const viewId = params.get('v');
  const currentView = useMemo(() => views?.find((v) => v.id === viewId) ?? null, [views, viewId]);

  // With no view in the URL, open the user's default, else the first shared view.
  useEffect(() => {
    if (!views || params.has('v') || params.has('all')) return;
    const start = views.find((v) => v.is_default) ?? views.find((v) => v.is_shared);
    if (!start) return;
    const p = new URLSearchParams(params.toString());
    p.set('v', start.id);
    router.replace(`${pathname}?${p.toString()}`, { scroll: false });
  }, [views, params, pathname, router]);

  const qs = params.toString();
  const urlState: TableState | null = useMemo(
    () => (type ? stateFromParams(new URLSearchParams(qs), type, currentView) : null),
    [type, qs, currentView],
  );
  // A change is in the URL only once navigation lands. Until then the newest change is kept
  // here, so quick successive changes (add a sort key, then another) build on each other.
  // It applies only while the URL is still one of the states it was built from, so Back,
  // Forward and links always win.
  const [inflight, setInflight] = useState<{ from: string[]; state: TableState; target: string } | null>(null);
  const inFlight = !!inflight && inflight.target !== qs && inflight.from.includes(qs);
  const state = inFlight ? inflight!.state : urlState;
  const dirty = !!(type && state && isDirty(state, type, currentView));

  /** Write a new table state to the URL (push for discrete changes so Back undoes them). */
  const setState = useCallback((patch: Partial<TableState>, opts: { replace?: boolean; keepPage?: boolean } = {}) => {
    if (!type || !state) return;
    const next = { ...state, ...patch, page: opts.keepPage || 'page' in patch ? patch.page ?? state.page : 1 };
    const p = paramsFromState(next, type, currentView, viewId);
    if (!viewId) p.set('all', '1');
    const r = params.get('r');
    if (r) p.set('r', r);
    const target = p.toString();
    setInflight({ from: inFlight ? [...inflight!.from, inflight!.target] : [qs], state: next, target });
    const url = `${pathname}?${target}`;
    if (opts.replace) router.replace(url, { scroll: false }); else router.push(url, { scroll: false });
  }, [type, state, currentView, viewId, params, qs, inFlight, inflight, pathname, router]);

  const selectView = (v: SavedView | null) => {
    const p = new URLSearchParams();
    if (v) p.set('v', v.id); else p.set('all', '1');
    router.push(`${pathname}?${p.toString()}`, { scroll: false });
  };

  /* ── Search box (debounced into the URL) ──────────────────────────────── */

  const [search, setSearch] = useState('');
  const urlQ = state?.q ?? '';
  useEffect(() => { setSearch(urlQ); }, [urlQ]);
  useEffect(() => {
    if (!state || search === state.q) return;
    const t = setTimeout(() => setState({ q: search }, { replace: true }), 250);
    return () => clearTimeout(t);
  }, [search, state, setState]);

  /* ── Rows ─────────────────────────────────────────────────────────────── */

  const visibleColumns = useMemo(() => {
    if (!type || !state) return [];
    return state.columns.filter((c) => !c.hidden).map((c) => {
      const col = columnFor(type, c.key);
      return col ? { ...col, width: c.width } : null;
    }).filter((c): c is NonNullable<typeof c> => c !== null);
  }, [type, state]);

  const query = useMemo(() => {
    if (!type || !state) return null;
    const filters = completeRules(state.filters);
    return {
      q: state.q || undefined,
      filters: filters.rules.length ? JSON.stringify(filters) : undefined,
      sort: state.sort.length ? sortToString(state.sort) : undefined,
      archived: state.archived,
      page: state.page,
      per_page: PER_PAGE,
      fields: [type.title_field_key, ...visibleColumns.filter((c) => !c.key.startsWith('_')).map((c) => c.key)].join(','),
    };
  }, [type, state, visibleColumns]);
  const queryKey = JSON.stringify(query);

  const [reloadTick, setReloadTick] = useState(0);
  useEffect(() => {
    if (!query || !base) return;
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    const slowTimer = setTimeout(() => setSlow(true), 3000);
    api.get<RecordPage>(`${base}/records`, { params: query })
      .then((r) => { if (!cancelled) { setPage(r.data); setSelected(new Set()); } })
      .catch((e) => { if (!cancelled) setLoadError(errorMessage(e, 'Could not load rows.')); })
      .finally(() => { clearTimeout(slowTimer); if (!cancelled) { setLoading(false); setSlow(false); } });
    return () => { cancelled = true; clearTimeout(slowTimer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queryKey, base, reloadTick]);

  const rows = page?.data ?? [];
  /** Put a server copy of a row in place (values replaced, so cleared cells stay cleared). */
  const replaceRow = (r: TrackerRecord) => setPage((p) => (p ? { ...p, data: p.data.map((x) => (x.id === r.id ? r : x)) } : p));
  const setCell = (id: string, key: string, value: Value | undefined) => setPage((p) => (p ? {
    ...p,
    data: p.data.map((x) => {
      if (x.id !== id) return x;
      const values = { ...x.values };
      if (value === null || value === undefined) delete values[key]; else values[key] = value;
      return { ...x, values, title: key === type?.title_field_key && typeof value === 'string' ? value : x.title };
    }),
  } : p));

  const markSaving = (key: string, on: boolean) => setSavingKeys((s) => {
    const n = new Set(s);
    if (on) n.add(key); else n.delete(key);
    return n;
  });

  // Saves to one row run one at a time, each with the newest version the server has confirmed,
  // so quick edits across a row never conflict with each other (409 is kept for other people's edits).
  const rowQueues = useRef(new Map<string, Promise<unknown>>());
  const rowVersions = useRef(new Map<string, number>());
  const pendingKeys = useRef(new Map<string, Map<string, number>>());
  const pending = (id: string, key: string, delta: number) => {
    const m = pendingKeys.current.get(id) ?? new Map<string, number>();
    const n = (m.get(key) ?? 0) + delta;
    if (n > 0) m.set(key, n); else m.delete(key);
    pendingKeys.current.set(id, m);
  };

  const editable = canUse && !!type && !type.archived_at;

  /** Optimistic cell save: show the value now, roll back that cell with a message if the API refuses. */
  const saveCell = async (row: TrackerRecord, key: string, value: Value, opts: { undo?: boolean } = { undo: true }) => {
    if (!type) return;
    const col = columnFor(type, key);
    const before = row.values[key] ?? null;
    setCell(row.id, key, value);
    const sk = `${row.id}:${key}`;
    markSaving(sk, true);
    pending(row.id, key, 1);
    const run = async () => {
      const version = Math.max(rowVersions.current.get(row.id) ?? 0, row.version);
      const { data } = await api.patch<TrackerRecord>(`${base}/records/${row.id}`, { values: { [key]: value }, expected_version: version });
      rowVersions.current.set(row.id, data.version);
      return data;
    };
    const queued = (rowQueues.current.get(row.id) ?? Promise.resolve()).catch(() => undefined).then(run);
    rowQueues.current.set(row.id, queued);
    try {
      const data = await queued;
      pending(row.id, key, -1);
      // Keep what is still on its way to the server for the row's other cells.
      setPage((p) => (p ? {
        ...p,
        data: p.data.map((x) => {
          if (x.id !== row.id) return x;
          const values = { ...data.values };
          for (const k of pendingKeys.current.get(row.id)?.keys() ?? []) {
            if (x.values[k] === undefined) delete values[k]; else values[k] = x.values[k];
          }
          return { ...data, values };
        }),
      } : p));
      if (opts.undo) {
        offerSuggestions(workflowSuggestions(workspaceId, type, row.values, data), (r) => {
          if (r) { rowVersions.current.set(r.id, r.version); replaceRow(r); }
        });
        toast.success(`Saved ${col?.label ?? key}`, {
          duration: 5000,
          action: { label: 'Undo', onClick: () => void saveCell(data, key, before, { undo: false }) },
        });
      }
    } catch (e) {
      pending(row.id, key, -1);
      setCell(row.id, key, before);
      if (errorStatus(e) === 409) {
        toast.error('Someone else changed this row. It has been reloaded; check it and try again.');
        try {
          const fresh = await api.get<TrackerRecord>(`${base}/records/${row.id}`);
          rowVersions.current.set(row.id, fresh.data.version);
          replaceRow(fresh.data);
        } catch { /* the row may be gone */ }
      } else {
        toast.error(errorMessage(e, `Couldn't save ${col?.label ?? key}.`));
      }
      throw e;
    } finally {
      markSaving(sk, false);
      if (rowQueues.current.get(row.id) === queued) rowQueues.current.delete(row.id);
    }
  };

  // Row counts in the sidebar and palette: refresh once things settle, not on every row.
  const countTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const countsChanged = () => {
    if (countTimer.current) clearTimeout(countTimer.current);
    countTimer.current = setTimeout(notifyTrackersChanged, 1500);
  };
  useEffect(() => () => { if (countTimer.current) clearTimeout(countTimer.current); }, []);

  const createRow = async (title: string): Promise<TrackerRecord | null> => {
    if (!type) return null;
    try {
      const { data } = await api.post<TrackerRecord & { possible_duplicates?: { id: string; title: string }[] }>(
        `${base}/records`, { values: { [type.title_field_key]: title } },
      );
      const { possible_duplicates: dups, ...record } = data;
      setPage((p) => (p ? { ...p, data: [...p.data, record], meta: { ...p.meta, total: p.meta.total + 1 } } : p));
      countsChanged();
      if (dups && dups.length) {
        toast.warning(`Possible duplicate of “${dups[0].title}”`, {
          description: 'Both rows are kept. Open the other row to compare.',
          duration: 8000,
          action: { label: 'Open', onClick: () => openRecordById(dups[0].id) },
        });
      }
      return record;
    } catch (e) {
      toast.error(errorMessage(e, 'Could not add the row.'));
      return null;
    }
  };

  const bulk = async (action: 'archive' | 'restore', ids: string[]) => {
    try {
      await api.post(`${base}/records/bulk`, { action, ids });
      setReloadTick((t) => t + 1);
      countsChanged();
      const n = ids.length;
      toast.success(`${action === 'archive' ? 'Archived' : 'Restored'} ${n} row${n > 1 ? 's' : ''}`, {
        duration: 5000,
        action: { label: 'Undo', onClick: () => void bulk(action === 'archive' ? 'restore' : 'archive', ids) },
      });
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  /* ── Drawer (?r=id) ───────────────────────────────────────────────────── */

  const openId = params.get('r');
  const [focusField, setFocusField] = useState<string | undefined>();
  const openRecordById = (id: string, fieldKey?: string) => {
    setFocusField(fieldKey);
    const p = new URLSearchParams(params.toString());
    p.set('r', id);
    router.push(`${pathname}?${p.toString()}`, { scroll: false });
  };
  const openRow = (row: TrackerRecord, fieldKey?: string) => openRecordById(row.id, fieldKey);

  /* ── Export ───────────────────────────────────────────────────────────── */

  const [exporting, setExporting] = useState(false);
  const exportRows = async (format: 'csv' | 'json', scope: 'view' | 'all') => {
    if (!type || !query) return;
    setExporting(true);
    const params: Record<string, string | undefined> = scope === 'view'
      ? { format, q: query.q, filters: query.filters, sort: query.sort, archived: query.archived, fields: query.fields }
      : { format, archived: 'include' };
    try {
      await downloadFile(`${base}/export`, params, `${type.slug}.${format}`);
    } catch (e) {
      toast.error(await blobErrorMessage(e, 'The export failed. Try again.'));
    } finally {
      setExporting(false);
    }
  };
  const closeRow = () => {
    const id = openId;
    const p = new URLSearchParams(params.toString());
    p.delete('r');
    router.push(`${pathname}${p.toString() ? `?${p.toString()}` : ''}`, { scroll: false });
    // Back to the cell the drawer was opened from.
    if (id) requestAnimationFrame(() => tableRef.current?.focusRow(id, focusField));
  };

  /* ── Render ───────────────────────────────────────────────────────────── */

  if (!roleLoading && !canUse) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-center">
        <p className="text-sm text-foreground-tertiary">
          {role === 'guest' ? 'Guests don’t have access to trackers in this workspace.' : 'You don’t have access to this tracker.'}
        </p>
      </div>
    );
  }
  if (missing) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-sm text-foreground-secondary">This tracker doesn’t exist or was deleted.</p>
        <Link href={`/workspaces/${workspaceId}/trackers`} className="text-sm font-medium text-primary hover:underline">All trackers</Link>
      </div>
    );
  }
  if (!type || !state || !views) {
    return (
      <div className="space-y-3 p-6" aria-busy="true">
        <Skeleton className="h-7 w-56" />
        <Skeleton className="h-8 w-full max-w-xl" />
        {Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}
      </div>
    );
  }

  const title = columnFor(type, type.title_field_key)!;
  const meta = page?.meta;
  const from = meta && meta.total ? (meta.page - 1) * meta.per_page + 1 : 0;
  const to = meta ? Math.min(meta.total, meta.page * meta.per_page) : 0;
  const selectedRows = rows.filter((r) => selected.has(r.id));
  const payload = { columns: state.columns, filters: completeRules(state.filters), sort: state.sort, search: state.q || null };

  return (
    <div className="flex h-full min-w-0 flex-col">
      {/* Header */}
      <div className="flex flex-shrink-0 flex-wrap items-center gap-3 border-b border-border px-4 py-3 sm:px-6">
        <Link href={`/workspaces/${workspaceId}/trackers`} className="text-sm text-foreground-tertiary hover:text-foreground" aria-label="All trackers">
          Trackers
        </Link>
        <span aria-hidden className="text-foreground-muted">/</span>
        <h1 className="flex min-w-0 items-center gap-2 text-lg font-semibold">
          <TrackerIcon name={type.icon} className="h-5 w-5 flex-shrink-0 text-primary" />
          <span className="truncate">{type.name}</span>
        </h1>
        {type.archived_at && <span className="rounded bg-muted px-1.5 py-0.5 text-xs font-medium text-foreground-secondary">Archived · read only</span>}
        <div className="ml-auto flex items-center gap-2">
          {editable && (
            <Link href={`/workspaces/${workspaceId}/trackers/${type.slug}/import`}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border px-2.5 text-sm font-medium text-foreground-secondary hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <Upload className="h-4 w-4" aria-hidden />Import
            </Link>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger disabled={exporting}
                                 className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border px-2.5 text-sm font-medium text-foreground-secondary hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <Download className="h-4 w-4" aria-hidden />Export<ChevronDown className="h-3.5 w-3.5" aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              <DropdownMenuItem onClick={() => void exportRows('csv', 'view')}>This view as CSV</DropdownMenuItem>
              <DropdownMenuItem onClick={() => void exportRows('csv', 'all')}>All rows as CSV</DropdownMenuItem>
              <DropdownMenuItem onClick={() => void exportRows('json', 'all')}>All rows as JSON</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          {canManage && (
            <Link href={`/workspaces/${workspaceId}/trackers/${type.slug}/settings`}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border px-2.5 text-sm font-medium text-foreground-secondary hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <Settings className="h-4 w-4" aria-hidden />Fields
            </Link>
          )}
        </div>
      </div>

      {/* Toolbar */}
      <div className="flex flex-shrink-0 flex-wrap items-center gap-2 border-b border-border px-4 py-2 sm:px-6" role="toolbar" aria-label="Table controls">
        <ViewSwitcher base={base} views={views} current={currentView} dirty={dirty} payload={payload}
                      onSelect={selectView}
                      onViewsChanged={(v, select) => { setViews(v); if (select !== undefined) selectView(select); }}
                      onReset={() => selectView(currentView)} />
        <div className="relative">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-muted" aria-hidden />
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} aria-label={`Search ${type.name}`}
                 placeholder="Search…" maxLength={200}
                 className="h-8 w-44 rounded-md border border-input bg-background pl-7 pr-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring sm:w-56" />
        </div>
        <FilterMenu type={type} filters={state.filters} onChange={(f) => setState({ filters: f })} />
        <SortMenu type={type} sort={state.sort} onChange={(s) => setState({ sort: s })} />
        {layout === 'table' && <ColumnsMenu type={type} columns={state.columns} onChange={(c) => setState({ columns: c }, { keepPage: true })} />}
        <select aria-label="Archived rows" value={state.archived}
                onChange={(e) => setState({ archived: e.target.value as Archived })}
                className="h-8 rounded-md border border-border bg-background px-2 text-sm text-foreground-secondary outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <option value="exclude">Active rows</option>
          <option value="only">Archived rows</option>
          <option value="include">All rows</option>
        </select>
        <div className="ml-auto flex items-center gap-1">
          {layout === 'table' && (
            <button type="button" aria-label={density === 'compact' ? 'Comfortable rows' : 'Compact rows'} aria-pressed={density === 'compact'}
                    onClick={() => { const d = density === 'compact' ? 'comfortable' : 'compact'; setDensity(d); localStorage.setItem(DENSITY_KEY, d); }}
                    className="flex h-8 w-8 items-center justify-center rounded-md border border-border text-foreground-secondary hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <Rows3 className="h-4 w-4" aria-hidden />
            </button>
          )}
          <button type="button" aria-label={layout === 'table' ? 'Show as cards' : 'Show as table'}
                  onClick={() => { const l = layout === 'table' ? 'cards' : 'table'; setLayoutPref(l); localStorage.setItem(LAYOUT_KEY, l); }}
                  className="flex h-8 w-8 items-center justify-center rounded-md border border-border text-foreground-secondary hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {layout === 'table' ? <LayoutList className="h-4 w-4" aria-hidden /> : <Table2 className="h-4 w-4" aria-hidden />}
          </button>
        </div>
      </div>

      {/* Bulk actions */}
      {selectedRows.length > 0 && editable && (
        <div className="flex flex-shrink-0 items-center gap-2 border-b border-border bg-primary-subtle/40 px-4 py-2 text-sm sm:px-6" role="region" aria-label="Selected rows">
          <span className="font-medium">{selectedRows.length} selected</span>
          {selectedRows.some((r) => !r.archived_at) && (
            <Button size="sm" variant="outline" className="h-7" onClick={() => void bulk('archive', selectedRows.filter((r) => !r.archived_at).map((r) => r.id))}>
              <Archive className="mr-1 h-3.5 w-3.5" aria-hidden />Archive
            </Button>
          )}
          {selectedRows.some((r) => r.archived_at) && (
            <Button size="sm" variant="outline" className="h-7" onClick={() => void bulk('restore', selectedRows.filter((r) => r.archived_at).map((r) => r.id))}>
              <ArchiveRestore className="mr-1 h-3.5 w-3.5" aria-hidden />Restore
            </Button>
          )}
          <button type="button" onClick={() => setSelected(new Set())} aria-label="Clear selection"
                  className="ml-auto flex h-7 w-7 items-center justify-center rounded hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>
      )}

      {/* Body */}
      <div className="relative min-h-0 flex-1 overflow-auto" aria-busy={loading}>
        {loading && <div className="absolute inset-x-0 top-0 z-40 h-0.5 animate-pulse bg-primary" aria-hidden />}
        {slow && !page && <p role="status" className="p-6 text-sm text-foreground-secondary">Waking the server… this can take up to 30 seconds after a quiet period.</p>}
        {loadError && (
          <div role="alert" className="m-4 flex items-center gap-3 rounded-md border border-destructive/40 bg-destructive-subtle px-3 py-2 text-sm">
            {loadError}
            <Button size="sm" variant="outline" className="h-7" onClick={() => setReloadTick((t) => t + 1)}>Retry</Button>
          </div>
        )}
        {!page && !loadError ? (
          <div className="space-y-2 p-4">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-9 w-full" />)}</div>
        ) : page && layout === 'table' ? (
          <RecordTable
            title={title}
            columns={visibleColumns}
            rows={rows}
            editable={editable && state.archived !== 'only'}
            onSave={(row, key, value) => saveCell(row, key, value)}
            onCreate={createRow}
            onOpen={openRow}
            sort={state.sort}
            onSortChange={(s) => setState({ sort: s })}
            onColumnsChange={(update: (c: ViewColumn[]) => ViewColumn[]) => setState({ columns: update(state.columns) }, { keepPage: true, replace: true })}
            selected={selected}
            onSelectedChange={setSelected}
            density={density}
            total={meta?.total ?? rows.length}
            offset={from ? from - 1 : 0}
            savingKeys={savingKeys}
            handle={tableRef}
          />
        ) : page ? (
          <CardList type={type} rows={rows} columns={visibleColumns.slice(0, 4)} onOpen={openRow} />
        ) : null}
        {page && rows.length === 0 && !loading && (
          <p className="px-6 py-10 text-center text-sm text-foreground-tertiary">
            {state.q || completeRules(state.filters).rules.length ? 'No rows match. Change the search or filters.' : state.archived === 'only' ? 'No archived rows.' : layout === 'cards' ? 'No rows yet.' : 'No rows yet. Type in the row below to add one.'}
          </p>
        )}
      </div>

      {/* Footer: count and pages */}
      {meta && (
        <div className="flex flex-shrink-0 items-center justify-between gap-3 border-t border-border px-4 py-2 text-sm text-foreground-secondary sm:px-6">
          <span aria-live="polite">{meta.total === 0 ? 'No rows' : `${from}–${to} of ${meta.total} row${meta.total === 1 ? '' : 's'}`}</span>
          {meta.last_page > 1 && (
            <nav className="flex items-center gap-1" aria-label="Pages">
              <Button size="sm" variant="outline" className="h-7" disabled={meta.page <= 1}
                      onClick={() => setState({ page: meta.page - 1 })} aria-label="Previous page">
                <ChevronLeft className="h-4 w-4" aria-hidden />
              </Button>
              <span>Page {meta.page} of {meta.last_page}</span>
              <Button size="sm" variant="outline" className="h-7" disabled={meta.page >= meta.last_page}
                      onClick={() => setState({ page: meta.page + 1 })} aria-label="Next page">
                <ChevronRight className="h-4 w-4" aria-hidden />
              </Button>
            </nav>
          )}
        </div>
      )}

      {openId && (
        <RecordDrawer workspaceId={workspaceId} type={type} recordId={openId} editable={editable}
                      focusField={focusField} memberNames={names}
                      onClose={closeRow}
                      onChanged={(r) => { replaceRow(r); if (r.archived_at !== rows.find((x) => x.id === r.id)?.archived_at) countsChanged(); }}
                      onDuplicated={(r) => { setReloadTick((t) => t + 1); countsChanged(); openRow(r); }} />
      )}
    </div>
  );
}

/** Phones: each row as a card with its title and first few columns; tapping opens the drawer. */
function CardList({ type, rows, columns, onOpen }: {
  type: RecordType; rows: TrackerRecord[]; columns: ReturnType<typeof columnFor>[]; onOpen: (r: TrackerRecord) => void;
}) {
  return (
    <ul className="space-y-2 p-3" aria-label={`${type.name} rows`}>
      {rows.map((r) => (
        <li key={r.id}>
          <button type="button" onClick={() => onOpen(r)}
                  className={cn('w-full rounded-lg border border-border bg-card p-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', r.archived_at && 'opacity-70')}>
            <span className="block truncate font-medium">{r.title}</span>
            <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
              {columns.map((c) => c && (
                <div key={c.key} className="contents">
                  <dt className="text-xs text-foreground-tertiary">{c.label}</dt>
                  <dd className="min-w-0">
                    {c.key.startsWith('_')
                      ? <span className="text-foreground-secondary">{new Date(c.key === '_created_at' ? r.created_at : r.updated_at).toLocaleDateString()}</span>
                      : r.values[c.key] === undefined ? <span className="text-foreground-muted">—</span>
                        : <FieldValue field={c.field} type={c.type} value={r.values[c.key]} className="block truncate" />}
                  </dd>
                </div>
              ))}
            </dl>
          </button>
        </li>
      ))}
    </ul>
  );
}
