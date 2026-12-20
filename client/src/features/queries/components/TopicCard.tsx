import { Link } from 'react-router';

import { CategoryDot } from '../../../components/ui/CategoryDot';
import { cn } from '../../../lib/cn';
import { CommentIcon, LockIcon } from '../../blogs/components/shared/Icons';
import { keepDashTogether, plural } from '../../blogs/lib/text';
import { queriesPath } from '../lib/paths';
import { topicTitle } from '../lib/topicTitle';
import type { QueryTopic } from '../model/types';

interface TopicCardProps {
  topic: QueryTopic;
  /** `card`: on the Queries page. `row`: in the Topics side panel, without the description. */
  variant?: 'card' | 'row';
  /** The topic whose page this is. */
  current?: boolean;
}

/**
 * A topic: its category, title, what to ask there, and how many queries it holds (the private
 * ones only as far as the viewer may see them). All of it follows a stretched link on the
 * title, so the link's accessible name stays short. Hover shades it and draws a navy rule on
 * its left.
 */
export function TopicCard({ topic, variant = 'card', current = false }: TopicCardProps) {
  const card = variant === 'card';
  const Heading = card ? 'h2' : 'h3';
  return (
    <article
      className={cn(
        'group relative flex h-full flex-col transition-colors',
        card ? 'border border-border bg-surface p-6' : 'px-6 py-4',
        current && 'bg-bg',
        'hover:bg-bg active:bg-border/40',
        'has-[a:focus-visible]:outline-2 has-[a:focus-visible]:-outline-offset-2 has-[a:focus-visible]:outline-focus',
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'absolute inset-y-0 left-0 w-0.5 origin-top bg-primary transition-transform duration-(--duration-base) group-hover:scale-y-100',
          !current && 'scale-y-0',
        )}
      />
      <p className="flex min-w-0 items-center gap-2 text-meta text-text-muted">
        <CategoryDot color={topic.category.color} />
        <span className="truncate">{topic.category.name}</span>
      </p>
      <Heading
        className={cn(
          'mt-2 font-display font-semibold text-balance wrap-break-word text-primary',
          card ? 'text-panel-title' : 'text-lg leading-snug',
        )}
      >
        <Link
          to={queriesPath({ tab: 'public', topicId: topic.id })}
          aria-current={current ? 'page' : undefined}
          className="outline-none after:absolute after:inset-0"
        >
          {keepDashTogether(topicTitle(topic))}
        </Link>
      </Heading>
      {card && (
        <p className="mt-1.5 line-clamp-3 text-sm text-text-secondary">{topic.description}</p>
      )}
      {!topic.hasAmbassadors && (
        <p className="mt-2 text-meta text-text-muted">No ambassadors yet</p>
      )}
      <p
        className={cn(
          'flex flex-wrap items-center gap-x-4 gap-y-1 text-meta font-medium text-text',
          card ? 'mt-auto pt-5' : 'mt-2',
        )}
      >
        <span className="inline-flex items-center gap-1.5">
          <CommentIcon />
          {plural(topic.publicCount, 'query', 'queries')}
        </span>
        {topic.privateCount > 0 && (
          <span className="inline-flex items-center gap-1.5">
            <LockIcon />
            {topic.privateCount} private
          </span>
        )}
      </p>
    </article>
  );
}
