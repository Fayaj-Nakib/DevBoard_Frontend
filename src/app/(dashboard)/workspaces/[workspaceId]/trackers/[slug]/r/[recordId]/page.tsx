'use client';

import { useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';

/** A shareable link to one row: opens the tracker with that row's drawer. */
export default function RecordLinkPage() {
  const { workspaceId, slug, recordId } = useParams<{ workspaceId: string; slug: string; recordId: string }>();
  const router = useRouter();
  useEffect(() => {
    router.replace(`/workspaces/${workspaceId}/trackers/${slug}?r=${encodeURIComponent(recordId)}`);
  }, [router, workspaceId, slug, recordId]);
  return <p className="p-6 text-sm text-foreground-tertiary" role="status">Opening row…</p>;
}
