import { useId, useRef, useState, type ChangeEvent, type DragEvent, type ReactNode } from 'react';

import { AVATAR_LIMITS } from '../../../../../shared/limits';
import { Avatar } from '../../../components/ui/Avatar';
import { Button } from '../../../components/ui/Button';
import { dangerTextClasses } from '../../../components/ui/buttonClasses';
import { Dialog } from '../../../components/ui/Dialog';
import { DialogHeader } from '../../../components/ui/DialogHeader';
import { useToast } from '../../../components/ui/toast';
import { ApiError } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { useAuth } from '../../auth/authContext';
import type { Me } from '../../auth/types';
import { removeAvatar, uploadAvatar } from '../api';

const MAX_MB = AVATAR_LIMITS.maxBytes / (1024 * 1024);
const ACCEPT = AVATAR_LIMITS.mimeTypes.join(',');

/**
 * The large avatar on the account page with a pencil button on its corner, beside `children`
 * (her name). The pencil opens the photo dialog.
 */
export function AvatarEditor({ me, children }: { me: Me; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex items-center gap-4 sm:gap-5">
      <div className="relative shrink-0">
        <Avatar user={me} size="2xl" />
        <button
          type="button"
          onClick={() => {
            setOpen(true);
          }}
          aria-haspopup="dialog"
          aria-label={me.avatarUrl ? 'Change your profile photo' : 'Add a profile photo'}
          title={me.avatarUrl ? 'Change photo' : 'Add photo'}
          className="absolute -right-1.5 -bottom-1.5 grid size-9 place-items-center rounded-full border-2 border-surface bg-primary text-on-primary transition-colors hover:bg-accent sm:size-10"
        >
          <PencilIcon />
        </button>
      </div>
      <div className="min-w-0 flex-1">{children}</div>
      <PhotoDialog
        me={me}
        open={open}
        onClose={() => {
          setOpen(false);
        }}
      />
    </div>
  );
}

interface PhotoDialogProps {
  me: Me;
  open: boolean;
  onClose: () => void;
}

/**
 * Choose a photo (click or drop), checked here for type and size, see it as it will be cropped
 * (a centred circle), then save; or remove the current one, confirmed in place. Stays open
 * while saving and shows failures inside.
 */
function PhotoDialog({ me, open, onClose }: PhotoDialogProps) {
  const headingId = useId();
  const [busy, setBusy] = useState(false);
  const close = () => {
    if (!busy) onClose();
  };
  return (
    <Dialog open={open} onClose={close} labelledBy={headingId} dismissible={!busy}>
      <DialogHeader id={headingId} title="Profile photo" onClose={close} closeDisabled={busy} />
      {/* Mounted only while open: every opening starts afresh. */}
      {open && <PhotoForm me={me} busy={busy} setBusy={setBusy} onDone={onClose} />}
    </Dialog>
  );
}

function PhotoForm({
  me,
  busy,
  setBusy,
  onDone,
}: {
  me: Me;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  onDone: () => void;
}) {
  const { setMe } = useAuth();
  const toast = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const hintId = useId();
  const errorId = useId();
  const [preview, setPreview] = useState<{ file: File; url: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [confirmingRemove, setConfirmingRemove] = useState(false);

  const take = async (file: File | undefined) => {
    if (!file) return;
    const problem = checkFile(file);
    setError(problem);
    if (problem) return;
    try {
      setPreview({ file, url: await readAsDataUrl(file) });
    } catch {
      setError('This image couldn’t be opened. Try another one.');
    }
  };

  const run = async (task: () => Promise<Me>, success: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      setMe(await task());
      toast.success(success);
      onDone();
    } catch (failure) {
      setError(
        failure instanceof ApiError
          ? (failure.fields.avatar ?? failure.message)
          : 'That didn’t work. Please try again.',
      );
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    if (preview) void run(() => uploadAvatar(preview.file), 'Your photo is updated.');
  };
  const remove = () => {
    void run(removeAvatar, 'Your photo is removed.');
  };

  return (
    <div aria-busy={busy || undefined} className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 flex-col items-center gap-5 overflow-y-auto overscroll-contain px-gutter py-6 sm:px-6">
        <Avatar user={me} src={preview?.url} size="2xl" className={cn(busy && 'opacity-60')} />

        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT}
          className="hidden"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(event: ChangeEvent<HTMLInputElement>) => {
            const file = event.target.files?.[0];
            event.target.value = ''; // choosing the same file again still fires a change
            void take(file);
          }}
        />
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          onDragOver={(event: DragEvent) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => {
            setDragging(false);
          }}
          onDrop={(event: DragEvent) => {
            event.preventDefault();
            setDragging(false);
            void take(event.dataTransfer.files[0]);
          }}
          aria-describedby={cn(hintId, error && errorId)}
          aria-disabled={busy || undefined}
          className={cn(
            'flex w-full flex-col items-center gap-2 border border-dashed px-4 py-6 text-center transition-colors',
            dragging
              ? 'border-accent bg-accent-soft/10'
              : 'border-border-strong bg-bg hover:border-primary',
          )}
        >
          <span
            aria-hidden="true"
            className="grid size-10 place-items-center border border-border bg-surface text-accent"
          >
            <UploadIcon />
          </span>
          <span className="font-medium">
            {preview ? 'Choose a different photo' : 'Choose a photo'}
          </span>
          <span id={hintId} className="text-sm text-text-muted">
            JPEG, PNG or WebP, up to {MAX_MB} MB. It’s cropped to a square, centred.
            <span className="hidden sm:inline"> You can also drop it here.</span>
          </span>
        </button>

        {error && (
          <p
            id={errorId}
            role="alert"
            className="w-full border-l-2 border-danger pl-3 text-sm text-danger"
          >
            {error}
          </p>
        )}
      </div>

      <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border px-gutter py-4 sm:px-6">
        {confirmingRemove ? (
          <>
            <p className="text-sm">Remove your photo? Your initials will show instead.</p>
            <div className="flex gap-3">
              <Button
                variant="outline"
                onClick={() => {
                  setConfirmingRemove(false);
                }}
                aria-disabled={busy || undefined}
              >
                Keep it
              </Button>
              <Button variant="danger" onClick={remove} aria-disabled={busy || undefined}>
                {busy ? 'Removing…' : 'Remove photo'}
              </Button>
            </div>
          </>
        ) : (
          <>
            {me.avatarUrl && !preview ? (
              <button
                type="button"
                onClick={() => {
                  setConfirmingRemove(true);
                }}
                className={dangerTextClasses('-ml-2')}
              >
                Remove photo
              </button>
            ) : (
              <span />
            )}
            <div className="flex gap-3">
              <Button variant="outline" onClick={onDone} aria-disabled={busy || undefined}>
                Cancel
              </Button>
              <Button onClick={save} aria-disabled={!preview || busy || undefined}>
                {busy ? 'Saving…' : 'Save photo'}
              </Button>
            </div>
          </>
        )}
      </footer>
    </div>
  );
}

/** Quick feedback before uploading; the server decides from the file's content. */
function checkFile(file: File): string | null {
  if (!(AVATAR_LIMITS.mimeTypes as readonly string[]).includes(file.type)) {
    return 'Choose a JPEG, PNG or WebP image.';
  }
  if (file.size > AVATAR_LIMITS.maxBytes) return `Choose an image under ${MAX_MB} MB.`;
  return null;
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Unreadable file'));
    };
    reader.onerror = () => {
      reject(reader.error ?? new Error('Unreadable file'));
    };
    reader.readAsDataURL(file);
  });
}

function PencilIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinejoin="round"
      className="size-4"
    >
      <path d="M4 20h4L19 9l-4-4L4 16v4Z" />
      <path d="m13.5 6.5 4 4" />
    </svg>
  );
}

function UploadIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="size-5"
    >
      <path d="M12 15V4m0 0L7.5 8.5M12 4l4.5 4.5" />
      <path d="M4 15v4h16v-4" />
    </svg>
  );
}
