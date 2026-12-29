'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import {
  FolderKanban,
  Tag,
  Settings,
  ChevronLeft,
  ChevronRight,
  Layers,
  BarChart3,
  Home,
  Table2,
} from 'lucide-react';
import { useTrackers } from '@/hooks/useTrackers';
import { TrackerIcon } from '@/components/trackers/TrackerIcon';

interface NavItem {
  label: string;
  icon: React.ElementType;
  href: (workspaceId: string) => string;
  matchSegment?: string;
  exactMatch?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  {
    label: 'Home',
    icon: Home,
    href: (id) => `/workspaces/${id}/dashboard`,
    matchSegment: '/dashboard',
  },
  {
    label: 'Projects',
    icon: FolderKanban,
    href: (id) => `/workspaces/${id}/projects`,
    matchSegment: '/projects',
  },
  {
    label: 'Labels',
    icon: Tag,
    href: (id) => `/workspaces/${id}/labels`,
    matchSegment: '/labels',
  },
  {
    label: 'Analytics',
    icon: BarChart3,
    href: (id) => `/workspaces/${id}/analytics`,
    matchSegment: '/analytics',
  },
  {
    label: 'Backlog',
    icon: Layers,
    href: (id) => `/workspaces/${id}/backlog`,
    matchSegment: '/backlog',
  },
];

const TRACKERS_ITEM: NavItem = {
  label: 'Trackers',
  icon: Table2,
  href: (id) => `/workspaces/${id}/trackers`,
  exactMatch: true,
};

interface Props {
  workspaceId: string;
  collapsed: boolean;
  onToggle: () => void;
  /** Rendered inside the mobile drawer: full width, no collapse control. */
  mobile?: boolean;
  /** Called after a nav link is followed (closes the mobile drawer). */
  onNavigate?: () => void;
}

function NavLink({
  item,
  workspaceId,
  active,
  collapsed,
  onNavigate,
  badge,
  iconElement,
}: {
  item: NavItem;
  workspaceId: string;
  active: boolean;
  collapsed: boolean;
  onNavigate?: () => void;
  /** A count shown after the label (e.g. a tracker's live rows). */
  badge?: number;
  /** Rendered instead of item.icon (e.g. a tracker's own icon). */
  iconElement?: (className: string) => React.ReactNode;
}) {
  const href = item.href(workspaceId);
  const className = cn(
    'w-full flex items-center gap-3 rounded-md px-2.5 py-2 text-sm font-medium transition-colors',
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring',
    active
      ? 'bg-sidebar-accent text-sidebar-accent-foreground'
      : 'text-sidebar-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground',
    collapsed && 'justify-center px-2',
  );

  if (collapsed) {
    // The tooltip trigger renders the link itself (no button wrapped around a link).
    return (
      <Tooltip>
        <TooltipTrigger
          render={
            <Link href={href} aria-label={item.label} aria-current={active ? 'page' : undefined} className={className}>
              {iconElement ? iconElement('flex-shrink-0 w-5 h-5') : <item.icon className="flex-shrink-0 w-5 h-5" />}
            </Link>
          }
        />
        <TooltipContent side="right">{item.label}</TooltipContent>
      </Tooltip>
    );
  }

  return (
    <Link href={href} aria-current={active ? 'page' : undefined} className={className} onClick={onNavigate}>
      {iconElement ? iconElement('flex-shrink-0 w-4 h-4') : <item.icon className="flex-shrink-0 w-4 h-4" />}
      <span className="truncate">{item.label}</span>
      {badge !== undefined && (
        <span className="ml-auto text-[11px] tabular-nums text-sidebar-foreground/70" aria-label={`${badge} rows`}>{badge}</span>
      )}
    </Link>
  );
}

export function Sidebar({ workspaceId, collapsed, onToggle, mobile = false, onNavigate }: Props) {
  const pathname = usePathname();
  // Guests have no tracker access (the API answers 403): no Trackers entry for them.
  const { trackers, forbidden, loading: trackersLoading } = useTrackers(workspaceId);
  const showTrackers = !trackersLoading && !forbidden;
  const workspaceSettings = `/workspaces/${workspaceId}/settings`;

  return (
    <aside
      className={cn(
        'relative flex flex-col h-full bg-sidebar border-r border-sidebar-border sidebar-transition overflow-hidden',
        mobile ? 'w-full' : collapsed ? 'w-14' : 'w-56',
      )}
    >
      {/* Logo area */}
      <div
        className={cn(
          'flex items-center h-14 border-b border-sidebar-border flex-shrink-0',
          collapsed ? 'justify-center px-2' : 'px-4 gap-2.5',
        )}
      >
        <div className="w-7 h-7 rounded-lg bg-primary flex items-center justify-center flex-shrink-0">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5">
            <path d="M3 3h7v7H3zM14 3h7v7h-7zM14 14h7v7h-7zM3 14h7v7H3z"/>
          </svg>
        </div>
        {!collapsed && (
          <span className="font-bold text-sm text-sidebar-foreground tracking-tight">DevBoard</span>
        )}
      </div>

      {/* Navigation */}
      <nav className={cn('flex-1 overflow-y-auto py-3', collapsed ? 'px-1.5' : 'px-2')}>
        <div className="space-y-0.5">
          {[...NAV_ITEMS, ...(showTrackers ? [TRACKERS_ITEM] : [])].map((item) => {
            const active = item.matchSegment
              ? pathname.includes(item.matchSegment)
              : pathname === item.href(workspaceId);
            return (
              <NavLink
                key={item.label}
                item={item}
                workspaceId={workspaceId}
                active={active}
                collapsed={collapsed}
                onNavigate={onNavigate}
              />
            );
          })}
        </div>

        {showTrackers && trackers.length > 0 && (
          <div className="mt-4 pt-3 border-t border-sidebar-border">
            {!collapsed && (
              <p id="sidebar-trackers" className="px-2.5 mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-sidebar-foreground/70">
                Trackers
              </p>
            )}
            <ul className="space-y-0.5" aria-labelledby={collapsed ? undefined : 'sidebar-trackers'} aria-label={collapsed ? 'Trackers' : undefined}>
              {trackers.map((t) => {
                const href = `/workspaces/${workspaceId}/trackers/${t.slug}`;
                const active = pathname === href || pathname.startsWith(`${href}/`);
                const count = t.record_count ?? 0;
                return (
                  <li key={t.id}>
                    <NavLink
                      item={{ label: t.name, icon: Table2, href: () => href }}
                      iconElement={(cls) => <TrackerIcon name={t.icon} className={cls} />}
                      workspaceId={workspaceId}
                      active={active}
                      collapsed={collapsed}
                      onNavigate={onNavigate}
                      badge={count}
                    />
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        {!collapsed && (
          <div className="mt-4 pt-3 border-t border-sidebar-border">
            <p className="px-2.5 mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-sidebar-foreground/70">
              Settings
            </p>
            <NavLink
              item={{
                label: 'Workspace Settings',
                icon: Settings,
                href: (id) => `/workspaces/${id}/settings`,
                matchSegment: '/settings',
              }}
              workspaceId={workspaceId}
              active={pathname === workspaceSettings || pathname.startsWith(`${workspaceSettings}/`)}
              collapsed={false}
              onNavigate={onNavigate}
            />
          </div>
        )}
      </nav>

      {/* Collapse toggle (desktop only; the mobile drawer has its own close button) */}
      {!mobile && (
        <div className={cn('flex-shrink-0 border-t border-sidebar-border py-2', collapsed ? 'px-1.5' : 'px-2')}>
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  onClick={onToggle}
                  aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                  aria-expanded={!collapsed}
                  className={cn(
                    'w-full flex items-center gap-2 rounded-md px-2.5 py-2 text-xs font-medium',
                    'text-sidebar-foreground/70 hover:text-sidebar-foreground hover:bg-sidebar-accent/60 transition-colors',
                    collapsed && 'justify-center',
                  )}
                >
                  {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
                  {!collapsed && <span>Collapse</span>}
                </button>
              }
            />
            {collapsed && <TooltipContent side="right">Expand sidebar</TooltipContent>}
          </Tooltip>
        </div>
      )}
    </aside>
  );
}
