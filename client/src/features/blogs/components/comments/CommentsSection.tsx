import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router';

import { Button } from '../../../../components/ui/Button';
import { scrollIntoViewGently } from '../../../../lib/motion';
import { MEDIA, useMediaQuery } from '../../../../lib/useMediaQuery';
import { buildCommentTree } from '../../lib/commentTree';
import { CONVERSATION_ID, THREAD_PARAM } from '../../lib/paths';
import { plural } from '../../lib/text';
import type { Comment } from '../../model/types';
import { COMMENT_MAX } from '../../model/validation';
import type { ThreadResult } from '../../state/hooks';
import { ArrowLeftIcon } from '../shared/Icons';
import { Skeleton } from '../../../../components/ui/Skeleton';
import { StateMessage } from '../../../../components/ui/StateMessage';
import { CommentComposer } from './CommentComposer';
import { CommentItem } from './CommentItem';
import {
  COMMENT_HASH,
  commentDomId,
  ThreadUiContext,
  type CommentTag,
  type ThreadCopy,
  type ThreadUi,
} from './threadContext';

/** What the viewer may do in this conversation, decided by the page (features/auth/permissions). */
export interface ThreadAccess {
  /** Start a top-level entry: a comment; an answer or a follow-up. */
  canPost: boolean;
  /** Reply to any live entry. */
  canReply: boolean;
  /** Remove any entry. */
  canRemove: boolean;
}

interface CommentsSectionProps {
  thread: ThreadResult;
  copy: ThreadCopy;
  access: ThreadAccess;
  /** The tag beside each author's name, if any (threadContext.ts). */
  tagOf: (comment: Comment) => CommentTag | null;
  /** Above the composer, e.g. who may answer here. */
  intro?: ReactNode;
  /** In place of the composer for someone who can't post. */
  cannotPost: ReactNode;
  /** The number of entries beside the heading. */
  showCount?: boolean;
  /** Top-level entries newest first (a blog's comments) or oldest first (a query's answers). */
  order?: 'newest' | 'oldest';
  /** The longest entry accepted; a blog comment's by default. */
  maxLength?: number;
}

const toggled = (set: ReadonlySet<string>, id: string, on: boolean): ReadonlySet<string> => {
  if (set.has(id) === on) return set;
  const next = new Set(set);
  if (on) next.add(id);
  else next.delete(id);
  return next;
};

const EMPTY: ReadonlySet<string> = new Set();
const ZERO_WIDTH_SPACE = String.fromCharCode(0x200b);

/**
 * A full conversation: heading, composer and the threaded list, for a blog's comments or a
 * query's answers. Also renders the focused "continue thread" view when `?thread=<commentId>`
 * is present, which re-roots the conversation at that comment with fresh indentation.
 */
export function CommentsSection({
  thread,
  copy,
  access,
  tagOf,
  intro,
  cannotPost,
  showCount = false,
  order = 'newest',
  maxLength = COMMENT_MAX,
}: CommentsSectionProps) {
  const { comments, status, retry, post, remove } = thread;
  const tree = useMemo(() => buildCommentTree(comments, order), [comments, order]);
  const { canRemove } = access;
  const maxDepth = useMediaQuery(MEDIA.sm) ? 3 : 2;

  const [collapsed, setCollapsed] = useState(EMPTY);
  const [expanded, setExpanded] = useState(EMPTY);
  const [fresh, setFresh] = useState(EMPTY);
  const [replyingTo, setReplyingTo] = useState<string | null>(null);
  const [focusTarget, setFocusTarget] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');

  const [params] = useSearchParams();
  const focusId = params.get(THREAD_PARAM);
  const focusNode = focusId ? tree.byId.get(focusId) : undefined;

  const sectionRef = useRef<HTMLElement>(null);
  const bannerRef = useRef<HTMLParagraphElement>(null);
  const previousFocusId = useRef(focusId);

  const markPosted = useCallback((id: string, message: string) => {
    setFresh((prev) => toggled(prev, id, true));
    setFocusTarget(id);
    // An invisible trailing character makes a repeated message re-announce.
    setAnnouncement((prev) => (prev === message ? message + ZERO_WIDTH_SPACE : message));
  }, []);

  const postReply = useCallback(
    async (parentId: string, body: string) => {
      const reply = await post(parentId, body);
      setCollapsed((prev) => toggled(prev, parentId, false));
      setReplyingTo(null);
      markPosted(reply.id, 'Your reply has been posted.');
    },
    [post, markPosted],
  );

  const postTopLevel = async (body: string) => {
    const entry = await post(null, body);
    markPosted(entry.id, copy.postedMessage);
  };

  // Arriving from a feed row's comment pill (#conversation): bring the comments into view,
  // after the page has settled at its top (RootLayout).
  const { hash } = useLocation();
  // Arriving from a notification (#comment-<id>): that comment, with every reply list on the
  // way to it opened, so it is on the page however deep it sits.
  const linkedId = hash.startsWith(COMMENT_HASH) ? hash.slice(COMMENT_HASH.length) : null;
  const linkedPath = useMemo(() => {
    const path: string[] = [];
    let node = linkedId ? tree.byId.get(linkedId) : undefined;
    while (node?.comment.parentId) {
      path.push(node.comment.parentId);
      node = tree.byId.get(node.comment.parentId);
    }
    return path;
  }, [linkedId, tree.byId]);
  const shownExpanded = useMemo(
    () => (linkedPath.length === 0 ? expanded : new Set([...expanded, ...linkedPath])),
    [expanded, linkedPath],
  );
  const shownCollapsed = useMemo(
    () =>
      linkedPath.length === 0
        ? collapsed
        : new Set([...collapsed].filter((id) => !linkedPath.includes(id))),
    [collapsed, linkedPath],
  );
  const scrolledTo = useRef<string | null>(null);
  useEffect(() => {
    if (!linkedId || status !== 'ready' || scrolledTo.current === linkedId) return;
    scrolledTo.current = linkedId;
    const frame = requestAnimationFrame(() => {
      const el = document.getElementById(commentDomId(linkedId));
      if (el) {
        el.focus({ preventScroll: true });
        scrollIntoViewGently(el, 'center');
      } else if (sectionRef.current) {
        // Removed since: the conversation is the closest place.
        scrollIntoViewGently(sectionRef.current, 'start');
      }
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [linkedId, status]);
  useEffect(() => {
    if (hash !== `#${CONVERSATION_ID}`) return;
    const frame = requestAnimationFrame(() => {
      if (sectionRef.current) scrollIntoViewGently(sectionRef.current, 'start');
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [hash]);

  // Move focus to what was just posted, so it is announced and in view.
  useEffect(() => {
    if (!focusTarget) return;
    const el = document.getElementById(commentDomId(focusTarget));
    if (!el) return;
    el.focus({ preventScroll: true });
    scrollIntoViewGently(el, 'nearest');
  }, [focusTarget]);

  // Entering a focused thread: go to its top. Leaving: return to where we were.
  useEffect(() => {
    const previous = previousFocusId.current;
    previousFocusId.current = focusId;
    if (previous === focusId) return;
    if (focusId) {
      bannerRef.current?.focus({ preventScroll: true });
      if (sectionRef.current) scrollIntoViewGently(sectionRef.current, 'start');
    } else if (previous) {
      const el = document.getElementById(commentDomId(previous));
      if (!el) return;
      el.focus({ preventScroll: true });
      scrollIntoViewGently(el, 'center');
    }
  }, [focusId]);

  // Any live entry, for whoever may reply in this conversation.
  const canReply = useCallback(
    (commentId: string) => access.canReply && tree.byId.get(commentId)?.comment.removed === false,
    [access.canReply, tree.byId],
  );

  const ui = useMemo<ThreadUi>(
    () => ({
      copy,
      maxDepth,
      maxLength,
      tagOf,
      byId: tree.byId,
      collapsed: shownCollapsed,
      toggleCollapsed: (id) => {
        setCollapsed((prev) => toggled(prev, id, !shownCollapsed.has(id)));
      },
      expanded: shownExpanded,
      expand: (id) => {
        setExpanded((prev) => toggled(prev, id, true));
      },
      fresh,
      replyingTo,
      canReply,
      canRemove,
      removeComment: remove,
      openReply: setReplyingTo,
      closeReply: () => {
        setReplyingTo(null);
      },
      postReply,
      continueTo: (id) => ({
        search: `?${THREAD_PARAM}=${encodeURIComponent(id)}`,
      }),
    }),
    [
      copy,
      maxDepth,
      maxLength,
      tagOf,
      tree.byId,
      shownCollapsed,
      shownExpanded,
      fresh,
      replyingTo,
      canReply,
      canRemove,
      remove,
      postReply,
    ],
  );

  const [one, many] = copy.entryNoun;
  const total = plural(comments.length, one, many);
  const loading = status === 'loading';

  let body;
  if (status === 'error') {
    body = (
      <StateMessage
        role="alert"
        headingLevel="h3"
        title="Couldn’t load the conversation"
        action={
          <Button variant="subtle" onClick={retry}>
            Try again
          </Button>
        }
      >
        Check your connection and try again.
      </StateMessage>
    );
  } else if (loading && comments.length === 0) {
    body = <ThreadSkeleton />;
  } else if (focusId) {
    body = focusNode ? (
      <div>
        <div className="flex flex-wrap items-center justify-between gap-x-4 border border-border bg-bg px-4 py-1">
          <p ref={bannerRef} tabIndex={-1} className="py-2 text-sm text-text-muted">
            Viewing one thread from this conversation
          </p>
          <Link
            to={{ search: '' }}
            className="-mr-2 inline-flex min-h-11 items-center gap-1.5 px-2 text-sm font-medium text-accent hover:underline"
          >
            <ArrowLeftIcon />
            All {many}
          </Link>
        </div>
        <ul className="mt-6">
          <li>
            <CommentItem node={focusNode} depth={0} />
          </li>
        </ul>
      </div>
    ) : (
      <StateMessage
        headingLevel="h3"
        title="This thread isn’t available"
        action={
          <Link
            to={{ search: '' }}
            className="inline-flex min-h-11 items-center text-sm font-medium text-accent underline decoration-accent-soft underline-offset-4 hover:decoration-accent"
          >
            See all {many}
          </Link>
        }
      >
        It may have been removed, or the link is incomplete.
      </StateMessage>
    );
  } else if (tree.roots.length === 0) {
    body = (
      <StateMessage headingLevel="h3" title={copy.emptyTitle}>
        {copy.emptyBody}
      </StateMessage>
    );
  } else {
    body = (
      <>
        <p className="mb-1 text-xs text-text-muted">
          {order === 'newest' ? 'Newest first' : 'Oldest first'}
        </p>
        <ul className="divide-y divide-border border-t border-border">
          {tree.roots.map((root) => (
            <li key={root.comment.id} className="py-6 sm:py-7">
              <CommentItem node={root} depth={0} />
            </li>
          ))}
        </ul>
      </>
    );
  }

  return (
    <ThreadUiContext value={ui}>
      <section
        ref={sectionRef}
        id={CONVERSATION_ID}
        aria-labelledby="conversation-title"
        aria-busy={loading}
        className="scroll-mt-24"
      >
        <h2
          id="conversation-title"
          className="flex flex-wrap items-center gap-3 text-h3 sm:text-lead"
        >
          {copy.heading}
          {!loading && showCount && (
            <span className="rounded-full border border-border px-2.5 py-0.5 font-sans text-sm text-text-muted">
              {total}
            </span>
          )}
        </h2>

        {!focusId && (
          <div className="mt-5 mb-8">
            {intro}
            {access.canPost ? (
              <CommentComposer
                label={copy.composerLabel}
                placeholder={copy.composerPlaceholder}
                submitLabel={copy.composerSubmit}
                onSubmit={postTopLevel}
                maxLength={maxLength}
              />
            ) : (
              cannotPost
            )}
          </div>
        )}
        {focusId && <div className="mt-5" />}

        {body}

        <p role="status" className="sr-only">
          {announcement}
        </p>
      </section>
    </ThreadUiContext>
  );
}

function ThreadSkeleton() {
  return (
    <div className="flex flex-col gap-8 border-t border-border pt-6">
      <span className="sr-only">Loading the conversation…</span>
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex gap-3">
          <span className="size-9 shrink-0 animate-shimmer rounded-full bg-border/70" />
          <div className="flex-1">
            <Skeleton className="h-3 w-40 max-w-full" />
            <Skeleton className="mt-2 h-2.5 w-24" />
            <Skeleton className="mt-4 h-3 w-full" />
            <Skeleton className="mt-2 h-3 w-3/4" />
          </div>
        </div>
      ))}
    </div>
  );
}
