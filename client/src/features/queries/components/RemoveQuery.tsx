import { useState } from 'react';

import { ConfirmDialog } from '../../../components/ui/ConfirmDialog';
import { dangerTextClasses } from '../../../components/ui/buttonClasses';
import { useToast } from '../../../components/ui/toast';
import { canModerateQuery } from '../../auth/permissions';
import { useBlogActor } from '../../blogs/state/viewer';
import { accessOf } from '../lib/access';
import type { Query } from '../model/types';
import { useRemoveQuery } from '../state/hooks';

interface RemoveQueryProps {
  query: Query;
  onRemoved?: () => void;
}

/** Moderators of its topic: removes the query with its answers. */
export function RemoveQuery({ query, onRemoved }: RemoveQueryProps) {
  const actor = useBlogActor();
  const removeQuery = useRemoveQuery();
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);

  if (!canModerateQuery(actor, accessOf(query, actor?.id ?? null))) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setConfirming(true);
        }}
        aria-haspopup="dialog"
        className={dangerTextClasses('-mr-2')}
      >
        Remove query
      </button>
      <ConfirmDialog
        open={confirming}
        title="Remove this query?"
        tone="danger"
        confirmLabel="Remove query"
        busyLabel="Removing…"
        onClose={() => {
          setConfirming(false);
        }}
        onConfirm={async () => {
          await removeQuery(query);
          toast.success('The query was removed.');
          onRemoved?.();
        }}
      >
        <p>The query and every answer and reply under it will no longer be shown to anyone.</p>
      </ConfirmDialog>
    </>
  );
}
