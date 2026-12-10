import { useState } from 'react';
import { useNavigate } from 'react-router';

import { Avatar } from '../../../components/ui/Avatar';
import { buttonClasses } from '../../../components/ui/buttonClasses';
import { useToast } from '../../../components/ui/toast';
import { canAskQuery } from '../../auth/permissions';
import { JoinPrompt } from '../../blogs/components/shared/JoinPrompt';
import { useBlogActor, useViewerAuthor } from '../../blogs/state/viewer';
import { queriesPath } from '../lib/paths';
import type { QueryTopic } from '../model/types';
import { AskQueryDialog } from './AskQueryDialog';

/**
 * The one way to ask, on a topic's page: a wide box that reads like the start of the question
 * and opens the dialog, for approved accounts; for anyone else, what they need to do first.
 * After posting, the topic shows the tab the query is in.
 */
export function AskQueryButton({ topic }: { topic: QueryTopic }) {
  const viewer = useViewerAuthor();
  const actor = useBlogActor();
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const toast = useToast();

  if (!canAskQuery(actor)) {
    return <JoinPrompt action="ask a query" />;
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
        }}
        aria-haspopup="dialog"
        aria-expanded={open}
        className="group flex w-full items-center gap-3 border border-border bg-surface px-4 py-4 text-left transition-colors hover:border-primary sm:px-6"
      >
        {viewer && <Avatar user={viewer} />}
        <span className="min-w-0 flex-1 text-text-muted">
          Ask the {topic.category.name} ambassadors…
        </span>
        <span className={buttonClasses({ size: 'sm', className: 'shrink-0' })}>Ask</span>
      </button>
      <AskQueryDialog
        open={open}
        topic={topic}
        onClose={() => {
          setOpen(false);
        }}
        onAsked={(query) => {
          setOpen(false);
          toast.success(
            query.visibility === 'private'
              ? 'Your private query is posted.'
              : 'Your query is posted.',
          );
          void navigate(queriesPath({ tab: query.visibility, topicId: query.topic.id }));
        }}
      />
    </>
  );
}
