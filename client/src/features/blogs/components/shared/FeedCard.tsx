import type { ReactNode } from 'react';

import { Avatar } from '../../../../components/ui/Avatar';
import { Skeleton } from '../../../../components/ui/Skeleton';
import type { Role } from '../../../auth/types';
import { RoleLabel } from '../../../members/components/RoleLabel';
import type { User } from '../../model/types';
import { CARD } from './cardClasses';
import { ArrowRightIcon } from './Icons';
import { RelativeTime } from './RelativeTime';

interface CardBylineProps {
  author: User;
  createdAt: string;
  /** On a query: who is asking, beside the name. */
  role?: Role;
}

/** Who and when, at the top of a card: the name (and role) over occupation · time. */
export function CardByline({ author, createdAt, role }: CardBylineProps) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <Avatar user={author} size="lg" />
      <div className="min-w-0">
        <p className="flex min-w-0 items-baseline gap-x-2.5">
          <span className="truncate text-base leading-snug font-medium text-text">
            {author.name}
          </span>
          {role && <RoleLabel role={role} className="shrink-0" />}
        </p>
        <p className="flex min-w-0 items-center gap-1.5 text-meta text-text-muted">
          {author.profession && (
            <>
              <span className="truncate">{author.profession}</span>
              <span aria-hidden="true">·</span>
            </>
          )}
          <RelativeTime iso={createdAt} className="shrink-0" />
        </p>
      </div>
    </div>
  );
}

/** The bottom line of a card: labels on the left; counts and the arrow on the right. */
export function CardFooter({ children, meta }: { children: ReactNode; meta: ReactNode }) {
  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <div className="flex min-w-0 items-center gap-2">{children}</div>
      <p className="ml-auto flex shrink-0 items-center gap-4 text-meta text-text-muted">
        {meta}
        <ArrowRightIcon className="text-accent transition-transform duration-(--duration-base) group-hover:translate-x-1" />
      </p>
    </div>
  );
}

export function FeedCardSkeleton() {
  return (
    <div aria-hidden="true" className={CARD}>
      <div className="flex items-center gap-3">
        <Skeleton className="size-11 shrink-0 rounded-full" />
        <div className="flex-1 space-y-1.5">
          <Skeleton className="h-4 w-36 max-w-full" />
          <Skeleton className="h-3 w-48 max-w-full" />
        </div>
      </div>
      <div className="mt-4 space-y-2">
        <Skeleton className="h-5 w-11/12" />
        <Skeleton className="h-5 w-3/5" />
      </div>
      <div className="mt-3 space-y-2">
        <Skeleton className="h-3 w-full" />
        <Skeleton className="h-3 w-4/5" />
      </div>
      <div className="mt-4 flex items-center justify-between gap-4">
        <Skeleton className="h-6 w-20 rounded-full" />
        <Skeleton className="h-3 w-40" />
      </div>
    </div>
  );
}
