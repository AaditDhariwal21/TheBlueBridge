import type { ReactNode } from 'react';

import { Avatar } from '../../../../components/ui/Avatar';
import type { Role } from '../../../auth/types';
import { RoleLabel } from '../../../members/components/RoleLabel';
import { formatDate, formatFull } from '../../lib/time';
import type { User } from '../../model/types';

interface ArticleHeaderProps {
  title: string;
  author: User;
  createdAt: string;
  /** On a query: the asker's role, beside the name. */
  role?: Role;
  /** After the date, e.g. the reading time. */
  meta?: ReactNode;
  /** At the end of the author block, e.g. "Copy link". */
  action?: ReactNode;
  /** Under the author block: category chips, a query's badges. */
  children?: ReactNode;
}

/** The top of a blog's or a query's page: the page's h1, then who wrote it and when. */
export function ArticleHeader({
  title,
  author,
  createdAt,
  role,
  meta,
  action,
  children,
}: ArticleHeaderProps) {
  return (
    <header>
      <h1
        id="page-title"
        className="text-h1 font-semibold tracking-tight text-pretty wrap-break-word text-primary motion-safe:animate-rise"
      >
        {title}
      </h1>
      <div className="mt-7 flex flex-wrap items-center gap-x-4 gap-y-3">
        <Avatar user={author} size="xl" />
        <div className="min-w-48 flex-1">
          <p className="flex min-w-0 items-baseline gap-x-2.5">
            <span className="truncate font-medium text-text">{author.name}</span>
            {role && <RoleLabel role={role} className="shrink-0" />}
          </p>
          <p className="truncate text-sm text-text-muted">{author.profession}</p>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 text-sm text-text-muted">
            <time dateTime={createdAt} title={formatFull(createdAt)}>
              {formatDate(createdAt)}
            </time>
            {meta && (
              <>
                <span aria-hidden="true">·</span>
                {meta}
              </>
            )}
          </p>
        </div>
        {action}
      </div>
      {children}
    </header>
  );
}
