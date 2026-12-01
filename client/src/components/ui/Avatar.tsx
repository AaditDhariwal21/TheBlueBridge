import { useState } from 'react';

import { cn } from '../../lib/cn';
import { hashString } from '../../lib/hash';
import { initialsOf } from '../../lib/initials';

/**
 * Soft brand tints for the initials fallback (navy stays the only strong colour). Navy initials
 * on each are 7:1 or better.
 */
const TONES = [
  'bg-accent-soft/35 text-primary',
  'bg-accent-2-soft/35 text-primary',
  'bg-accent-soft/70 text-primary',
  'bg-accent-2-soft/70 text-primary',
  'bg-border text-primary',
] as const;

const SIZES = {
  sm: 'size-7 text-xs',
  md: 'size-9 text-xs',
  lg: 'size-11 text-sm',
  xl: 'size-14 text-base',
  /** The account page's profile card. */
  '2xl': 'size-24 font-display text-h3 sm:size-28',
} as const;

export type AvatarSize = keyof typeof SIZES;

/** Deterministic: the same person always gets the same colour. */
function toneFor(id: string): string {
  return TONES[hashString(id) % TONES.length] ?? TONES[0];
}

/** Anyone shown with a face: the id picks the tint, the name gives the initials. */
export interface AvatarPerson {
  id: string;
  name: string;
  /** Profile photo (https, from the API). Null or missing: initials. */
  avatarUrl?: string | null | undefined;
}

interface AvatarProps {
  user: AvatarPerson;
  /** Shown instead of the photo, e.g. a picked file's preview before it is uploaded. */
  src?: string | null | undefined;
  size?: AvatarSize;
  className?: string;
}

/**
 * The one avatar used everywhere a person appears: their photo, or their initials on a soft
 * tint when there is none (or it fails to load). Decorative: the person's name is always
 * printed beside it, so it is hidden from assistive tech rather than announced twice.
 */
export function Avatar({ user, src, size = 'md', className }: AvatarProps) {
  const [failed, setFailed] = useState<string | null>(null);
  const wanted = src ?? user.avatarUrl ?? null;
  const photo = wanted && wanted !== failed ? wanted : null;
  return (
    <span
      aria-hidden="true"
      className={cn(
        'grid shrink-0 place-items-center overflow-hidden rounded-full font-medium select-none',
        SIZES[size],
        toneFor(user.id),
        className,
      )}
    >
      {photo ? (
        <img
          src={photo}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => {
            setFailed(photo);
          }}
          className="size-full object-cover"
        />
      ) : (
        initialsOf(user.name)
      )}
    </span>
  );
}
