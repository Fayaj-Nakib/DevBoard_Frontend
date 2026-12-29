'use client';

import { useParams } from 'next/navigation';
import { ImportWizard } from '@/components/trackers/ImportWizard';

/** /workspaces/[ws]/trackers/[slug]/import — upload, match columns, preview, import, undo. */
export default function TrackerImportPage() {
  const { workspaceId, slug } = useParams<{ workspaceId: string; slug: string }>();
  return <ImportWizard key={`${workspaceId}/${slug}`} workspaceId={workspaceId} slug={slug} />;
}
