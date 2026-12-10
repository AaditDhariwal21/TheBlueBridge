import { useCallback, useMemo } from 'react';

import { canModerateQuery, canReplyToQuery, type Actor } from '../../auth/permissions';
import { CommentsSection } from '../../blogs/components/comments/CommentsSection';
import type { CommentTag, ThreadCopy } from '../../blogs/components/comments/threadContext';
import { JoinPrompt } from '../../blogs/components/shared/JoinPrompt';
import type { Comment } from '../../blogs/model/types';
import type { ThreadResult } from '../../blogs/state/hooks';
import { useBlogActor } from '../../blogs/state/viewer';
import { accessOf } from '../lib/access';
import { QUERY_RULES } from '../model/validation';
import type { Query } from '../model/types';

const ASKER_TAG: CommentTag = { kind: 'asker' };

/** Wording for the person who asked (follow-ups) and for whoever answers. */
function threadCopy(asker: boolean, topicTitle: string): ThreadCopy {
  const shared = {
    heading: 'Answers and replies',
    entryNoun: ['reply', 'replies'] as const,
    emptyTitle: 'No answers yet',
  };
  return asker
    ? {
        ...shared,
        composerLabel: 'Add a follow-up',
        composerPlaceholder: 'Add details, or say what you still need to know…',
        composerSubmit: 'Post follow-up',
        postedMessage: 'Your follow-up has been posted.',
        emptyBody: `The ambassadors of ${topicTitle} answer here, and you’ll be notified when they do.`,
      }
    : {
        ...shared,
        composerLabel: 'Answer this query',
        composerPlaceholder: 'Share what you know…',
        composerSubmit: 'Post answer',
        postedMessage: 'Your answer has been posted.',
        emptyBody: `The ambassadors of ${topicTitle} answer here.`,
      };
}

interface QueryThreadProps {
  query: Query;
  thread: ThreadResult;
}

/** A query's answers and replies, with the composer for whoever may reply. */
export function QueryThread({ query, thread }: QueryThreadProps) {
  const actor = useBlogActor();
  const access = accessOf(query);
  const askerId = query.author.id;
  const tagOf = useCallback(
    (comment: Comment): CommentTag | null => {
      if (comment.author?.id === askerId) return ASKER_TAG;
      return comment.authorRole === 'ambassador' || comment.authorRole === 'admin'
        ? { kind: 'role', role: comment.authorRole }
        : null;
    },
    [askerId],
  );
  const copy = useMemo(
    () => threadCopy(actor?.id === askerId, query.topic.title),
    [actor?.id, askerId, query.topic.title],
  );
  const canReply = canReplyToQuery(actor, access);

  return (
    <CommentsSection
      thread={thread}
      copy={copy}
      access={{ canPost: canReply, canReply, canRemove: canModerateQuery(actor, access) }}
      tagOf={tagOf}
      cannotPost={<CannotReply actor={actor} topicTitle={query.topic.title} />}
      showCount
      order="oldest"
      maxLength={QUERY_RULES.replyMax}
    />
  );
}

/** For anyone who can read but not reply: who replies here, or what their account needs. */
function CannotReply({ actor, topicTitle }: { actor: Actor | null; topicTitle: string }) {
  if (actor !== null && actor.status !== 'approved') return <JoinPrompt action="reply" />;
  return (
    <p className="border border-dashed border-border bg-surface px-4 py-4 text-sm text-text-muted">
      Only the person who asked and the ambassadors of {topicTitle} reply here.
    </p>
  );
}
