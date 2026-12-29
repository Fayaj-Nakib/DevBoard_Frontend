'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { format, isToday, isTomorrow, parseISO } from 'date-fns';
import {
  ListTodo, AlertCircle, CheckCircle2, Clock, CalendarCheck,
  Plus, Calendar, MoreHorizontal, LayoutGrid, ChevronDown,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import api from '@/lib/api';
import { cn, formatRelativeTime, getPriorityColor, isOverdue } from '@/lib/utils';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Checkbox } from '@/components/ui/checkbox';
import { Progress } from '@/components/ui/progress';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { UserAvatar } from '@/components/ui/user-avatar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { PriorityBadge } from '@/components/ui/priority-badge';
import type { DashboardSummary, DashboardTask } from '@/types';
import { DeadlinesCard } from '@/components/trackers/DeadlinesCard';

/* ─── Types ─────────────────────────────────────────────────────────────────── */
interface DashProject {
  id: string;
  name: string;
  description?: string;
  status: string;
  tasks_count: number;
  done_tasks_count?: number;
  overdue_tasks_count?: number;
  updated_at?: string;
  members?: { id: string; name: string }[];
}

type DashTask = DashboardTask;

interface ActivityItem {
  id: string;
  actor: { id: string; name: string };
  action: string;
  subject: string;
  type: 'done' | 'created' | 'commented' | 'assigned' | 'updated';
  created_at: string;
}

/* ─── Helpers ───────────────────────────────────────────────────────────────── */
const PROJECT_COLORS = [
  '#7C3AED','#2563EB','#059669','#D97706',
  '#DC2626','#0891B2','#4F46E5','#C026D3',
] as const;

function projectColor(id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = id.charCodeAt(i) + ((h << 5) - h);
  return PROJECT_COLORS[Math.abs(h) % PROJECT_COLORS.length];
}

function greeting(): string {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

function fmtMinutes(m: number): string {
  if (!m) return '0m';
  const h = Math.floor(m / 60);
  const r = m % 60;
  return h ? (r ? `${h}h ${r}m` : `${h}h`) : `${r}m`;
}

function urgencyColor(due: string): string {
  const d = parseISO(due);
  if (isToday(d)) return 'text-destructive';
  if (isTomorrow(d)) return 'text-warning';
  return 'text-foreground-tertiary';
}

function dayLabel(due: string): string {
  const d = parseISO(due);
  if (isToday(d)) return 'Today';
  if (isTomorrow(d)) return 'Tomorrow';
  return format(d, 'EEE MMM d');
}

function activityAccentColor(type: ActivityItem['type']): string {
  const map: Record<string, string> = {
    done:      'bg-success',
    created:   'bg-primary',
    commented: 'bg-muted-foreground',
    assigned:  'bg-warning',
    updated:   'bg-border',
  };
  return map[type] ?? 'bg-border';
}

/* ─── Count-up animation hook ───────────────────────────────────────────────── */
function useCountUp(target: number, duration = 600) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (target === 0) return; // count already initialises to 0; never goes back to 0 in practice
    const steps = 30;
    const increment = target / steps;
    const interval = duration / steps;
    let current = 0;
    const timer = setInterval(() => {
      current += increment;
      if (current >= target) { setCount(target); clearInterval(timer); }
      else setCount(Math.floor(current));
    }, interval);
    return () => clearInterval(timer);
  }, [target, duration]);
  return count;
}

/* ─── Stat card ─────────────────────────────────────────────────────────────── */
function StatCard({
  icon: Icon,
  iconBg,
  iconColor,
  value,
  label,
  trend,
  trendColor,
  loading,
}: {
  icon: React.ElementType;
  iconBg: string;
  iconColor: string;
  value: number;
  label: string;
  trend?: string;
  trendColor?: string;
  loading: boolean;
}) {
  const display = useCountUp(loading ? 0 : value);
  if (loading) return <Skeleton className="h-28 rounded-xl" />;
  return (
    <Card className="p-4 sm:p-5 min-w-0 hover:shadow-md hover:border-border-strong transition-all duration-150">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className={cn('w-9 h-9 flex-shrink-0 rounded-lg flex items-center justify-center', iconBg)}>
          <Icon className={cn('w-4 h-4', iconColor)} />
        </div>
        {trend && (
          <Badge variant="secondary" className={cn('text-[11px] whitespace-nowrap', trendColor)}>
            {trend}
          </Badge>
        )}
      </div>
      <div className="mt-3">
        <p className="text-3xl font-semibold text-foreground">{display}</p>
        <p className="text-sm text-foreground-secondary mt-0.5">{label}</p>
      </div>
    </Card>
  );
}

/* ─── Task row ──────────────────────────────────────────────────────────────── */
function TaskRow({
  task,
  projectName,
  projectColor: pColor,
  showProject,
  onToggle,
}: {
  task: DashTask;
  projectName: string;
  projectColor: string;
  showProject: boolean;
  onToggle: (id: string) => void;
}) {
  const done = task.status === 'done';
  const rescheduled = !!task.original_due_date && !!task.due_date && task.original_due_date !== task.due_date;
  return (
    <div className={cn(
      'flex items-center gap-3 py-2.5 px-3 rounded-lg hover:bg-accent/50 transition-all duration-150 group',
      done && 'opacity-60',
    )}>
      <Checkbox
        checked={done}
        onCheckedChange={() => onToggle(task.id)}
        className="flex-shrink-0"
        aria-label={done ? `Mark “${task.title}” as not done` : `Mark “${task.title}” as done`}
      />
      <span className={cn(
        'flex-1 min-w-0 text-sm font-medium transition-all duration-300 truncate',
        done && 'line-through text-foreground-tertiary',
      )} title={task.title}>
        {task.title}
      </span>

      {task.planned_minutes ? (
        <span className="text-xs text-foreground-tertiary flex-shrink-0 tabular-nums" title="Planned time">
          {fmtMinutes(task.planned_minutes)}
        </span>
      ) : null}
      {rescheduled && (
        <span className="hidden sm:inline text-xs px-1.5 py-0.5 rounded bg-warning-subtle text-foreground flex-shrink-0"
          title={`Originally due ${format(parseISO(task.original_due_date!), 'MMM d')}`}>
          moved
        </span>
      )}

      {/* Project, only when the workspace has more than one */}
      {showProject && (
        <span className="hidden sm:flex items-center gap-1.5 text-xs text-foreground-tertiary flex-shrink-0" title={projectName}>
          <svg width="6" height="6" aria-hidden="true">
            <circle cx="3" cy="3" r="3" fill={pColor} />
          </svg>
          <span className="truncate max-w-[110px]">{projectName}</span>
        </span>
      )}

      {/* Due date (visible on hover) */}
      {task.due_date && (
        <span className={cn(
          'text-xs inline-flex items-center gap-1 flex-shrink-0',
          !done && isOverdue(task.due_date) ? 'text-destructive' : 'text-foreground-tertiary',
        )}>
          <Calendar className="w-3 h-3" aria-hidden />
          {format(parseISO(task.due_date), 'MMM d')}
        </span>
      )}

      {/* Priority */}
      <PriorityBadge priority={task.priority} showLabel={false} className={cn('flex-shrink-0', getPriorityColor(task.priority))} />
    </div>
  );
}

/* ─── Project list item (right panel) ──────────────────────────────────────── */
function ProjectListItem({ project, workspaceId }: { project: DashProject; workspaceId: string }) {
  const router = useRouter();
  const color = projectColor(project.id);
  const total = project.tasks_count ?? 0;
  const done = project.done_tasks_count ?? 0;
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;

  return (
    <div>
      <button
        type="button"
        onClick={() => router.push(`/workspaces/${workspaceId}/projects/${project.id}`)}
        className="w-full flex items-center gap-3 py-2 px-3 rounded-lg hover:bg-accent/50 cursor-pointer transition-all duration-150 text-left"
      >
        <svg width="8" height="8" className="flex-shrink-0" aria-hidden="true">
          <circle cx="4" cy="4" r="4" fill={color} />
        </svg>
        <span className="flex-1 text-sm font-medium truncate">{project.name}</span>
        <span className="text-xs text-foreground-tertiary flex-shrink-0">
          {total > 0 ? `${total - done} open` : '—'}
        </span>
      </button>
      <Progress value={pct} aria-label={`${project.name} progress`} className="h-[2px] mt-0.5 mx-3" />
    </div>
  );
}

/* ─── Project card (bottom grid) ───────────────────────────────────────────── */
function ProjectCard({ project, workspaceId }: { project: DashProject; workspaceId: string }) {
  const router = useRouter();
  const color = projectColor(project.id);
  const total = project.tasks_count ?? 0;
  const done = project.done_tasks_count ?? 0;
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  const members = project.members ?? [];

  return (
    <Card
      className="group relative overflow-hidden hover:shadow-md hover:-translate-y-[1px] transition-all duration-150 cursor-pointer p-0"
      onClick={() => router.push(`/workspaces/${workspaceId}/projects/${project.id}`)}
    >
      {/* Top accent bar via SVG */}
      <svg width="100%" height="4" className="block" aria-hidden="true">
        <rect width="100%" height="4" fill={color} />
      </svg>

      <div className="p-5">
        {/* Header */}
        <div className="flex items-start justify-between mb-2">
          <h3 className="text-base font-semibold leading-tight text-foreground flex-1 mr-2 truncate">
            {project.name}
          </h3>
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label={`Actions for ${project.name}`}
              onClick={(e) => e.stopPropagation()}
              className={cn(
                'h-7 w-7 flex items-center justify-center rounded-md',
                'opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity',
                'text-foreground-muted hover:text-foreground hover:bg-accent outline-none',
              )}
            >
              <MoreHorizontal className="w-4 h-4" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
              <DropdownMenuItem onClick={(e) => { e.stopPropagation(); router.push(`/workspaces/${workspaceId}/projects/${project.id}`); }}>
                Open
              </DropdownMenuItem>
              <DropdownMenuItem onClick={(e) => { e.stopPropagation(); router.push(`/workspaces/${workspaceId}/projects/${project.id}/settings`); }}>
                Settings
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {/* Description */}
        <p className="text-sm text-foreground-secondary line-clamp-2 mb-4 min-h-[2.5rem]">
          {project.description ?? 'No description'}
        </p>

        {/* Progress */}
        <Progress value={pct} aria-label={`${project.name} progress`} className="h-1.5 mb-2" />
        <div className="flex items-center justify-between text-xs text-foreground-tertiary mb-3">
          <span>{pct}% complete</span>
          <span>
            {total - done} open
            {project.overdue_tasks_count ? <span className="text-destructive"> · {project.overdue_tasks_count} overdue</span> : null}
          </span>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between">
          {members.length > 0 ? (
            <div className="flex -space-x-1.5">
              {members.slice(0, 4).map((m) => (
                <UserAvatar key={m.id} name={m.name} id={m.id} size="xs" />
              ))}
              {members.length > 4 && (
                <span className="w-5 h-5 rounded-full bg-muted border border-card flex items-center justify-center text-[9px] text-foreground-secondary ring-1 ring-background">
                  +{members.length - 4}
                </span>
              )}
            </div>
          ) : (
            <span className="text-xs text-foreground-muted">No members</span>
          )}
          {project.updated_at && (
            <span className="text-xs text-foreground-tertiary" suppressHydrationWarning>
              Updated {formatRelativeTime(project.updated_at)}
            </span>
          )}
        </div>
      </div>
    </Card>
  );
}

/* ─── Section header ────────────────────────────────────────────────────────── */
function SectionHeader({ title, action }: { title: string; action?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between mb-3">
      <h2 className="text-xs font-medium uppercase tracking-wider text-foreground-tertiary">
        {title}
      </h2>
      {action}
    </div>
  );
}

/* ─── Page ──────────────────────────────────────────────────────────────────── */
export default function DashboardPage() {
  const { workspaceId } = useParams<{ workspaceId: string }>();
  const router = useRouter();
  const { user } = useAuth();

  const [projects, setProjects] = useState<DashProject[]>([]);
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [summaryError, setSummaryError] = useState(false);
  const [activity, setActivity] = useState<ActivityItem[]>([]);
  const [loadingProjects, setLoadingProjects] = useState(true);
  const [loadingTasks, setLoadingTasks] = useState(true);
  const [scope, setScope] = useState<'mine' | 'all'>('mine');
  const [sortBy, setSortBy] = useState<'updated' | 'name' | 'tasks'>('updated');
  const [mounted, setMounted] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => { void Promise.resolve().then(() => setMounted(true)); }, []);

  /* ── Fetch ──────────────────────────────────────────────────────────────── */
  useEffect(() => {
    api.get<DashProject[]>(`/workspaces/${workspaceId}/projects`)
      .then((r) => setProjects(Array.isArray(r.data) ? r.data : []))
      .catch(() => setProjects([]))
      .finally(() => setLoadingProjects(false));

    api.get(`/workspaces/${workspaceId}/activity`, { params: { limit: 8 } })
      .then((r) => {
        const items = Array.isArray(r.data) ? r.data : (r.data?.data ?? []);
        setActivity(Array.isArray(items) ? items : []);
      })
      .catch(() => setActivity([]));
  }, [workspaceId]);

  // Counts come from the server over all tasks (not a page of them), for the user's local date.
  useEffect(() => {
    let cancelled = false;
    api.get<DashboardSummary>(`/workspaces/${workspaceId}/dashboard`, {
      params: { date: format(new Date(), 'yyyy-MM-dd'), scope },
    })
      .then((r) => { if (!cancelled) { setSummary(r.data); setSummaryError(false); } })
      .catch(() => { if (!cancelled) setSummaryError(true); })
      .finally(() => { if (!cancelled) setLoadingTasks(false); });
    return () => { cancelled = true; };
  }, [workspaceId, scope, version]);

  const reload = () => setVersion((v) => v + 1);

  /* ── Task completion toggle ─────────────────────────────────────────────── */
  const patchLocal = (taskId: string, status: DashTask['status']) =>
    setSummary((prev) => prev && ({
      ...prev,
      today: { ...prev.today, tasks: prev.today.tasks.map((t) => (t.id === taskId ? { ...t, status } : t)) },
      overdue: prev.overdue.map((t) => (t.id === taskId ? { ...t, status } : t)),
      in_progress: prev.in_progress.map((t) => (t.id === taskId ? { ...t, status } : t)),
      upcoming: prev.upcoming.map((t) => (t.id === taskId ? { ...t, status } : t)),
    }));

  const handleToggle = useCallback(async (task: DashTask) => {
    const next = task.status === 'done' ? 'todo' : 'done';
    patchLocal(task.id, next);
    try {
      await api.patch(`/workspaces/${workspaceId}/projects/${task.project_id}/tasks/${task.id}`, { status: next });
      reload();  // refresh counts and trends
    } catch {
      patchLocal(task.id, task.status);
    }
  }, [workspaceId]);

  /* ── New task: pick the project (or create one first) ───────────────────── */
  const newTaskIn = (projectId: string) => router.push(`/workspaces/${workspaceId}/projects/${projectId}?new=1`);
  const newProject = () => router.push(`/workspaces/${workspaceId}/projects?new=1`);

  /* ── Project map (for task rows) ────────────────────────────────────────── */
  const projectMap = useMemo(
    () => Object.fromEntries(projects.map((p) => [p.id, p])),
    [projects],
  );

  /* ── Sorted projects ────────────────────────────────────────────────────── */
  const sortedProjects = useMemo(() => [...projects].sort((a, b) => {
    if (sortBy === 'name') return a.name.localeCompare(b.name);
    if (sortBy === 'tasks') return (b.tasks_count ?? 0) - (a.tasks_count ?? 0);
    return (b.updated_at ?? '').localeCompare(a.updated_at ?? '');
  }), [projects, sortBy]);

  /* ── Due in the next 7 days (excludes today and overdue), grouped by day ── */
  const upcomingGroups: { label: string; tasks: DashTask[] }[] = [];
  (summary?.upcoming ?? []).forEach((t) => {
    const label = t.due_date ? dayLabel(t.due_date) : 'No date';
    const existing = upcomingGroups.find((g) => g.label === label);
    if (existing) existing.tasks.push(t);
    else upcomingGroups.push({ label, tasks: [t] });
  });

  const loading = loadingProjects;
  const c = summary?.counts;
  const tr = summary?.trend;
  const today = summary?.today;
  const weekDelta = tr ? tr.completed_this_week - tr.completed_last_week : 0;

  const renderRows = (list: DashTask[]) => (
    <div className="space-y-0.5">
      {list.map((t) => (
        <TaskRow
          key={t.id}
          task={t}
          projectName={t.project?.name ?? projectMap[t.project_id]?.name ?? 'Unknown'}
          projectColor={projectColor(t.project_id)}
          showProject={projects.length > 1}
          onToggle={() => handleToggle(t)}
        />
      ))}
    </div>
  );

  /* ─────────────────────────────────────────────────────────────────────── */
  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-8">

      {/* ── Section 1: Page header ─────────────────────────────────────── */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            {mounted ? `${greeting()}, ${user?.name?.split(' ')[0] ?? ''}` : ''}
          </h1>
          <div className="flex flex-wrap items-center gap-3 mt-1">
            <p className="text-sm text-foreground-tertiary">
              {mounted ? format(new Date(), 'EEEE, MMMM d') : ''}
            </p>
            <div role="group" aria-label="Whose work to show" className="flex rounded-md border border-border p-0.5 text-xs">
                {(['mine', 'all'] as const).map((s) => (
                  <button key={s} type="button" aria-pressed={scope === s} onClick={() => setScope(s)}
                    className={cn('px-2.5 py-1 rounded', scope === s ? 'bg-muted text-foreground font-medium' : 'text-foreground-secondary hover:text-foreground')}>
                    {s === 'mine' ? 'My work' : 'Everyone'}
                  </button>
                ))}
              </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 min-w-0 max-w-full">
          {projects.length === 1 ? (
            <Button variant="outline" size="sm" onClick={() => newTaskIn(projects[0].id)}>
              <Plus className="w-4 h-4 mr-1.5" />
              New task
            </Button>
          ) : projects.length === 0 ? (
            <Button variant="outline" size="sm" onClick={newProject} disabled={loadingProjects}
              title="Create a project first">
              <Plus className="w-4 h-4 mr-1.5" />
              New task
            </Button>
          ) : (
            <DropdownMenu>
              <DropdownMenuTrigger className={buttonVariants({ variant: 'outline', size: 'sm' })}>
                <Plus className="w-4 h-4" />
                New task
                <ChevronDown className="w-3.5 h-3.5 opacity-60" aria-hidden />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                {projects.map((p) => (
                  <DropdownMenuItem key={p.id} onClick={() => newTaskIn(p.id)}>
                    <span className="truncate">in {p.name}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <Button size="sm" onClick={newProject}>
            <Plus className="w-4 h-4 mr-1.5" />
            New project
          </Button>
        </div>
      </div>

      {summaryError && (
        <div role="alert" className="flex items-center gap-3 rounded-lg border border-destructive/40 bg-destructive-subtle px-3 py-2 text-sm text-foreground">
          Couldn&apos;t load your task summary.
          <button type="button" className="underline underline-offset-2" onClick={reload}>Retry</button>
        </div>
      )}

      {/* ── Section 2: Stats row (all computed on the server from real data) ── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatCard
          icon={ListTodo}
          iconBg="bg-primary-subtle"
          iconColor="text-primary"
          value={c?.open ?? 0}
          label="Open tasks"
          trend={c ? `${c.due_today} due today` : undefined}
          trendColor="text-foreground-secondary"
          loading={loadingTasks}
        />
        <StatCard
          icon={AlertCircle}
          iconBg="bg-destructive-subtle"
          iconColor="text-destructive"
          value={c?.overdue ?? 0}
          label="Overdue"
          trend={c ? (c.overdue === 0 ? 'All clear' : (c.rescheduled ? `${c.rescheduled} rescheduled` : undefined)) : undefined}
          trendColor={c?.overdue === 0 ? 'text-success' : 'text-foreground-secondary'}
          loading={loadingTasks}
        />
        <StatCard
          icon={CheckCircle2}
          iconBg="bg-success-subtle"
          iconColor="text-success"
          value={tr?.completed_this_week ?? 0}
          label="Completed this week"
          trend={tr ? `${weekDelta >= 0 ? '+' : ''}${weekDelta} vs last week` : undefined}
          trendColor={weekDelta >= 0 ? 'text-success' : 'text-warning'}
          loading={loadingTasks}
        />
        <StatCard
          icon={Clock}
          iconBg="bg-warning-subtle"
          iconColor="text-warning"
          value={today?.logged_minutes ?? 0}
          label="Minutes logged today"
          trend={today ? `of ${fmtMinutes(today.planned_minutes)} planned` : undefined}
          trendColor="text-foreground-secondary"
          loading={loadingTasks}
        />
      </div>

      {/* ── Section 3: Two-column ──────────────────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 lg:gap-10">

        {/* LEFT ─────────────────────────────────────────────────────────── */}
        <div className="lg:col-span-2 space-y-6">

          {/* Today */}
          <div>
            <SectionHeader
              title={c ? `Today · ${c.due_today} task${c.due_today === 1 ? '' : 's'}${today?.planned_minutes_remaining ? ` · ${fmtMinutes(today.planned_minutes_remaining)} left` : ''}` : 'Today'}
              action={
                <Button variant="ghost" size="sm" className="text-xs h-7"
                  onClick={() => router.push(`/workspaces/${workspaceId}/projects`)}>
                  View all
                </Button>
              }
            />

            {loadingTasks ? (
              <div className="space-y-2">
                {Array.from({ length: 5 }).map((_, i) => (
                  <Skeleton key={i} className="h-10 w-full rounded-lg" />
                ))}
              </div>
            ) : (today?.tasks.length ?? 0) === 0 ? (
              <div className="flex items-start gap-3 px-3 py-2.5 rounded-lg border border-dashed border-border">
                <CalendarCheck className="w-4 h-4 mt-0.5 text-foreground-muted flex-shrink-0" aria-hidden />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground-secondary">Nothing due today</p>
                  <p className="text-xs text-foreground-tertiary">
                    {scope === 'mine' ? 'Tasks assigned to you, or unassigned tasks you created, appear here.' : 'No open task in this workspace is due today.'}
                  </p>
                </div>
              </div>
            ) : renderRows(today!.tasks)}
          </div>

          {(summary?.overdue.length ?? 0) > 0 && (
            <div>
              <SectionHeader title={`Overdue · ${c?.overdue ?? 0}`} />
              {renderRows(summary!.overdue)}
              {(c?.overdue ?? 0) > summary!.overdue.length && (
                <p className="text-xs text-foreground-tertiary px-3 pt-1">
                  Showing the oldest {summary!.overdue.length}. Use the Overdue filter in a project to see all.
                </p>
              )}
            </div>
          )}

          <DeadlinesCard workspaceId={workspaceId} onViewAll={() => router.push(`/workspaces/${workspaceId}/trackers`)} />

          {(summary?.in_progress.length ?? 0) > 0 && (
            <div>
              <SectionHeader title={`In progress · ${c?.in_progress ?? 0}`} />
              {renderRows(summary!.in_progress)}
            </div>
          )}

          {/* Recent activity */}
          <div>
            <SectionHeader title="Recent activity" />

            {activity.length === 0 ? (
              <p className="text-sm text-foreground-muted px-3 py-2">No recent activity.</p>
            ) : (
              <>
                <div className="space-y-0.5">
                  {activity.map((item, i) => (
                    <div
                      key={item.id}
                      className="flex gap-3 py-2.5 animate-slide-up"
                      style={{ animationDelay: `${i * 50}ms` }}
                    >
                      <UserAvatar name={item.actor.name} id={item.actor.id} size="xs" className="mt-0.5 flex-shrink-0" />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm text-foreground">
                          <span className="font-medium">{item.actor.name}</span>
                          {' '}{item.action}{' '}
                          <span className="font-medium">{item.subject}</span>
                        </p>
                        <p className="text-xs text-foreground-tertiary mt-0.5" suppressHydrationWarning>
                          {formatRelativeTime(item.created_at)}
                        </p>
                      </div>
                      <div className={cn('w-0.5 rounded-full self-stretch flex-shrink-0', activityAccentColor(item.type))} />
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>

        {/* RIGHT ────────────────────────────────────────────────────────── */}
        <div className="space-y-6">

          {/* My projects */}
          <div>
            <SectionHeader
              title="Projects"
              action={
                <Button size="sm" variant="ghost" className="text-xs h-7" onClick={newProject}>
                  <Plus className="w-3.5 h-3.5 mr-1" />New
                </Button>
              }
            />

            {loadingProjects ? (
              <div className="space-y-2">
                {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-9 w-full rounded-lg" />)}
              </div>
            ) : projects.length === 0 ? (
              <p className="text-sm text-foreground-muted px-3 py-2">No projects yet.</p>
            ) : (
              <div className="space-y-0.5">
                {projects.slice(0, 6).map((p) => (
                  <ProjectListItem key={p.id} project={p} workspaceId={workspaceId} />
                ))}
              </div>
            )}
          </div>

          {/* Upcoming deadlines */}
          <div>
            <SectionHeader title={`Next 7 days${c ? ` · ${c.due_next_7_days}` : ''}`} />

            {upcomingGroups.length === 0 ? (
              <p className="text-sm text-foreground-muted px-3 py-2">
                {loadingTasks ? 'Loading…' : 'Nothing due in the next 7 days.'}
              </p>
            ) : (
              <div className="space-y-3">
                {upcomingGroups.map((group, gi) => (
                  <div key={group.label}>
                    {gi > 0 && <Separator className="my-2" />}
                    <h3 className={cn('text-xs font-medium py-1', group.tasks[0]?.due_date ? urgencyColor(group.tasks[0].due_date) : 'text-foreground-tertiary')}>
                      {group.label}
                    </h3>
                    <ul>
                      {group.tasks.map((t) => {
                        const proj = t.project ?? projectMap[t.project_id];
                        return (
                          <li key={t.id} className="flex items-start gap-2 py-1.5">
                            {proj && projects.length > 1 && (
                              <svg width="8" height="8" className="mt-1.5 flex-shrink-0" aria-hidden="true">
                                <title>{proj.name}</title>
                                <circle cx="4" cy="4" r="4" fill={projectColor(t.project_id)} />
                              </svg>
                            )}
                            <span className="text-sm flex-1 min-w-0 line-clamp-2 break-words text-foreground" title={t.title}>
                              {t.title}
                              {proj && projects.length > 1 && <span className="sr-only"> ({proj.name})</span>}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ── Section 4: All projects grid ───────────────────────────────── */}
      <div>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-xs font-medium uppercase tracking-wider text-foreground-tertiary">
            All projects
          </h2>
          <DropdownMenu>
            <DropdownMenuTrigger className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'text-xs text-foreground-secondary')}>
              Sort: {sortBy === 'updated' ? 'Last updated' : sortBy === 'name' ? 'Name' : 'Most tasks'}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-40">
              <DropdownMenuItem onClick={() => setSortBy('updated')}>Last updated</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setSortBy('name')}>Name</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setSortBy('tasks')}>Most tasks</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-44 rounded-xl" />
            ))}
          </div>
        ) : sortedProjects.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <div className="w-12 h-12 rounded-xl bg-primary-subtle flex items-center justify-center mb-3">
              <LayoutGrid className="w-6 h-6 text-primary" />
            </div>
            <p className="text-sm font-medium text-foreground-secondary mb-1">No projects yet</p>
            <p className="text-xs text-foreground-tertiary mb-4">Create your first project to get started.</p>
            <Button size="sm" onClick={newProject}>
              Create your first project
            </Button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
            {sortedProjects.map((p) => (
              <ProjectCard key={p.id} project={p} workspaceId={workspaceId} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
