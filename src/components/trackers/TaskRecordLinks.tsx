'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Lock } from 'lucide-react';

import api from '@/lib/api';
import { recordHref } from '@/lib/links';
import type { TaskRecordLinks as Links } from '@/types/records';
import { TrackerIcon } from '@/components/trackers/TrackerIcon';

/** "Linked records" in the task modal (M5): chips to the tracker rows this task belongs to. */
export function TaskRecordLinks({ taskId, workspaceId }: { taskId: string; workspaceId: string }) {
  const [links, setLinks] = useState<Links | null>(null);

  useEffect(() => {
    let cancelled = false;
    api.get<Links>(`/tasks/${taskId}/record-links`)
      .then((r) => { if (!cancelled) setLinks(r.data); })
      .catch(() => { if (!cancelled) setLinks(null); });
    return () => { cancelled = true; };
  }, [taskId]);

  if (!links || (links.records.length === 0 && links.private_count === 0)) return null;

  return (
    <div className="border-t border-border px-6 py-4">
      <p className="mb-2 text-[10px] font-medium uppercase tracking-wider text-foreground-tertiary">Linked records</p>
      <ul className="flex flex-wrap gap-1.5">
        {links.records.map((l) => (
          <li key={l.link_id}>
            {l.record.record_type ? (
              <Link href={recordHref(workspaceId, l.record.record_type.slug, l.record.id)}
                    className="inline-flex max-w-[16rem] items-center gap-1.5 rounded-full border border-border bg-muted/50 px-2.5 py-1 text-xs hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <TrackerIcon name={l.record.record_type.icon} className="h-3.5 w-3.5 flex-shrink-0 text-foreground-muted" />
                <span className="truncate">{l.record.title}</span>
                <span className="sr-only">in {l.record.record_type.name}</span>
              </Link>
            ) : <span className="text-xs">{l.record.title}</span>}
          </li>
        ))}
        {links.private_count > 0 && (
          <li className="inline-flex items-center gap-1.5 rounded-full border border-dashed border-border px-2.5 py-1 text-xs text-foreground-tertiary">
            <Lock className="h-3 w-3" aria-hidden />
            {links.private_count} tracker row{links.private_count === 1 ? '' : 's'} you can’t see
          </li>
        )}
      </ul>
    </div>
  );
}
