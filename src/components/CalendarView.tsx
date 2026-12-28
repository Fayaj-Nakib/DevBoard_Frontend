'use client';

import { useEffect, useMemo, useState } from 'react';
import api from '@/lib/api';
import type { CalendarTask } from '@/types';

interface Props {
  workspaceId: string;
  projectId: string;
  currentUserId?: string;
  onTaskClick: (taskId: string) => void;
  onCreateWithDate?: (date: string) => void;
}

function daysInMonth(year: number, month: number): number {
  return new Date(year, month + 1, 0).getDate();
}
function firstDayOfWeek(year: number, month: number): number {
  return new Date(year, month, 1).getDay();
}
function ymd(year: number, month: number, day: number): string {
  return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

const MONTH_NAMES = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const DAY_NAMES = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];

const PRIORITY_DOT: Record<string, string> = {
  high:   'bg-red-400',
  medium: 'bg-yellow-400',
  low:    'bg-blue-300',
};

export default function CalendarView({ workspaceId, projectId, currentUserId, onTaskClick, onCreateWithDate }: Props) {
  const today = new Date();
  const todayStr = ymd(today.getFullYear(), today.getMonth(), today.getDate());
  const [year, setYear] = useState(today.getFullYear());
  const [month, setMonth] = useState(today.getMonth());
  const [myTasksOnly, setMyTasksOnly] = useState(false);
  const [version, setVersion] = useState(0);
  const [expanded, setExpanded] = useState<string | null>(null);
  // Result of the last finished request, tagged with what it was for. Loading is derived:
  // the shown month/refresh differs from the last result (no setState inside the effect body).
  const requestKey = `${workspaceId}/${projectId}/${year}-${month}/${version}`;
  const [result, setResult] = useState<{ key: string; tasks: CalendarTask[]; error: boolean } | null>(null);
  const loading = result?.key !== requestKey;
  const error = !loading && !!result?.error;
  const tasks = useMemo(() => (loading ? [] : (result?.tasks ?? [])), [loading, result]);

  const fetchCalendar = () => setVersion((v) => v + 1);

  useEffect(() => {
    let cancelled = false;
    const monthStr = `${year}-${String(month + 1).padStart(2, '0')}`;
    api
      // The API returns { month, tasks }; older builds returned a bare array.
      .get<{ month: string; tasks: CalendarTask[] } | CalendarTask[]>(
        `/workspaces/${workspaceId}/projects/${projectId}/calendar`,
        { params: { month: monthStr } },
      )
      .then((r) => {
        if (cancelled) return;
        const data = r.data;
        setResult({ key: requestKey, tasks: Array.isArray(data) ? data : (data?.tasks ?? []), error: false });
      })
      .catch(() => { if (!cancelled) setResult({ key: requestKey, tasks: [], error: true }); });
    return () => { cancelled = true; };
  }, [workspaceId, projectId, year, month, version, requestKey]);

  const filtered = useMemo(() => {
    if (!myTasksOnly || !currentUserId) return tasks;
    return tasks.filter((t) => t.assignees.some((a) => a.id === currentUserId));
  }, [tasks, myTasksOnly, currentUserId]);

  // Build map: date-string → tasks
  const tasksByDate = useMemo(() => {
    const map: Record<string, CalendarTask[]> = {};
    filtered.forEach((task) => {
      const dates = new Set<string>();
      if (task.due_date) dates.add(task.due_date);
      if (task.started_at) dates.add(task.started_at);
      dates.forEach((d) => {
        if (!map[d]) map[d] = [];
        map[d].push(task);
      });
    });
    return map;
  }, [filtered]);

  const prevMonth = () => {
    if (month === 0) { setYear(y => y - 1); setMonth(11); }
    else setMonth(m => m - 1);
  };
  const nextMonth = () => {
    if (month === 11) { setYear(y => y + 1); setMonth(0); }
    else setMonth(m => m + 1);
  };
  const goToday = () => {
    setYear(today.getFullYear());
    setMonth(today.getMonth());
  };

  const totalDays = daysInMonth(year, month);
  const startDow = firstDayOfWeek(year, month);

  // Build grid cells: leading blanks + actual days
  const cells: { day: number | null }[] = [];
  for (let i = 0; i < startDow; i++) cells.push({ day: null });
  for (let d = 1; d <= totalDays; d++) cells.push({ day: d });
  // Pad to full weeks
  while (cells.length % 7 !== 0) cells.push({ day: null });

  const monthTaskCount = filtered.length;

  return (
    <div>
      {/* Toolbar */}
      <div className="flex items-center gap-3 mb-4 flex-wrap">
        <button type="button" onClick={prevMonth} aria-label="Previous month"
          className="p-1.5 rounded-lg hover:bg-muted text-foreground-secondary">‹</button>
        <h2 className="text-sm font-semibold text-foreground min-w-[120px] text-center" aria-live="polite">
          {MONTH_NAMES[month]} {year}
        </h2>
        <button type="button" onClick={nextMonth} aria-label="Next month"
          className="p-1.5 rounded-lg hover:bg-muted text-foreground-secondary">›</button>
        <button
          type="button"
          onClick={goToday}
          className="text-xs px-3 py-1 rounded-lg border border-border text-foreground-secondary hover:bg-muted ml-1"
        >
          Today
        </button>
        {!loading && !error && (
          <span className="text-xs text-foreground-tertiary">{monthTaskCount} task{monthTaskCount === 1 ? '' : 's'}</span>
        )}
        <div className="ml-auto flex items-center gap-2">
          {currentUserId && (
            <label className="flex items-center gap-1.5 text-xs text-foreground-secondary cursor-pointer select-none">
              <input
                type="checkbox"
                checked={myTasksOnly}
                onChange={(e) => setMyTasksOnly(e.target.checked)}
                className="rounded"
              />
              My tasks only
            </label>
          )}
          <button
            type="button"
            onClick={fetchCalendar}
            className="text-xs text-foreground-tertiary hover:text-foreground"
          >
            ↻ Refresh
          </button>
        </div>
      </div>

      {/* Grid (scrolls horizontally on narrow screens instead of overflowing the page) */}
      <div className="border border-border rounded-xl overflow-x-auto bg-card">
        <div className="min-w-[640px]">
        {/* Day-of-week header */}
        <div className="grid grid-cols-7 border-b border-border">
          {DAY_NAMES.map((d) => (
            <div key={d} className="py-2 text-center text-xs font-semibold text-foreground-tertiary uppercase">
              {d}
            </div>
          ))}
        </div>

        {loading ? (
          <div className="flex items-center justify-center h-48" role="status">
            <p className="text-foreground-tertiary text-sm">Loading…</p>
          </div>
        ) : error ? (
          <div className="flex flex-col items-center justify-center gap-2 h-48" role="alert">
            <p className="text-sm text-foreground-secondary">Couldn&apos;t load the calendar.</p>
            <button type="button" onClick={fetchCalendar}
              className="text-xs px-3 py-1 rounded-lg border border-border hover:bg-muted">Retry</button>
          </div>
        ) : (
          <div className="grid grid-cols-7">
            {cells.map((cell, idx) => {
              const dateStr = cell.day ? ymd(year, month, cell.day) : '';
              const dayTasks = dateStr ? (tasksByDate[dateStr] ?? []) : [];
              const isToday = dateStr === todayStr;
              const isExpanded = expanded === dateStr;
              const visible = isExpanded ? dayTasks : dayTasks.slice(0, 3);
              const create = () => { if (cell.day && onCreateWithDate) onCreateWithDate(dateStr); };

              return (
                <div
                  key={idx}
                  // Mouse users can click anywhere in the cell; keyboard and screen-reader
                  // users get the day-number button below (no nested interactive roles).
                  onClick={create}
                  className={`min-h-[90px] p-1.5 border-r border-b border-border relative
                    ${cell.day ? (onCreateWithDate ? 'cursor-pointer hover:bg-muted/60' : '') : 'bg-muted/30'}
                    ${idx % 7 === 6 ? 'border-r-0' : ''}
                  `}
                >
                  {cell.day && (
                    <>
                      {onCreateWithDate ? (
                        <button
                          type="button"
                          suppressHydrationWarning
                          onClick={(e) => { e.stopPropagation(); create(); }}
                          aria-label={`${MONTH_NAMES[month]} ${cell.day}, ${dayTasks.length} task${dayTasks.length === 1 ? '' : 's'}. Add task`}
                          className={`text-xs font-medium mb-1 w-6 h-6 flex items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-ring ${
                            isToday ? 'bg-primary text-primary-foreground' : 'text-foreground-secondary hover:bg-accent'
                          }`}
                        >
                          {cell.day}
                        </button>
                      ) : (
                        <div
                          suppressHydrationWarning
                          className={`text-xs font-medium mb-1 w-6 h-6 flex items-center justify-center rounded-full ${
                            isToday ? 'bg-primary text-primary-foreground' : 'text-foreground-secondary'
                          }`}
                        >
                          {cell.day}
                        </div>
                      )}
                      <div className="space-y-0.5">
                        {visible.map((task) => (
                          <button
                            key={task.id}
                            type="button"
                            onClick={(e) => { e.stopPropagation(); onTaskClick(task.id); }}
                            title={task.title}
                            className={`w-full text-left rounded px-1.5 py-0.5 text-xs truncate flex items-center gap-1 bg-muted hover:bg-accent ${task.status === 'done' ? 'opacity-60 line-through' : ''}`}
                            style={task.project_status?.color ? { boxShadow: `inset 2px 0 0 ${task.project_status.color}` } : undefined}
                          >
                            <span
                              aria-hidden
                              className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${PRIORITY_DOT[task.priority] ?? 'bg-muted-foreground'}`}
                            />
                            <span className="truncate text-foreground">{task.title}</span>
                          </button>
                        ))}
                        {dayTasks.length > 3 && (
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); setExpanded(isExpanded ? null : dateStr); }}
                            className="text-xs text-foreground-tertiary hover:text-foreground pl-1"
                            aria-expanded={isExpanded}
                          >
                            {isExpanded ? 'Show less' : `+${dayTasks.length - 3} more`}
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}
        </div>
      </div>
    </div>
  );
}
