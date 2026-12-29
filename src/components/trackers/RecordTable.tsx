'use client';

import { useCallback, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Ref } from 'react';
import { flushSync } from 'react-dom';
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, EyeOff, GripVertical, Loader2, Maximize2, Plus } from 'lucide-react';
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, horizontalListSortingStrategy, useSortable, arrayMove } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { toast } from 'sonner';

import { cn } from '@/lib/utils';
import { sortable, type Column } from '@/lib/records';
import type { SortKey, TrackerRecord, ViewColumn } from '@/types/records';
import { Checkbox } from '@/components/ui/checkbox';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { FieldValue } from '@/components/fields/FieldValue';
import { DraftError, FieldInput, fromDraft, toDraft, type Draft } from '@/components/fields/FieldInput';
import type { FieldValue as Value } from '@/types/records';

export const MIN_WIDTH = 80;
export const MAX_WIDTH = 600;
const DEFAULT_WIDTH = 180;
const TITLE_WIDTH = 240;

export type Density = 'comfortable' | 'compact';

interface Props {
  title: Column;
  columns: (Column & { width?: number })[];
  rows: TrackerRecord[];
  editable: boolean;
  /** Persisted value change; resolves when saved (the parent updates rows optimistically). */
  onSave: (row: TrackerRecord, key: string, value: Value) => Promise<void>;
  onCreate: (title: string) => Promise<TrackerRecord | null>;
  onOpen: (row: TrackerRecord, fieldKey?: string) => void;
  sort: SortKey[];
  onSortChange: (sort: SortKey[]) => void;
  onColumnsChange: (update: (cols: ViewColumn[]) => ViewColumn[]) => void;
  selected: Set<string>;
  onSelectedChange: (s: Set<string>) => void;
  density: Density;
  /** For aria-rowcount / aria-rowindex across pages. */
  total: number;
  offset: number;
  savingKeys: Set<string>;
  /** Lets the page return focus to a row (e.g. after the drawer closes). */
  handle?: Ref<RecordTableHandle>;
}

export interface RecordTableHandle {
  focusRow: (rowId: string, key?: string) => void;
}

type Pos = { r: number; c: number };
type Editing = { r: number; c: number; draft: Draft; initial: Draft; typed?: boolean };

const TEXT_LIKE = new Set(['text', 'url', 'email', 'number', 'date']);

export function RecordTable(props: Props) {
  const { title, columns, rows, editable, onSave, onCreate, onOpen, sort, onSortChange, onColumnsChange,
    selected, onSelectedChange, density, total, offset, savingKeys, handle } = props;

  // Grid columns: 0 = row select, 1 = title, 2.. = fields. Grid rows: data rows, then "+ New".
  const cols = useMemo(() => [title, ...columns], [title, columns]);
  const rowCount = rows.length + (editable ? 1 : 0);
  const [rawActive, setActive] = useState<Pos>({ r: 0, c: 1 });
  // Keep the active cell inside the grid when rows or columns change.
  const active: Pos = {
    r: Math.min(rawActive.r, Math.max(0, rowCount - 1)),
    c: editable && rawActive.r >= rows.length ? 1 : Math.min(rawActive.c, cols.length),
  };
  const [editing, setEditing] = useState<Editing | null>(null);
  const [newTitle, setNewTitle] = useState('');
  const [creating, setCreating] = useState(false);
  const cellRefs = useRef(new Map<string, HTMLElement>());
  const wantFocus = useRef(false);
  const [announce, setAnnounce] = useState('');

  const cellKey = (r: number, c: number) => `${r}:${c}`;
  const focusCell = useCallback((pos: Pos) => {
    setActive(pos);
    wantFocus.current = true;
  }, []);

  useLayoutEffect(() => {
    if (!wantFocus.current || editing) return;
    wantFocus.current = false;
    cellRefs.current.get(cellKey(active.r, active.c))?.focus();
  });

  useImperativeHandle(handle, () => ({
    focusRow: (rowId, key) => {
      const r = rows.findIndex((x) => x.id === rowId);
      if (r < 0) return;
      const c = key ? Math.max(1, cols.findIndex((x) => x.key === key) + 1) : 1;
      focusCell({ r, c });
    },
  }), [rows, cols, focusCell]);

  const isNewRow = (r: number) => editable && r === rows.length;
  const colAt = (c: number) => (c >= 1 ? cols[c - 1] : undefined);
  const valueOf = (row: TrackerRecord, col: Column): Value | undefined =>
    col.key === title.key ? row.values[title.key] ?? row.title : row.values[col.key];

  const move = (pos: Pos, dr: number, dc: number): Pos => {
    let { r, c } = pos;
    r = Math.max(0, Math.min(rowCount - 1, r + dr));
    c = Math.max(0, Math.min(cols.length, c + dc));
    if (isNewRow(r)) c = 1; // the new row has only its title cell
    return { r, c };
  };

  const canEditCell = (c: number) => {
    const col = colAt(c);
    return editable && !!col && !col.key.startsWith('_');
  };

  const startEdit = (pos: Pos, typedChar?: string) => {
    const col = colAt(pos.c);
    if (!col) return;
    if (isNewRow(pos.r)) {
      cellRefs.current.get(cellKey(pos.r, 1))?.querySelector('input')?.focus();
      if (typedChar) setNewTitle((t) => t + typedChar);
      return;
    }
    const row = rows[pos.r];
    if (!canEditCell(pos.c)) {
      if (col.key.startsWith('_')) setAnnounce(`${col.label} is set automatically.`);
      return;
    }
    if (col.type === 'long_text') {
      onOpen(row, col.key);
      return;
    }
    if (col.type === 'checkbox') {
      void save(row, col, !valueOf(row, col));
      return;
    }
    const initial = toDraft(col.type, col.field, valueOf(row, col));
    const draft = typedChar && TEXT_LIKE.has(col.type) ? typedChar : initial;
    if (!typedChar) {
      setEditing({ ...pos, draft, initial, typed: false });
      return;
    }
    // Typing starts the editor: mount and focus it now, so the next keystrokes land in it.
    flushSync(() => setEditing({ ...pos, draft, initial, typed: true }));
    const input = cellRefs.current.get(cellKey(pos.r, pos.c))?.querySelector('input');
    if (input) {
      input.focus();
      const end = input.value.length;
      try { input.setSelectionRange(end, end); } catch { /* date and number inputs have no caret API */ }
    }
  };

  const save = async (row: TrackerRecord, col: Column, value: Value) => {
    try {
      await onSave(row, col.key, value);
      setAnnounce(`Saved ${col.label}.`);
    } catch {
      setAnnounce(`Couldn't save ${col.label}.`);
    }
  };

  /** Close the editor, saving if the value changed, then move. */
  const commit = (dr: number, dc: number, draftOverride?: Draft) => {
    if (!editing) return;
    const col = colAt(editing.c)!;
    const row = rows[editing.r];
    const draft = draftOverride !== undefined ? draftOverride : editing.draft;
    let value: Value;
    try {
      value = fromDraft(col.type, draft);
    } catch (e) {
      if (e instanceof DraftError) { toast.error(e.message); setAnnounce(e.message); return; }
      throw e;
    }
    const before = fromDraftSafe(col.type, editing.initial);
    setEditing(null);
    if (JSON.stringify(value) !== JSON.stringify(before)) void save(row, col, value);
    focusCell(move(editing, dr, dc));
  };

  const cancel = () => {
    if (!editing) return;
    setEditing(null);
    focusCell({ r: editing.r, c: editing.c });
  };

  const toggleRow = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id); else next.add(id);
    onSelectedChange(next);
  };

  const onCellKeyDown = (e: ReactKeyboardEvent, pos: Pos) => {
    if (editing) return;
    const key = e.key;
    const nav: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    if (nav[key]) {
      e.preventDefault();
      focusCell(move(pos, ...nav[key]));
      return;
    }
    if (key === 'Home') { e.preventDefault(); focusCell({ r: e.ctrlKey ? 0 : pos.r, c: isNewRow(pos.r) ? 1 : 0 }); return; }
    if (key === 'End') { e.preventDefault(); focusCell({ r: e.ctrlKey ? rowCount - 1 : pos.r, c: isNewRow(pos.r) ? 1 : cols.length }); return; }
    if (key === 'PageDown') { e.preventDefault(); focusCell(move(pos, 10, 0)); return; }
    if (key === 'PageUp') { e.preventDefault(); focusCell(move(pos, -10, 0)); return; }
    if (pos.c === 0) {
      if ((key === ' ' || key === 'Enter') && !isNewRow(pos.r)) { e.preventDefault(); toggleRow(rows[pos.r].id); }
      return;
    }
    if (key === 'Enter' && e.shiftKey && !isNewRow(pos.r)) { e.preventDefault(); onOpen(rows[pos.r]); return; }
    if (key === 'Enter' || key === 'F2') { e.preventDefault(); startEdit(pos); return; }
    const col = colAt(pos.c);
    if (key === ' ' && col?.type === 'checkbox' && !isNewRow(pos.r)) { e.preventDefault(); startEdit(pos); return; }
    if ((key === 'Delete' || key === 'Backspace') && !isNewRow(pos.r) && canEditCell(pos.c) && col && col.key !== title.key) {
      e.preventDefault();
      if (valueOf(rows[pos.r], col) !== undefined) void save(rows[pos.r], col, col.type === 'checkbox' ? false : null);
      return;
    }
    if (key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && (isNewRow(pos.r) || (col && (TEXT_LIKE.has(col.type) || col.type === 'select' || col.type === 'multi_select')))) {
      e.preventDefault();
      startEdit(pos, col && (col.type === 'select' || col.type === 'multi_select') ? undefined : key);
    }
  };

  const editorKeyDown = (e: ReactKeyboardEvent) => {
    if (!editing) return;
    const col = colAt(editing.c)!;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel(); return; }
    if (e.key === 'Tab') { e.preventDefault(); commit(0, e.shiftKey ? -1 : 1); return; }
    // Enter in single-line inputs commits through onCommit; selects commit on pick.
    if (e.key === 'Enter' && col.type === 'multi_select' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); commit(1, 0); }
  };

  const createRow = async () => {
    const text = newTitle.trim();
    if (!text || creating) return;
    setCreating(true);
    const created = await onCreate(text);
    setCreating(false);
    if (created) {
      setNewTitle('');
      setAnnounce(`Added ${text}.`);
      // Keep entering rows: the new-row cell has moved down one and stays the active cell.
      setActive({ r: rows.length + 1, c: 1 });
      requestAnimationFrame(() => cellRefs.current.get(cellKey(rows.length + 1, 1))?.querySelector('input')?.focus());
    }
  };

  /* ── Columns: sort, move, hide, resize, drag ─────────────────────────── */

  const sortDir = (key: string) => sort.find((s) => s.field === key)?.dir;
  const setSort = (key: string, dir: 'asc' | 'desc' | null) => {
    const rest = sort.filter((s) => s.field !== key);
    onSortChange(dir ? [{ field: key, dir }, ...rest].slice(0, 3) : rest);
  };
  const moveColumn = (key: string, delta: number) => onColumnsChange((all) => {
    const visible = all.filter((c) => !c.hidden).map((c) => c.key);
    const i = visible.indexOf(key);
    const j = i + delta;
    if (i < 0 || j < 0 || j >= visible.length) return all;
    const target = visible[j];
    const from = all.findIndex((c) => c.key === key);
    const to = all.findIndex((c) => c.key === target);
    return arrayMove(all, from, to);
  });
  const hideColumn = (key: string) => onColumnsChange((all) => all.map((c) => (c.key === key ? { ...c, hidden: true } : c)));
  const resizeColumn = (key: string, width: number) => onColumnsChange((all) =>
    all.map((c) => (c.key === key ? { ...c, width: Math.round(Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, width))) } : c)));

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor),
  );
  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    onColumnsChange((all) => arrayMove(all, all.findIndex((c) => c.key === e.active.id), all.findIndex((c) => c.key === e.over!.id)));
  };

  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const cellPad = density === 'compact' ? 'h-8 px-2 py-1' : 'h-11 px-3 py-2';

  const renderCell = (row: TrackerRecord, r: number, c: number) => {
    const col = colAt(c)!;
    const isActive = active.r === r && active.c === c;
    const isEditing = editing?.r === r && editing.c === c;
    const saving = savingKeys.has(`${row.id}:${col.key}`);
    const isTitle = c === 1;
    const value = col.key === '_created_at' ? row.created_at : col.key === '_updated_at' ? row.updated_at : valueOf(row, col);
    return (
      <td
        key={col.key}
        ref={(el) => { if (el) cellRefs.current.set(cellKey(r, c), el); else cellRefs.current.delete(cellKey(r, c)); }}
        tabIndex={isActive && !editing ? 0 : -1}
        aria-selected={isActive || undefined}
        aria-readonly={!canEditCell(c) || undefined}
        onFocus={() => { if (!isActive) setActive({ r, c }); }}
        onClick={() => { if (!isEditing) { setActive({ r, c }); if (col.type === 'checkbox' && canEditCell(c)) startEdit({ r, c }); } }}
        onDoubleClick={() => startEdit({ r, c })}
        onKeyDown={(e) => onCellKeyDown(e, { r, c })}
        className={cn(
          'relative border-b border-r border-border align-middle outline-none',
          cellPad,
          isTitle && 'sticky left-10 z-10 bg-background font-medium',
          isActive && 'ring-2 ring-inset ring-primary',
          isEditing && 'p-0',
        )}
      >
        {isEditing ? (
          <div className={cn('absolute left-0 top-0 z-30 min-w-full', (col.type === 'select' || col.type === 'multi_select' || col.type.startsWith('money') || col.type === 'date') && 'min-w-72')}
               onKeyDown={editorKeyDown}>
            <div className="bg-background shadow-lg ring-2 ring-primary">
              <FieldInput
                type={col.type}
                field={col.field}
                value={editing.draft}
                variant="cell"
                label={`${col.label} for ${row.title}`}
                autoFocus
                onChange={(d) => setEditing((ed) => (ed ? { ...ed, draft: d } : ed))}
                onCommit={(d) => commit(1, 0, d)}
              />
            </div>
          </div>
        ) : (
          <div className="flex min-w-0 items-center gap-1.5">
            <div className="min-w-0 flex-1 overflow-hidden">
              {col.key.startsWith('_') && col.key !== '_title'
                ? <span className="text-foreground-secondary tabular-nums">{new Date(String(value)).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</span>
                : <FieldValue field={col.field} type={col.type} value={value} className="block truncate" />}
            </div>
            {saving && <Loader2 className="h-3.5 w-3.5 flex-shrink-0 animate-spin text-foreground-muted" aria-label="Saving" />}
            {isTitle && (
              <button type="button" tabIndex={-1} onClick={(e) => { e.stopPropagation(); onOpen(row); }}
                      aria-label={`Open ${row.title}`}
                      className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded text-foreground-muted opacity-0 transition-opacity hover:bg-accent hover:text-foreground group-hover/row:opacity-100 focus-visible:opacity-100">
                <Maximize2 className="h-3.5 w-3.5" aria-hidden />
              </button>
            )}
          </div>
        )}
      </td>
    );
  };

  return (
    <>
      <div className="sr-only" aria-live="polite" aria-atomic>{announce}</div>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <table
          role="grid"
          aria-label={`${title.label} table`}
          aria-rowcount={total + 1 + (editable ? 1 : 0)}
          aria-colcount={cols.length + 1}
          className="w-max min-w-full table-fixed border-separate border-spacing-0 text-sm"
        >
          <colgroup>
            <col style={{ width: 40 }} />
            <col style={{ width: TITLE_WIDTH }} />
            {columns.map((c) => <col key={c.key} style={{ width: c.width ?? DEFAULT_WIDTH }} />)}
          </colgroup>
          <thead className="sticky top-0 z-20 bg-muted">
            <tr aria-rowindex={1}>
              <th scope="col" className="sticky left-0 z-30 border-b border-r border-border bg-muted px-2">
                <Checkbox aria-label="Select all rows on this page" checked={allSelected}
                          indeterminate={!allSelected && rows.some((r) => selected.has(r.id))}
                          onCheckedChange={(v) => onSelectedChange(v ? new Set(rows.map((r) => r.id)) : new Set())} />
              </th>
              <HeaderCell col={title} sticky dir={sortDir(title.key === '_title' ? '_title' : title.key)}
                          onSort={(d) => setSort(title.key, d)} />
              <SortableContext items={columns.map((c) => c.key)} strategy={horizontalListSortingStrategy}>
                {columns.map((col, i) => (
                  <SortableHeader key={col.key} col={col} dir={sortDir(col.key)}
                                  first={i === 0} last={i === columns.length - 1}
                                  onSort={(d) => setSort(col.key, d)}
                                  onMove={(d) => moveColumn(col.key, d)}
                                  onHide={() => hideColumn(col.key)}
                                  onResize={(w) => resizeColumn(col.key, w)} />
                ))}
              </SortableContext>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, r) => (
              <tr key={row.id} aria-rowindex={offset + r + 2}
                  className={cn('group/row hover:bg-accent/40', selected.has(row.id) && 'bg-primary-subtle/40', row.archived_at && 'text-foreground-tertiary')}>
                <td
                  ref={(el) => { if (el) cellRefs.current.set(cellKey(r, 0), el); else cellRefs.current.delete(cellKey(r, 0)); }}
                  tabIndex={active.r === r && active.c === 0 && !editing ? 0 : -1}
                  onFocus={() => setActive({ r, c: 0 })}
                  onKeyDown={(e) => onCellKeyDown(e, { r, c: 0 })}
                  className={cn('sticky left-0 z-10 border-b border-r border-border bg-background px-2 outline-none', active.r === r && active.c === 0 && 'ring-2 ring-inset ring-primary')}
                >
                  <Checkbox tabIndex={-1} aria-label={`Select ${row.title}`} checked={selected.has(row.id)} onCheckedChange={() => toggleRow(row.id)} />
                </td>
                {cols.map((_, i) => renderCell(row, r, i + 1))}
              </tr>
            ))}
            {editable && (
              <tr aria-rowindex={total + 2}>
                <td className="sticky left-0 z-10 border-b border-r border-border bg-background px-2 text-foreground-muted">
                  <Plus className="h-4 w-4" aria-hidden />
                </td>
                <td
                  ref={(el) => { if (el) cellRefs.current.set(cellKey(rows.length, 1), el); else cellRefs.current.delete(cellKey(rows.length, 1)); }}
                  tabIndex={-1}
                  onFocus={() => setActive({ r: rows.length, c: 1 })}
                  className={cn('sticky left-10 z-10 border-b border-r border-border bg-background p-0')}
                >
                  <input
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    tabIndex={active.r === rows.length && !editing ? 0 : -1}
                    onFocus={() => setActive({ r: rows.length, c: 1 })}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') { e.preventDefault(); void createRow(); }
                      else if (e.key === 'Escape') { setNewTitle(''); }
                      else if (e.key === 'ArrowUp' && rows.length) { e.preventDefault(); focusCell({ r: rows.length - 1, c: 1 }); }
                    }}
                    placeholder={creating ? 'Adding…' : `+ New ${title.label.toLowerCase()}`}
                    aria-label={`New row: ${title.label}`}
                    readOnly={creating}
                    aria-busy={creating || undefined}
                    className={cn('w-full bg-transparent outline-none placeholder:text-foreground-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary', cellPad)}
                  />
                </td>
                <td colSpan={columns.length} className="border-b border-border" />
              </tr>
            )}
          </tbody>
        </table>
      </DndContext>
    </>
  );
}

function fromDraftSafe(type: Column['type'], d: Draft): Value {
  try { return fromDraft(type, d); } catch { return null; }
}

/* ── Header cells ──────────────────────────────────────────────────────── */

function SortIcon({ dir }: { dir?: 'asc' | 'desc' }) {
  if (dir === 'asc') return <ArrowUp className="h-3.5 w-3.5" aria-hidden />;
  if (dir === 'desc') return <ArrowDown className="h-3.5 w-3.5" aria-hidden />;
  return null;
}

function HeaderMenu({ col, dir, onSort, onMove, onHide, first, last }: {
  col: Column; dir?: 'asc' | 'desc'; onSort: (d: 'asc' | 'desc' | null) => void;
  onMove?: (d: number) => void; onHide?: () => void; first?: boolean; last?: boolean;
}) {
  const canSort = col.key.startsWith('_') || sortable(col.type);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="flex min-w-0 flex-1 items-center gap-1 rounded px-1 py-1 text-left text-xs font-semibold text-foreground-secondary outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        aria-label={`${col.label} column options${dir ? `, sorted ${dir === 'asc' ? 'ascending' : 'descending'}` : ''}`}
      >
        <span className="truncate">{col.label}</span>
        <SortIcon dir={dir} />
        <ChevronDown className="ml-auto h-3 w-3 flex-shrink-0 opacity-60" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-48">
        {canSort ? (
          <>
            <DropdownMenuItem onClick={() => onSort('asc')}><ArrowUp className="h-4 w-4" />Sort ascending</DropdownMenuItem>
            <DropdownMenuItem onClick={() => onSort('desc')}><ArrowDown className="h-4 w-4" />Sort descending</DropdownMenuItem>
            {dir && <DropdownMenuItem onClick={() => onSort(null)}>Remove sort</DropdownMenuItem>}
          </>
        ) : (
          <DropdownMenuItem disabled>Can’t sort {col.type === 'long_text' ? 'long text' : 'multi select'}</DropdownMenuItem>
        )}
        {onMove && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem disabled={first} onClick={() => onMove(-1)}>Move left</DropdownMenuItem>
            <DropdownMenuItem disabled={last} onClick={() => onMove(1)}>Move right</DropdownMenuItem>
          </>
        )}
        {onHide && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={onHide}><EyeOff className="h-4 w-4" />Hide column</DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ariaSort(dir?: 'asc' | 'desc') {
  return dir === 'asc' ? 'ascending' : dir === 'desc' ? 'descending' : 'none';
}

function HeaderCell({ col, dir, onSort, sticky }: { col: Column; dir?: 'asc' | 'desc'; onSort: (d: 'asc' | 'desc' | null) => void; sticky?: boolean }) {
  return (
    <th scope="col" aria-sort={ariaSort(dir)}
        className={cn('border-b border-r border-border bg-muted px-2 py-1.5 text-left font-normal', sticky && 'sticky left-10 z-30')}>
      <div className="flex items-center"><HeaderMenu col={col} dir={dir} onSort={onSort} /></div>
    </th>
  );
}

function SortableHeader({ col, dir, onSort, onMove, onHide, onResize, first, last }: {
  col: Column & { width?: number }; dir?: 'asc' | 'desc'; first: boolean; last: boolean;
  onSort: (d: 'asc' | 'desc' | null) => void; onMove: (d: number) => void; onHide: () => void; onResize: (w: number) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: col.key });
  const width = col.width ?? DEFAULT_WIDTH;
  const startX = useRef(0);
  const startW = useRef(width);

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    startX.current = e.clientX;
    startW.current = width;
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const onMoveEv = (ev: PointerEvent) => onResize(startW.current + ev.clientX - startX.current);
    const onUp = () => { el.removeEventListener('pointermove', onMoveEv); el.removeEventListener('pointerup', onUp); };
    el.addEventListener('pointermove', onMoveEv);
    el.addEventListener('pointerup', onUp);
  };

  return (
    <th ref={setNodeRef} scope="col" aria-sort={ariaSort(dir)}
        style={{ transform: CSS.Translate.toString(transform), transition }}
        className={cn('relative border-b border-r border-border bg-muted px-1 py-1.5 text-left font-normal', isDragging && 'z-40 opacity-80 shadow')}>
      <div className="flex items-center gap-0.5">
        {/* Pointer only: keyboard users move columns with Move left / Move right in the column menu. */}
        <button type="button" {...attributes} {...listeners} tabIndex={-1} aria-hidden
                aria-label={`Drag to reorder ${col.label}`} aria-roledescription="draggable column"
                className="flex h-6 w-4 flex-shrink-0 cursor-grab items-center justify-center rounded text-foreground-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <GripVertical className="h-3.5 w-3.5" aria-hidden />
        </button>
        <HeaderMenu col={col} dir={dir} onSort={onSort} onMove={onMove} onHide={onHide} first={first} last={last} />
      </div>
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={`Resize ${col.label}`}
        aria-valuenow={width}
        aria-valuemin={MIN_WIDTH}
        aria-valuemax={MAX_WIDTH}
        tabIndex={0}
        onPointerDown={onPointerDown}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') { e.preventDefault(); onResize(width - 20); }
          if (e.key === 'ArrowRight') { e.preventDefault(); onResize(width + 20); }
        }}
        className="absolute right-0 top-0 z-10 h-full w-2 cursor-col-resize touch-none hover:bg-primary/40 focus-visible:bg-primary/60 focus-visible:outline-none"
      />
    </th>
  );
}
