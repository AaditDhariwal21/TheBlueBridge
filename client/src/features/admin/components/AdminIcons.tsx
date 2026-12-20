import { Icon } from '../../blogs/components/shared/Icons';
import type { AdminIconName } from '../paths';

/** One line icon per admin section (decorative: the section's title is always beside it). */
export function AdminIcon({ name, className }: { name: AdminIconName; className?: string }) {
  return <Icon className={className}>{PATHS[name]}</Icon>;
}

const PATHS: Record<AdminIconName, React.ReactNode> = {
  // A person with a tick: someone waiting to be let in.
  applications: (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20a6.5 6.5 0 0 1 13 0" />
      <path d="m16 11.5 2 2 4-4" />
    </>
  ),
  // Two people: everyone in the community.
  directory: (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20a6.5 6.5 0 0 1 13 0" />
      <path d="M15.5 4.8a3.5 3.5 0 0 1 0 6.4" />
      <path d="M18 14.5a6.5 6.5 0 0 1 3.5 5.5" />
    </>
  ),
  // Arrows swapping: a change asked for.
  categoryRequests: (
    <>
      <path d="M4 8h13l-3-3" />
      <path d="M20 16H7l3 3" />
    </>
  ),
  // A speech bubble with a question mark.
  queryTopics: (
    <>
      <path d="M4 5h16v11H9l-5 4z" />
      <path d="M10 9a2 2 0 1 1 2.5 1.9c-.3.1-.5.4-.5.7v.4" />
      <path d="M12 14h.01" />
    </>
  ),
  // A tag.
  categories: (
    <>
      <path d="M3 3h8l10 10-8 8L3 11z" />
      <circle cx="7.5" cy="7.5" r="1.25" />
    </>
  ),
  // A list with a clock face: what happened, when.
  activity: (
    <>
      <path d="M4 6h10M4 12h6M4 18h6" />
      <circle cx="17" cy="16" r="4" />
      <path d="M17 14v2l1.5 1" />
    </>
  ),
};
