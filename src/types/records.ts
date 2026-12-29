/** Custom trackers (record types), mirroring the M3 Records API. See DevBoard_backend/docs/RECORDS_API.md. */

export type FieldType =
  | 'text' | 'long_text' | 'number' | 'money' | 'money_range' | 'date'
  | 'select' | 'multi_select' | 'checkbox' | 'url' | 'email';

export interface FieldOption {
  id: string;
  label: string;
  color?: string;
  group?: 'open' | 'closed';
  archived?: boolean;
}

export interface FieldConfig {
  options?: FieldOption[];
  currency?: string;
  period?: 'year' | 'month' | 'hour';
}

export interface RecordField {
  id: string;
  record_type_id: string;
  key: string;
  label: string;
  type: FieldType;
  config: FieldConfig;
  required: boolean;
  position: number;
  archived_at: string | null;
}

export interface RecordType {
  id: string;
  workspace_id: string;
  name: string;
  slug: string;
  icon: string | null;
  title_field_key: string;
  dedup_fields: string[];
  template_key: string | null;
  position: number;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
  fields: RecordField[];
  record_count?: number;
}

export interface Money { amount: string; currency: string }
export interface MoneyRange { min?: string; max?: string; currency: string; period?: string }

export type FieldValue = string | number | boolean | string[] | Money | MoneyRange | null;

export interface TrackerRecord {
  id: string;
  record_type_id: string;
  workspace_id: string;
  title: string;
  values: Record<string, FieldValue>;
  external_id: string | null;
  version: number;
  created_by: string;
  updated_by: string | null;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface RecordChange {
  id: string;
  action: 'created' | 'updated' | 'archived' | 'restored' | 'converted';
  source: string;
  changes: Record<string, { from: FieldValue; to: FieldValue }>;
  created_at: string;
  user: { id: string; name: string } | null;
}

export interface RecordWithHistory extends TrackerRecord {
  changes: RecordChange[];
}

export interface FilterRule { field: string; op: string; value?: unknown }
export interface Filters { match: 'all' | 'any'; rules: FilterRule[] }
export interface SortKey { field: string; dir: 'asc' | 'desc' }
export interface ViewColumn { key: string; width?: number; hidden?: boolean }

export interface SavedView {
  id: string;
  record_type_id: string;
  user_id: string;
  name: string;
  layout: 'table';
  columns: ViewColumn[];
  filters: Filters;
  sort: SortKey[];
  search: string | null;
  is_shared: boolean;
  position: number;
  is_default?: boolean;
  can_edit?: boolean;
}

export interface RecordPage {
  data: TrackerRecord[];
  meta: { total: number; page: number; per_page: number; last_page: number };
}

export type WorkspaceRole = 'owner' | 'admin' | 'member' | 'guest';
