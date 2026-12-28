'use client';

import React, { useEffect, useState } from 'react';
import api from '@/lib/api';
import type { Label, Milestone, Sprint, TaskTemplate, WorkspaceMember } from '@/types';

interface Props {
  workspaceId: string;
  projectId: string;
  defaultDueDate?: string;
  /** Pre-select this status column when opening from a Kanban column header */
  defaultStatusId?: string;
  onClose: () => void;
  onCreate: () => void;
}

export default function CreateTaskModal({ workspaceId, projectId, defaultDueDate, defaultStatusId, onClose, onCreate }: Props) {
  const [form, setForm] = useState({
    title: '',
    description: '',
    priority: 'medium',
    due_date: defaultDueDate ?? '',
    started_at: '',
    estimate: '',
    planned_minutes: '',
    status_id: defaultStatusId ?? '',
    milestone_id: '',
    sprint_id: '',
  });

  const [assigneeIds, setAssigneeIds] = useState<string[]>([]);
  const [labelIds, setLabelIds] = useState<string[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState('');

  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [allLabels, setAllLabels] = useState<Label[]>([]);
  const [milestones, setMilestones] = useState<Milestone[]>([]);
  const [sprints, setSprints] = useState<Sprint[]>([]);
  const [templates, setTemplates] = useState<TaskTemplate[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([
      api.get<WorkspaceMember[]>(`/workspaces/${workspaceId}/members`).catch(() => ({ data: [] as WorkspaceMember[] })),
      api.get<Label[]>(`/workspaces/${workspaceId}/labels`).catch(() => ({ data: [] as Label[] })),
      api.get<Milestone[]>(`/workspaces/${workspaceId}/projects/${projectId}/milestones`).catch(() => ({ data: [] as Milestone[] })),
      api.get<Sprint[]>(`/workspaces/${workspaceId}/projects/${projectId}/sprints`).catch(() => ({ data: [] as Sprint[] })),
      api.get<TaskTemplate[]>(`/workspaces/${workspaceId}/projects/${projectId}/templates`).catch(() => ({ data: [] as TaskTemplate[] })),
    ]).then(([m, l, ms, sp, tpl]) => {
      setMembers(m.data);
      setAllLabels(l.data);
      setMilestones(ms.data);
      setSprints(sp.data);
      setTemplates(tpl.data);
    });
  }, [workspaceId, projectId]);

  const applyTemplate = (templateId: string) => {
    setSelectedTemplateId(templateId);
    if (!templateId) return;
    const tpl = templates.find((t) => t.id === templateId);
    if (!tpl) return;
    setForm((f) => ({
      ...f,
      title: tpl.default_title ?? f.title,
      description: tpl.description ?? f.description,
      priority: tpl.priority ?? f.priority,
      estimate: tpl.estimate != null ? String(tpl.estimate) : f.estimate,
    }));
    if (tpl.label_ids?.length) setLabelIds(tpl.label_ids);
  };

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!form.title.trim()) { setError('Title is required.'); return; }
    setSaving(true);
    setError('');
    try {
      const { status_id, ...rest } = form;
      await api.post(`/workspaces/${workspaceId}/projects/${projectId}/tasks`, {
        ...rest,
        // The API reads project_status_id; status_id was ignored, so "Add task" in a
        // column always created the task in the default column.
        project_status_id: status_id || null,
        estimate: form.estimate !== '' ? Number(form.estimate) : null,
        planned_minutes: form.planned_minutes !== '' ? Number(form.planned_minutes) : null,
        milestone_id: form.milestone_id || null,
        sprint_id: form.sprint_id || null,
        due_date: form.due_date || null,
        started_at: form.started_at || null,
        assignee_ids: assigneeIds,
        label_ids: labelIds,
        template_id: selectedTemplateId || null,
      });
      onCreate();
      onClose();
    } catch {
      setError('Failed to create task. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const toggleAssignee = (id: string) =>
    setAssigneeIds((prev) => prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]);

  const toggleLabel = (id: string) =>
    setLabelIds((prev) => prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleBackdrop = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.target === e.currentTarget) onClose();
  };

  return (
    <div
      className="fixed inset-0 bg-black/60 flex items-start justify-center z-50 p-2 sm:p-4 pt-8 sm:pt-16 overflow-y-auto"
      onClick={handleBackdrop}
    >
      <div role="dialog" aria-modal="true" aria-labelledby="ct-heading" className="bg-popover text-popover-foreground border border-border rounded-xl shadow-2xl w-full max-w-2xl">
        <div className="flex items-center justify-between px-4 sm:px-6 py-4 border-b border-border">
          <h2 id="ct-heading" className="text-base font-semibold text-foreground">New Task</h2>
          <button type="button" onClick={onClose} className="text-foreground-tertiary hover:text-foreground text-2xl leading-none px-1" aria-label="Close">×</button>
        </div>

        <form onSubmit={submit} className="p-4 sm:p-6 space-y-4" noValidate>
          {error && <p role="alert" className="text-sm text-destructive bg-destructive-subtle rounded-lg px-3 py-2">{error}</p>}

          {/* Template picker */}
          {templates.length > 0 && (
            <div>
              <label htmlFor="ct-template" className="block text-xs text-foreground-secondary font-medium mb-1">Use template (optional)</label>
              <select
                id="ct-template"
                title="Task template"
                value={selectedTemplateId}
                onChange={(e) => applyTemplate(e.target.value)}
                className="w-full border border-input rounded-lg px-2 py-2 text-sm outline-none focus:ring-2 focus:ring-ring bg-background text-foreground"
              >
                <option value="">— No template —</option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
            </div>
          )}

          {/* Title */}
          <div>
            <label htmlFor="ct-title" className="block text-xs text-foreground-secondary font-medium mb-1">Title *</label>
            <input
              id="ct-title"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="Task title"
              required
              aria-required="true"
              maxLength={255}
              className="w-full border border-input rounded-lg px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring bg-background text-foreground placeholder:text-foreground-tertiary"
              autoFocus
            />
          </div>

          {/* Description */}
          <div>
            <label htmlFor="ct-desc" className="block text-xs text-foreground-secondary font-medium mb-1">Description</label>
            <textarea
              id="ct-desc"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              rows={3}
              placeholder="Optional description…"
              className="w-full border border-input rounded-lg px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring bg-background text-foreground placeholder:text-foreground-tertiary resize-none"
            />
          </div>

          {/* Row: Priority + Estimate + Planned time */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="ct-priority" className="block text-xs text-foreground-secondary font-medium mb-1">Priority</label>
              <select
                id="ct-priority"
                title="Priority"
                value={form.priority}
                onChange={(e) => setForm({ ...form, priority: e.target.value })}
                className="w-full border border-input rounded-lg px-2 py-2 text-sm outline-none focus:ring-2 focus:ring-ring bg-background text-foreground"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
              </select>
            </div>
            <div>
              <label htmlFor="ct-estimate" className="block text-xs text-foreground-secondary font-medium mb-1">Story Points</label>
              <input
                id="ct-estimate"
                type="number"
                min="0"
                max="9999"
                value={form.estimate}
                onChange={(e) => setForm({ ...form, estimate: e.target.value })}
                placeholder="—"
                className="w-full border border-input rounded-lg px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring bg-background text-foreground placeholder:text-foreground-tertiary"
              />
            </div>
            <div>
              <label htmlFor="ct-planned" className="block text-xs text-foreground-secondary font-medium mb-1">Planned minutes</label>
              <input
                id="ct-planned"
                type="number"
                min="0"
                max="1440"
                step="5"
                inputMode="numeric"
                value={form.planned_minutes}
                onChange={(e) => setForm({ ...form, planned_minutes: e.target.value })}
                placeholder="e.g. 45"
                className="w-full border border-input rounded-lg px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring bg-background text-foreground placeholder:text-foreground-tertiary"
              />
            </div>
          </div>

          {/* Row: Start Date + Due Date */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="ct-start" className="block text-xs text-foreground-secondary font-medium mb-1">Start Date</label>
              <input
                id="ct-start"
                type="date"
                title="Start date"
                value={form.started_at}
                onChange={(e) => setForm({ ...form, started_at: e.target.value })}
                className="w-full border border-input rounded-lg px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring bg-background text-foreground placeholder:text-foreground-tertiary"
              />
            </div>
            <div>
              <label htmlFor="ct-due" className="block text-xs text-foreground-secondary font-medium mb-1">Due Date</label>
              <input
                id="ct-due"
                type="date"
                title="Due date"
                value={form.due_date}
                onChange={(e) => setForm({ ...form, due_date: e.target.value })}
                className="w-full border border-input rounded-lg px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring bg-background text-foreground placeholder:text-foreground-tertiary"
              />
            </div>
          </div>

          {/* Row: Milestone + Sprint */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="ct-milestone" className="block text-xs text-foreground-secondary font-medium mb-1">Milestone</label>
              <select
                id="ct-milestone"
                title="Milestone"
                value={form.milestone_id}
                onChange={(e) => setForm({ ...form, milestone_id: e.target.value })}
                className="w-full border border-input rounded-lg px-2 py-2 text-sm outline-none focus:ring-2 focus:ring-ring bg-background text-foreground"
              >
                <option value="">None</option>
                {milestones.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="ct-sprint" className="block text-xs text-foreground-secondary font-medium mb-1">Sprint</label>
              <select
                id="ct-sprint"
                title="Sprint"
                value={form.sprint_id}
                onChange={(e) => setForm({ ...form, sprint_id: e.target.value })}
                className="w-full border border-input rounded-lg px-2 py-2 text-sm outline-none focus:ring-2 focus:ring-ring bg-background text-foreground"
              >
                <option value="">Backlog</option>
                {sprints.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
          </div>

          {/* Assignees */}
          {members.length > 0 && (
            <div>
              <p id="ct-assignees" className="text-xs text-foreground-secondary font-medium mb-1.5">Assignees</p>
              <div className="flex flex-wrap gap-2" role="group" aria-labelledby="ct-assignees">
                {members.map((m) => {
                  const active = assigneeIds.includes(m.id);
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => toggleAssignee(m.id)}
                      aria-pressed={active}
                      className={`flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-full border transition-colors ${
                        active
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'bg-background text-foreground-secondary border-border hover:border-border-strong'
                      }`}
                    >
                      <span className={`w-4 h-4 rounded-full flex items-center justify-center text-xs font-semibold ${active ? 'bg-primary-foreground/20 text-primary-foreground' : 'bg-muted text-foreground-secondary'}`}>
                        {m.name[0].toUpperCase()}
                      </span>
                      {m.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Labels */}
          {allLabels.length > 0 && (
            <div>
              <p id="ct-labels" className="text-xs text-foreground-secondary font-medium mb-1.5">Labels</p>
              <div className="flex flex-wrap gap-2" role="group" aria-labelledby="ct-labels">
                {allLabels.map((l) => {
                  const active = labelIds.includes(l.id);
                  return (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => toggleLabel(l.id)}
                      aria-pressed={active}
                      style={active ? { backgroundColor: l.color, borderColor: l.color, color: '#fff' } : { borderColor: l.color + '66', color: l.color }}
                      className={`text-xs px-2.5 py-1 rounded-full border font-medium transition-all ${!active ? 'bg-background' : ''}`}
                    >
                      {l.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Actions */}
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 sm:gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="text-sm text-foreground-secondary px-4 py-2 rounded-lg hover:bg-muted"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="text-sm bg-primary text-primary-foreground px-6 py-2 rounded-lg hover:bg-primary-hover disabled:opacity-60 font-medium"
            >
              {saving ? 'Creating…' : 'Create Task'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
