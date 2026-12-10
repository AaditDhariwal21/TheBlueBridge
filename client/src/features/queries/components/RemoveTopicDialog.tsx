import { ConfirmDialog } from '../../../components/ui/ConfirmDialog';
import { useToast } from '../../../components/ui/toast';
import { ADMIN_REASON_MAX } from '../../admin/rules';
import type { QueryTopic } from '../model/types';
import { useRemoveTopic } from '../state/hooks';

interface RemoveTopicDialogProps {
  /** The topic to remove; null when closed. */
  topic: QueryTopic | null;
  onClose: () => void;
}

/** Admins: confirms removing a whole topic, says what goes with it, takes a reason. */
export function RemoveTopicDialog({ topic, onClose }: RemoveTopicDialogProps) {
  const removeTopic = useRemoveTopic();
  const toast = useToast();

  return (
    <ConfirmDialog
      open={topic !== null}
      title="Remove this topic?"
      tone="danger"
      confirmLabel="Remove topic"
      busyLabel="Removing…"
      reason={{ label: 'Reason', max: ADMIN_REASON_MAX }}
      onClose={onClose}
      onConfirm={async (reason) => {
        if (!topic) return;
        await removeTopic(topic.id, reason);
        toast.success(`“${topic.title}” was removed.`);
        onClose();
      }}
    >
      {topic && (
        <>
          <p>
            <strong className="font-medium text-text">{topic.title}</strong> and every query in it,
            public and private, with all their answers, will no longer be shown to anyone.
          </p>
          <p className="mt-2">
            The {topic.category.name} category becomes free for a new topic. The removal is recorded
            in the activity log.
          </p>
        </>
      )}
    </ConfirmDialog>
  );
}
