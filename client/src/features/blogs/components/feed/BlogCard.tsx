import { useEffect, useRef } from 'react';
import { Link } from 'react-router';

import { cn } from '../../../../lib/cn';
import { scrollIntoViewGently } from '../../../../lib/motion';
import { blogPath } from '../../lib/paths';
import { keepDashTogether, plural } from '../../lib/text';
import type { Blog } from '../../model/types';
import { CARD_LINK, CARD_TITLE, LINK_CARD } from '../shared/cardClasses';
import { CategoryChip } from '../shared/CategoryChip';
import { CardByline, CardFooter } from '../shared/FeedCard';
import { ClockIcon, CommentIcon } from '../shared/Icons';

interface BlogCardProps {
  blog: Blog;
  /** Just published this session: animate in, take focus, and scroll into view. */
  highlight?: boolean;
  onHighlightDone?: () => void;
  /** First visit: fades up after this many ms (staggered by the list). */
  enterDelay?: number;
}

/** One line of preview text, whitespace collapsed; CSS clamps it to two lines. */
const previewOf = (text: string) => text.replace(/\s+/g, ' ').trim();

/** A blog in the feed. */
export function BlogCard({ blog, highlight, onHighlightDone, enterDelay }: BlogCardProps) {
  const linkRef = useRef<HTMLAnchorElement>(null);
  const [firstCategory, ...moreCategories] = blog.categories;

  useEffect(() => {
    if (!highlight) return;
    const link = linkRef.current;
    if (!link) return;
    link.focus({ preventScroll: true });
    const card = link.closest('article');
    if (card) scrollIntoViewGently(card, 'center');
    const done = window.setTimeout(() => onHighlightDone?.(), 1800);
    return () => {
      window.clearTimeout(done);
    };
  }, [highlight, onHighlightDone]);

  return (
    <article
      aria-labelledby={`blog-${blog.id}-title`}
      style={enterDelay !== undefined ? { animationDelay: `${enterDelay}ms` } : undefined}
      className={cn(
        LINK_CARD,
        highlight
          ? 'motion-safe:animate-arrive'
          : enterDelay !== undefined && 'motion-safe:animate-row-in',
      )}
    >
      <CardByline author={blog.author} createdAt={blog.createdAt} />

      <h2
        id={`blog-${blog.id}-title`}
        className={cn(CARD_TITLE, 'line-clamp-2 text-row-title text-balance')}
      >
        <Link ref={linkRef} to={blogPath(blog.id)} className={CARD_LINK}>
          {keepDashTogether(blog.title)}
        </Link>
      </h2>

      <p className="mt-2 line-clamp-2 text-excerpt wrap-break-word text-text-secondary sm:line-clamp-3">
        {previewOf(blog.excerpt)}
      </p>

      <CardFooter
        meta={
          <>
            <span className="inline-flex items-center gap-1">
              <ClockIcon />
              {blog.readTimeMinutes} min read
            </span>
            <span className="inline-flex items-center gap-1">
              <CommentIcon />
              {plural(blog.commentCount, 'comment', 'comments')}
            </span>
          </>
        }
      >
        {firstCategory && <CategoryChip category={firstCategory} />}
        {moreCategories.length > 0 && (
          <span
            className="shrink-0 text-meta text-text-muted"
            title={moreCategories.map((c) => c.name).join(', ')}
          >
            +{moreCategories.length}
            <span className="sr-only"> more: {moreCategories.map((c) => c.name).join(', ')}</span>
          </span>
        )}
      </CardFooter>
    </article>
  );
}
