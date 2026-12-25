import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

import { Button } from '../../../../components/ui/Button';
import { StateMessage } from '../../../../components/ui/StateMessage';
import { cn } from '../../../../lib/cn';
import { useDebouncedValue } from '../../../../lib/useDebouncedValue';
import { plural } from '../../lib/text';
import type { Blog } from '../../model/types';
import { FEED_SEARCH_RULES } from '../../model/validation';
import { useFeed, useFeedSearch } from '../../state/hooks';
import { FeedCardSkeleton } from '../shared/FeedCard';
import { PenIcon, SearchIcon } from '../shared/Icons';
import { BlogCard } from './BlogCard';
import { CategoryChips } from './CategoryChips';

/** Start fetching the next page well before the user reaches the end. */
const PREFETCH_MARGIN = '0px 0px 600px 0px';

/** First visit: the first few cards fade up one after another. */
const STAGGER_MS = 55;
const STAGGER_COUNT = 6;
/** Once per visit: coming back to the feed shows it at once, where the reader left it. */
let feedHasEntered = false;

const normalise = (text: string) => text.replace(/\s+/g, ' ').trim();

interface BlogFeedProps {
  /** Beside the search box (from `lg`): the "Write an article" button. */
  writeAction?: ReactNode;
  /** Offered in the empty state, e.g. a "Write an article" button. */
  emptyAction?: ReactNode;
}

/**
 * The Feed: a search box and the category chips above the cards. Without a search
 * or a category it is the newest-first feed; with them, results for that search (any of the
 * chosen categories). Both are cached and refreshed in place (lib/queryCache.ts). Searching
 * waits for a pause in typing and at least two characters. All of it lives in this
 * component's state, not the URL.
 */
export function BlogFeed({ writeAction, emptyAction }: BlogFeedProps) {
  const [query, setQuery] = useState('');
  const [categoryIds, setCategoryIds] = useState<string[]>([]);
  const inputId = useId();
  const hintId = useId();
  const typed = normalise(query);
  const settled = useDebouncedValue(typed, FEED_SEARCH_RULES.debounceMs);
  // Clearing the box shows the Feed at once; new words wait for the pause.
  const min = FEED_SEARCH_RULES.queryMin;
  const q = typed.length >= min && settled.length >= min ? settled : '';

  const clear = () => {
    setQuery('');
    setCategoryIds([]);
  };

  return (
    <div>
      <div className="flex items-center gap-3">
        <div role="search" aria-label="Insights" className="relative min-w-0 flex-1">
          <label htmlFor={inputId} className="sr-only">
            Search articles
          </label>
          <SearchIcon className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-text-muted" />
          <input
            id={inputId}
            type="search"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
            }}
            placeholder="Search articles"
            aria-describedby={hintId}
            maxLength={FEED_SEARCH_RULES.queryMax}
            autoComplete="off"
            enterKeyHint="search"
            className="h-12 w-full border border-border bg-surface pr-4 pl-12 text-base text-text transition-colors placeholder:text-text-muted hover:border-border-strong focus:border-text"
          />
          <span id={hintId} className="sr-only">
            Results update as you type, from {FEED_SEARCH_RULES.queryMin} characters.
          </span>
        </div>
        {writeAction}
      </div>

      <div className="mt-3">
        <CategoryChips value={categoryIds} onChange={setCategoryIds} />
      </div>

      <div className="mt-4">
        {q || categoryIds.length > 0 ? (
          <SearchResults q={q} categoryIds={categoryIds} onClear={clear} />
        ) : (
          <LatestBlogs emptyAction={emptyAction} />
        )}
      </div>
    </div>
  );
}

function LatestBlogs({ emptyAction }: Pick<BlogFeedProps, 'emptyAction'>) {
  const feed = useFeed();
  return (
    <FeedList
      label="Articles, newest first"
      blogs={feed.items}
      loading={feed.status === 'loading'}
      failed={feed.status === 'error'}
      hasMore={feed.hasMore}
      loadMore={feed.loadMore}
      retry={feed.retry}
      highlightId={feed.justPublishedId}
      onHighlightDone={feed.markHighlightSeen}
      empty={
        <StateMessage
          title="No articles yet"
          icon={<PenIcon className="size-5" />}
          action={emptyAction}
          className="bg-surface"
        >
          Be the first to share a story, a lesson or a piece of advice with the community.
        </StateMessage>
      }
    />
  );
}

function SearchResults({
  q,
  categoryIds,
  onClear,
}: {
  q: string;
  categoryIds: string[];
  onClear: () => void;
}) {
  const results = useFeedSearch(q, categoryIds);
  return (
    <FeedList
      label={q ? 'Search results, most relevant first' : 'Filtered articles, newest first'}
      blogs={results.items}
      loading={results.status === 'loading'}
      failed={results.status === 'error'}
      hasMore={results.hasMore}
      loadMore={results.loadMore}
      retry={results.retry}
      empty={
        <StateMessage
          role="status"
          title="No articles match"
          icon={<SearchIcon className="size-5" />}
          className="bg-surface"
          action={
            <Button variant="subtle" onClick={onClear}>
              Clear filters
            </Button>
          }
        >
          Try different words, check the spelling, or choose fewer categories.
        </StateMessage>
      }
    />
  );
}

interface FeedListProps {
  label: string;
  blogs: Blog[];
  loading: boolean;
  failed: boolean;
  hasMore: boolean;
  loadMore: () => void;
  retry: () => void;
  empty: ReactNode;
  highlightId?: string | null;
  onHighlightDone?: () => void;
}

/**
 * Separate cards with infinite scroll: an IntersectionObserver on a sentinel below the
 * list loads the next page, with skeleton cards while it loads. When new results replace old
 * ones (a new search), the old cards stay, dimmed, until they arrive, so nothing jumps.
 */
function FeedList({
  label,
  blogs,
  loading,
  failed,
  hasMore,
  loadMore,
  retry,
  empty,
  highlightId = null,
  onHighlightDone,
}: FeedListProps) {
  const sentinelRef = useRef<HTMLDivElement>(null);
  const [stagger] = useState(() => !feedHasEntered);
  useEffect(() => {
    if (blogs.length > 0) feedHasEntered = true;
  }, [blogs.length]);
  const canAutoLoad = hasMore && !loading && !failed;
  const replacing = loading && !hasMore && blogs.length > 0;
  const skeletons = loading && !replacing ? (blogs.length === 0 ? 3 : 1) : 0;

  // Re-observe after every page: if the sentinel is still on screen (a short
  // page, or a tall viewport), the fresh observer fires again immediately.
  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || !canAutoLoad) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) loadMore();
      },
      { rootMargin: PREFETCH_MARGIN },
    );
    observer.observe(sentinel);
    return () => {
      observer.disconnect();
    };
  }, [canAutoLoad, loadMore, blogs.length]);

  if (!loading && !failed && blogs.length === 0) return empty;

  return (
    <div>
      <ul
        aria-busy={loading}
        aria-label={label}
        className={cn(
          'flex flex-col gap-5 transition-opacity',
          replacing && 'opacity-60 motion-reduce:opacity-100',
        )}
      >
        {blogs.map((blog, i) => (
          <li key={blog.id}>
            <BlogCard
              blog={blog}
              highlight={blog.id === highlightId}
              {...(onHighlightDone && { onHighlightDone })}
              {...(stagger && i < STAGGER_COUNT && { enterDelay: i * STAGGER_MS })}
            />
          </li>
        ))}
      </ul>

      {skeletons > 0 && (
        <div className={cn('flex flex-col gap-5', blogs.length > 0 && 'mt-5')}>
          {Array.from({ length: skeletons }, (_, i) => (
            <FeedCardSkeleton key={i} />
          ))}
        </div>
      )}

      <div ref={sentinelRef} aria-hidden="true" className="h-px" />

      {failed && (
        <StateMessage
          role="alert"
          title={blogs.length > 0 ? 'Couldn’t load more articles' : 'Couldn’t load articles'}
          className="mt-5 bg-surface"
          action={
            <Button variant="subtle" onClick={retry}>
              Try again
            </Button>
          }
        >
          Check your connection and try again.
        </StateMessage>
      )}

      {!loading && !failed && !hasMore && blogs.length > 0 && (
        <p className="mt-8 flex items-center justify-center gap-3 text-xs tracking-caps whitespace-nowrap text-text-muted uppercase sm:gap-4">
          <span aria-hidden="true" className="h-px w-6 bg-border-strong/40 sm:w-10" />
          You’re all caught up
          <span aria-hidden="true" className="h-px w-6 bg-border-strong/40 sm:w-10" />
        </p>
      )}

      {/* Polite progress announcements for screen-reader users. */}
      <p role="status" className="sr-only">
        {loading
          ? 'Loading articles…'
          : `Showing ${plural(blogs.length, 'article', 'articles')}${hasMore ? '. Scroll for more.' : '.'}`}
      </p>
    </div>
  );
}
