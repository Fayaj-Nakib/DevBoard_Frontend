import api from '@/lib/api';
import type { FieldValue } from '@/types/records';

/** Tracker import, export and backup (M6). See DevBoard_backend/docs/RECORDS_API.md. */

export type ImportAction = 'create' | 'update' | 'unchanged' | 'restore' | 'duplicate' | 'invalid';
export type Mapping = Record<string, string | null>;
export type DateOrder = 'dmy' | 'mdy';

export interface ImportOptions {
  mapping?: Mapping;
  dateOrder?: DateOrder | null;
  blankClears?: boolean;
  skipInvalid?: boolean;
}

export interface PreviewRow {
  row: number;
  action: ImportAction;
  title: string | null;
  external_id: string | null;
  record_id?: string;
  changes?: Record<string, { from: FieldValue; to: FieldValue }>;
  errors?: Record<string, string>;
}

export interface UnknownOptions {
  field: string;
  label: string;
  values: { label: string; count: number }[];
}

export interface ImportPreview {
  file_name: string;
  format: 'csv' | 'json';
  devboard: boolean;
  row_count: number;
  columns: { name: string; samples: string[]; target: string | null }[];
  targets: Record<string, string>;
  mapping: Mapping;
  counts: Record<ImportAction, number>;
  unknown_options: UnknownOptions[];
  ambiguous_dates: string[];
  already_imported_at: string | null;
  rows: PreviewRow[];
  rows_truncated: boolean;
}

export interface ImportBatch {
  id: string;
  file_name: string;
  format: string;
  created_count: number;
  updated_count: number;
  restored_count: number;
  summary: { counts?: Record<ImportAction, number>; issues?: { row: number; action: string; errors: Record<string, string> }[]; undo?: { archived: number; kept: number } };
  created_by: { id: string; name: string } | null;
  created_at: string;
  undone_at: string | null;
  can_undo: boolean;
  undo_until: string;
}

export const ACTION_LABELS: Record<ImportAction, string> = {
  create: 'New', update: 'Update', unchanged: 'Unchanged', restore: 'Restore', duplicate: 'Duplicate in file', invalid: 'Needs fixing',
};

export const MAX_FILE_BYTES = 2 * 1024 * 1024;

function form(file: File, o: ImportOptions): FormData {
  const f = new FormData();
  f.append('file', file);
  if (o.mapping) f.append('mapping', JSON.stringify(o.mapping));
  if (o.dateOrder) f.append('date_order', o.dateOrder);
  f.append('blank_clears', o.blankClears ? '1' : '0');
  f.append('skip_invalid', o.skipInvalid ? '1' : '0');
  return f;
}

const multipart = { headers: { 'Content-Type': 'multipart/form-data' } };

export async function previewImport(base: string, file: File, o: ImportOptions): Promise<ImportPreview> {
  return (await api.post<ImportPreview>(`${base}/imports/preview`, form(file, o), multipart)).data;
}

export async function applyImport(base: string, file: File, o: ImportOptions): Promise<ImportBatch> {
  return (await api.post<ImportBatch>(`${base}/imports`, form(file, o), multipart)).data;
}

export async function importHistory(base: string): Promise<ImportBatch[]> {
  return (await api.get<{ data: ImportBatch[] }>(`${base}/imports`)).data.data;
}

export async function undoImport(base: string, id: string): Promise<{ archived: number; kept: { id: string; title: string }[]; batch: ImportBatch }> {
  return (await api.post(`${base}/imports/${id}/undo`)).data;
}

/** Download a file from the API (the token is a header, so a plain link would not be signed in). */
export async function downloadFile(path: string, params: Record<string, string | undefined>, fallbackName: string): Promise<void> {
  const res = await api.get<Blob>(path, { params, responseType: 'blob' });
  const header = String(res.headers['content-disposition'] ?? '');
  const name = /filename="?([^";]+)"?/.exec(header)?.[1] ?? fallbackName;
  const url = URL.createObjectURL(res.data);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function restoreBackup(workspaceId: string, file: File): Promise<Record<string, number>> {
  const f = new FormData();
  f.append('file', file);
  return (await api.post(`/workspaces/${workspaceId}/tracker-backup/restore`, f, multipart)).data;
}

/** A blob error body (from responseType: 'blob') read back as the API's JSON message. */
export async function blobErrorMessage(err: unknown, fallback: string): Promise<string> {
  const data = (err as { response?: { data?: unknown } })?.response?.data;
  if (data instanceof Blob) {
    try {
      const json = JSON.parse(await data.text());
      const first = json?.errors ? Object.values(json.errors as Record<string, string[]>)[0]?.[0] : undefined;
      return first ?? json?.message ?? fallback;
    } catch { return fallback; }
  }
  return fallback;
}
