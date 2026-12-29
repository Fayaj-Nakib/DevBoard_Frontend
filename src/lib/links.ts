import api from '@/lib/api';
import { parseDateInput } from '@/lib/records';
import type { Task } from '@/types';
import type { FieldValue, RecordType, TrackerRecord } from '@/types/records';

/** Links between tracker rows and tasks (M5). Tasks are made with the ordinary task API, then linked. */

export const linksUrl = (workspaceId: string, typeId: string, recordId: string) =>
  `/workspaces/${workspaceId}/record-types/${typeId}/records/${recordId}/links`;

export const taskHref = (workspaceId: string, projectId: string, taskId: string) =>
  `/workspaces/${workspaceId}/projects/${projectId}?task=${taskId}`;

export const recordHref = (workspaceId: string, slug: string, recordId: string) =>
  `/workspaces/${workspaceId}/trackers/${slug}/r/${recordId}`;

/** The project a tracker's tasks go to: made on first use ("Job search" for job applications). */
export async function defaultProject(workspaceId: string, type: RecordType): Promise<{ id: string; name: string }> {
  const { data } = await api.post<{ id: string; name: string }>(`/workspaces/${workspaceId}/record-types/${type.id}/default-project`);
  return data;
}

export interface NewLinkedTask { title: string; due_date: string | null; relation: string; projectId?: string }

/** Create a task and link it to the row. */
export async function createLinkedTask(workspaceId: string, type: RecordType, recordId: string, t: NewLinkedTask) {
  const project = t.projectId ? { id: t.projectId, name: '' } : await defaultProject(workspaceId, type);
  const { data: task } = await api.post<Task>(`/workspaces/${workspaceId}/projects/${project.id}/tasks`, {
    title: t.title.slice(0, 255), due_date: t.due_date, priority: 'medium',
  });
  await api.post(linksUrl(workspaceId, type.id, recordId), { task_id: task.id, relation: t.relation });
  return { task, project };
}

const str = (v: FieldValue | undefined) => (typeof v === 'string' && v ? v : null);

/** Sensible defaults for "Create task" on a row, by template. */
export function taskDefaults(type: RecordType, record: TrackerRecord): { title: string; due_date: string | null; relation: string } {
  const v = record.values;
  if (type.template_key === 'job_applications') {
    return { title: `Follow up: ${record.title}`, due_date: str(v.follow_up_on) ?? parseDateInput('+7d'), relation: 'follow_up' };
  }
  if (type.template_key === 'global_scholarships' || type.template_key === 'university_applications') {
    return { title: `Prepare application: ${record.title}`, due_date: str(v.internal_deadline) ?? str(v.deadline), relation: 'prep' };
  }
  return { title: record.title, due_date: null, relation: 'related' };
}

/** Documents a scholarship / university row still needs: required minus ready, with labels. */
export function missingDocuments(type: RecordType, record: TrackerRecord): { id: string; label: string }[] {
  const required = type.fields.find((f) => f.key === 'documents_required');
  if (!required || !type.fields.some((f) => f.key === 'documents_ready')) return [];
  const want = Array.isArray(record.values.documents_required) ? record.values.documents_required as string[] : [];
  const have = new Set(Array.isArray(record.values.documents_ready) ? record.values.documents_ready as string[] : []);
  const opts = required.config.options ?? [];
  return want.filter((id) => !have.has(id)).map((id) => ({ id, label: opts.find((o) => o.id === id)?.label ?? id }));
}
