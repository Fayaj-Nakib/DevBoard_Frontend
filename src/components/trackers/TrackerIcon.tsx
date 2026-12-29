import { Briefcase, FileText, GraduationCap, List, School, Star, Table2, Trophy } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

/** Icons a tracker can use (stored as the name; the API accepts [a-z0-9-]). */
export const TRACKER_ICONS: Record<string, { icon: LucideIcon; label: string }> = {
  table: { icon: Table2, label: 'Table' },
  briefcase: { icon: Briefcase, label: 'Briefcase' },
  'graduation-cap': { icon: GraduationCap, label: 'Graduation cap' },
  school: { icon: School, label: 'School' },
  trophy: { icon: Trophy, label: 'Trophy' },
  'file-text': { icon: FileText, label: 'Document' },
  star: { icon: Star, label: 'Star' },
  list: { icon: List, label: 'List' },
};

export function TrackerIcon({ name, className }: { name: string | null | undefined; className?: string }) {
  const Icon = TRACKER_ICONS[name ?? '']?.icon ?? Table2;
  return <Icon className={className} aria-hidden />;
}
