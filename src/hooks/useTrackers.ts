import { useCallback, useEffect, useState } from 'react';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import type { RecordType, WorkspaceRole } from '@/types/records';

/** Fired after a tracker is created, renamed, archived or deleted, so the sidebar and lists refresh. */
export const TRACKERS_CHANGED = 'devboard:trackers-changed';

export function notifyTrackersChanged() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(TRACKERS_CHANGED));
}

/**
 * The workspace's trackers (live only unless includeArchived). Guests get 403 from the API:
 * they have no tracker access, so the list is empty and `forbidden` is set.
 */
export function useTrackers(workspaceId: string, opts: { includeArchived?: boolean; enabled?: boolean } = {}) {
  const { includeArchived = false, enabled = true } = opts;
  const [trackers, setTrackers] = useState<RecordType[]>([]);
  const [loading, setLoading] = useState(enabled);
  const [forbidden, setForbidden] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!enabled || !workspaceId) return;
    let cancelled = false;
    api.get<RecordType[]>(`/workspaces/${workspaceId}/record-types`, { params: includeArchived ? { archived: 1 } : {} })
      .then((r) => { if (!cancelled) { setTrackers(r.data); setForbidden(false); } })
      .catch((e) => { if (!cancelled) { setTrackers([]); setForbidden(e?.response?.status === 403); } })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [workspaceId, includeArchived, enabled, version]);

  useEffect(() => {
    const bump = () => setVersion((v) => v + 1);
    window.addEventListener(TRACKERS_CHANGED, bump);
    return () => window.removeEventListener(TRACKERS_CHANGED, bump);
  }, []);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { trackers, loading, forbidden, reload };
}

/** The signed-in user's role in a workspace, from the members list. */
export function useWorkspaceRole(workspaceId: string) {
  const { user } = useAuth();
  const [role, setRole] = useState<WorkspaceRole | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user?.id || !workspaceId) return;
    let cancelled = false;
    api.get<{ id: string; role: WorkspaceRole }[]>(`/workspaces/${workspaceId}/members`)
      .then((r) => { if (!cancelled) setRole(r.data.find((m) => m.id === user.id)?.role ?? null); })
      .catch(() => { if (!cancelled) setRole(null); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [workspaceId, user?.id]);

  return {
    role,
    loading,
    /** Members and above use trackers; guests have no access. */
    canUse: role === 'owner' || role === 'admin' || role === 'member',
    /** Owners and admins change tracker structure. */
    canManage: role === 'owner' || role === 'admin',
    isOwner: role === 'owner',
  };
}

/** Load a tracker by its slug (the URL uses slugs; the API uses ids). */
export function useTrackerBySlug(workspaceId: string, slug: string, enabled: boolean) {
  const [type, setType] = useState<RecordType | null>(null);
  const [missing, setMissing] = useState(false);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    api.get<RecordType[]>(`/workspaces/${workspaceId}/record-types`, { params: { archived: 1 } })
      .then((list) => {
        const found = list.data.find((t) => t.slug === slug);
        if (!found) throw new Error('missing');
        return api.get<RecordType>(`/workspaces/${workspaceId}/record-types/${found.id}`);
      })
      .then((r) => { if (!cancelled) setType(r.data); })
      .catch(() => { if (!cancelled) setMissing(true); });
    return () => { cancelled = true; };
  }, [enabled, workspaceId, slug, tick]);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  return { type, missing, reload };
}
