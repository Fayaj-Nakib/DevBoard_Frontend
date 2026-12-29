import { toast } from 'sonner';

import api from '@/lib/api';
import { errorMessage, parseDateInput } from '@/lib/records';
import { createLinkedTask } from '@/lib/links';
import type { FieldValue, RecordType, TrackerRecord } from '@/types/records';

/**
 * Suggestions after a row changes (M5). Each is offered once as a toast with one action;
 * nothing happens unless the person chooses it.
 */
export interface Suggestion {
  id: string;
  message: string;
  action: string;
  run: () => Promise<{ record?: TrackerRecord; done: string }>;
}

const changedTo = (before: Record<string, FieldValue>, after: TrackerRecord, key: string, value: string) =>
  after.values[key] === value && before[key] !== value;

export function workflowSuggestions(workspaceId: string, type: RecordType, before: Record<string, FieldValue>, after: TrackerRecord): Suggestion[] {
  if (type.template_key !== 'job_applications' || type.archived_at || after.archived_at) return [];
  const out: Suggestion[] = [];
  const base = `/workspaces/${workspaceId}/record-types/${type.id}/records/${after.id}`;

  if (changedTo(before, after, 'stage', 'opt_stage_interviewing')) {
    out.push({
      id: `prep:${after.id}`,
      message: `Interviewing at ${after.title}. Add a task to prepare?`,
      action: 'Create prep task',
      run: async () => {
        const { project } = await createLinkedTask(workspaceId, type, after.id, {
          title: `Prepare for interview: ${after.title}`, due_date: parseDateInput('+2d'), relation: 'prep',
        });
        return { done: `Prep task added to ${project.name}` };
      },
    });
  }

  if (changedTo(before, after, 'stage', 'opt_stage_applied') && !after.values.follow_up_on) {
    const due = parseDateInput('+7d');
    out.push({
      id: `follow:${after.id}`,
      message: `Applied to ${after.title}. Follow up in a week?`,
      action: 'Set follow-up',
      run: async () => {
        const { data } = await api.patch<TrackerRecord>(base, { values: { follow_up_on: due }, expected_version: after.version });
        return { record: data, done: 'Follow-up set for next week' };
      },
    });
  }
  return out;
}

/** Offer each suggestion as a toast; onDone runs after an action, with the row if the action changed it. */
export function offerSuggestions(list: Suggestion[], onDone: (r?: TrackerRecord) => void) {
  for (const s of list) {
    toast(s.message, {
      id: s.id,
      duration: 10000,
      action: {
        label: s.action,
        onClick: () => {
          s.run()
            .then((res) => { onDone(res.record); toast.success(res.done); })
            .catch((e) => toast.error(errorMessage(e)));
        },
      },
    });
  }
}
