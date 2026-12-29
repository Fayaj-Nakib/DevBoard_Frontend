'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { CalendarClock } from 'lucide-react';

import api from '@/lib/api';
import { cn } from '@/lib/utils';
import { formatDate } from '@/lib/records';
import { recordHref } from '@/lib/links';
import type { DeadlineCard } from '@/types/records';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { TrackerIcon } from '@/components/trackers/TrackerIcon';

function when(days: number): string {
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days === -1) return 'Yesterday';
  return days < 0 ? `${-days} days overdue` : `In ${days} days`;
}

/**
 * Dashboard card (M5): tracker dates marked "show on the dashboard" (follow-ups, deadlines) that
 * are overdue or due in the next two weeks, by the local date. Hidden when there are none,
 * and for guests (who have no tracker access).
 */
export function DeadlinesCard({ workspaceId, onViewAll }: { workspaceId: string; onViewAll: () => void }) {
  const [card, setCard] = useState<DeadlineCard | null | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    api.get<DeadlineCard>(`/workspaces/${workspaceId}/record-deadlines`)
      .then((r) => { if (!cancelled) setCard(r.data); })
      .catch(() => { if (!cancelled) setCard(null); });
    return () => { cancelled = true; };
  }, [workspaceId]);

  if (card === undefined) return <Skeleton className="h-24 w-full rounded-lg" />;
  if (card === null || card.total === 0) return null;

  return (
    <section aria-labelledby="deadlines-heading">
      <div className="mb-3 flex items-center justify-between">
        <h2 id="deadlines-heading" className="text-xs font-medium uppercase tracking-wider text-foreground-tertiary">
          Follow-ups &amp; deadlines · {card.total}
        </h2>
        <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={onViewAll}>View all</Button>
      </div>
      <ul className="space-y-0.5">
        {card.items.map((i) => (
          <li key={`${i.record_id}:${i.field_key}`}>
            <Link href={recordHref(workspaceId, i.record_type.slug, i.record_id)}
                  className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <TrackerIcon name={i.record_type.icon} className="h-4 w-4 flex-shrink-0 text-foreground-muted" />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{i.title}</span>
                <span className="block truncate text-xs text-foreground-tertiary">{i.field_label} · {i.record_type.name}</span>
              </span>
              <span className={cn('flex flex-shrink-0 items-center gap-1 text-xs', i.overdue ? 'font-medium text-destructive' : i.days <= 2 ? 'text-warning' : 'text-foreground-secondary')}>
                <CalendarClock className="h-3.5 w-3.5" aria-hidden />
                <time dateTime={i.date} title={formatDate(i.date)}>{when(i.days)}</time>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {card.total > card.items.length && (
        <p className="px-3 pt-1 text-xs text-foreground-tertiary">Showing the {card.items.length} soonest of {card.total}.</p>
      )}
    </section>
  );
}
