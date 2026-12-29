'use client';

import { Suspense } from 'react';
import { useParams } from 'next/navigation';
import { Skeleton } from '@/components/ui/skeleton';
import { TrackerView } from '@/components/trackers/TrackerView';

/** /workspaces/[ws]/trackers/[slug]?v=&q=&f=&s=&c=&p=&a=&r= — the table; every control lives in the URL. */
export default function TrackerPage() {
  const { workspaceId, slug } = useParams<{ workspaceId: string; slug: string }>();
  return (
    <Suspense fallback={<div className="p-6"><Skeleton className="h-8 w-64" /></div>}>
      <TrackerView key={`${workspaceId}/${slug}`} workspaceId={workspaceId} slug={slug} />
    </Suspense>
  );
}
