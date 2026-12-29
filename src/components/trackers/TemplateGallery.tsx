'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, GraduationCap, Sparkles } from 'lucide-react';
import { toast } from 'sonner';

import api from '@/lib/api';
import { DEFAULT_CURRENCY, errorMessage, errorStatus } from '@/lib/records';
import { notifyTrackersChanged } from '@/hooks/useTrackers';
import type { RecordTemplate, RecordType } from '@/types/records';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { TrackerIcon } from '@/components/trackers/TrackerIcon';

const HIGHER_EDUCATION = ['global_scholarships', 'university_applications'];

/** Ready-made trackers (M5): install one into this workspace, or set up a Higher Education workspace. */
export function TemplateGallery({ workspaceId, canManage, compact = false }: { workspaceId: string; canManage: boolean; compact?: boolean }) {
  const router = useRouter();
  const [templates, setTemplates] = useState<RecordTemplate[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api.get<RecordTemplate[]>(`/workspaces/${workspaceId}/record-templates`)
      .then((r) => { if (!cancelled) setTemplates(r.data); })
      .catch(() => { if (!cancelled) setTemplates([]); });
    return () => { cancelled = true; };
  }, [workspaceId]);

  const open = (slug: string) => router.push(`/workspaces/${workspaceId}/trackers/${slug}`);

  const install = async (t: RecordTemplate) => {
    setBusy(t.key);
    try {
      const { data, status } = await api.post<RecordType>(`/workspaces/${workspaceId}/record-templates/${t.key}/install`, { currency: DEFAULT_CURRENCY });
      notifyTrackersChanged();
      toast.success(status === 201 ? `Added ${data.name}` : `${data.name} is already here`);
      open(data.slug);
    } catch (e) {
      toast.error(errorMessage(e, `Could not add ${t.name}.`));
      setBusy(null);
    }
  };

  const setUpHigherEducation = async () => {
    setBusy('higher-education');
    try {
      const { data } = await api.post<{ workspace: { id: string } }>('/higher-education/setup', { currency: DEFAULT_CURRENCY });
      toast.success('Higher Education is ready: scholarships, universities and an Application Preparation project.');
      // A full load, so the new workspace appears in the switcher.
      window.location.assign(`/workspaces/${data.workspace.id}/trackers`);
    } catch (e) {
      const existing = (e as { response?: { data?: { workspace_id?: string } } }).response?.data?.workspace_id;
      if (errorStatus(e) === 409 && existing) {
        toast.info('You already set up Higher Education.', {
          action: { label: 'Open it', onClick: () => window.location.assign(`/workspaces/${existing}/trackers`) },
        });
      } else {
        toast.error(errorMessage(e, 'Could not set up Higher Education.'));
      }
      setBusy(null);
    }
  };

  if (templates === null) {
    return <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-28 rounded-xl" />)}</div>;
  }
  const available = templates.filter((t) => !t.installed);
  if (compact && available.length === 0) return null;
  const shown = compact ? available : templates;
  const higherHere = templates.some((t) => HIGHER_EDUCATION.includes(t.key) && t.installed);

  return (
    <section aria-labelledby="templates-heading" className={compact ? 'mt-10' : ''}>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 id="templates-heading" className="flex items-center gap-1.5 text-sm font-semibold">
            <Sparkles className="h-4 w-4 text-primary" aria-hidden />Start from a template
          </h2>
          <p className="mt-0.5 text-xs text-foreground-tertiary">Columns, options and views ready to use. You can change everything afterwards.</p>
        </div>
        {!higherHere && (
          <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void setUpHigherEducation()}>
            <GraduationCap className="mr-1.5 h-4 w-4" aria-hidden />
            {busy === 'higher-education' ? 'Setting up…' : 'Set up Higher Education'}
          </Button>
        )}
      </div>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {shown.map((t) => (
          <li key={t.key} className="flex flex-col rounded-xl border border-dashed border-border bg-card p-4">
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-muted text-foreground-secondary">
                <TrackerIcon name={t.icon} className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-semibold">{t.name}</h3>
                <p className="mt-0.5 text-xs text-foreground-tertiary">{t.description}</p>
              </div>
            </div>
            <p className="mt-2 text-xs text-foreground-secondary">{t.field_count} columns · views: {t.view_names.join(', ')}</p>
            <div className="mt-3 flex flex-1 items-end">
              {t.installed ? (
                <Button size="sm" variant="ghost" onClick={() => open(t.installed!.slug)}
                        aria-label={`${t.installed.archived ? 'Open (archived)' : 'Open'}: ${t.name}`}>
                  {t.installed.archived ? 'Open (archived)' : 'Open'}<ArrowRight className="ml-1 h-4 w-4" aria-hidden />
                </Button>
              ) : canManage ? (
                <Button size="sm" disabled={busy !== null} onClick={() => void install(t)} aria-label={`Use template: ${t.name}`}>
                  {busy === t.key ? 'Adding…' : 'Use template'}
                </Button>
              ) : (
                <p className="text-xs text-foreground-tertiary">Ask an owner or admin to add it.</p>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
