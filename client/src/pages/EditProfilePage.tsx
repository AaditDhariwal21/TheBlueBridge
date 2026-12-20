import { useState, type SubmitEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router';

import { Container } from '../components/layout/Container';
import { Section } from '../components/layout/Section';
import { Button } from '../components/ui/Button';
import { buttonClasses } from '../components/ui/buttonClasses';
import { useToast } from '../components/ui/toast';
import { updateProfile } from '../features/account/api';
import { useProfileOptions } from '../features/application/api';
import {
  StepFields,
  WeeklyHoursField,
  type UpdateDraft,
} from '../features/application/components/ApplicationSteps';
import {
  PROFILE_STEPS,
  STEPS,
  draftFromMe,
  toDraftField,
  toProfileInput,
  validateProfile,
  type ApplicationDraft,
  type DraftErrors,
} from '../features/application/model';
import { useAuth } from '../features/auth/authContext';
import { AUTH_PATHS, accountSectionPath } from '../features/auth/paths';
import { canEditProfile } from '../features/auth/permissions';
import type { Me } from '../features/auth/types';
import { useFocusFirstInvalid } from '../features/auth/useFocusFirstInvalid';
import { ApiError } from '../lib/api';

/**
 * An approved account edits her profile: every application answer except her email, mobile
 * number, role and (for ambassadors) categories, which keep their own review flow. Same
 * questions and rules as the application, on one page. Saved answers are live at once.
 * Rendered inside RequireAuth; anyone else goes back to their account.
 */
export function EditProfilePage() {
  const { state } = useAuth();
  if (state.status !== 'signedIn') return null;
  if (!canEditProfile(state.me)) return <Navigate to={AUTH_PATHS.account} replace />;
  return <EditProfile me={state.me} />;
}

const STEP_TITLE = Object.fromEntries(STEPS.map((step) => [step.id, step.title]));

function EditProfile({ me }: { me: Me }) {
  const { setMe } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const options = useProfileOptions();
  const ambassador = me.role === 'ambassador';
  // Her answers as they were when she opened the page; later profile refreshes don't reset them.
  const [draft, setDraft] = useState<ApplicationDraft>(() => draftFromMe(me));
  const [errors, setErrors] = useState<DraftErrors>({});
  const [attempted, setAttempted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formRef, focusFirstInvalid] = useFocusFirstInvalid<HTMLFormElement>();

  const update: UpdateDraft = (key, value) => {
    const next = { ...draft, [key]: value };
    setDraft(next);
    if (attempted) setErrors(validateProfile(next, ambassador));
  };

  const handleSubmit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    setAttempted(true);
    setFormError(null);
    const found = validateProfile(draft, ambassador);
    setErrors(found);
    if (Object.keys(found).length > 0) {
      focusFirstInvalid();
      return;
    }

    setSaving(true);
    try {
      setMe(await updateProfile(toProfileInput(draft, ambassador)));
      toast.success('Your profile has been saved.');
      void navigate(AUTH_PATHS.account);
    } catch (error) {
      showApiError(error);
    } finally {
      setSaving(false);
    }
  };

  const showApiError = (error: unknown) => {
    if (error instanceof ApiError && Object.keys(error.fields).length > 0) {
      const fieldErrors: DraftErrors = {};
      for (const [apiField, message] of Object.entries(error.fields)) {
        const field = toDraftField(apiField);
        if (field) fieldErrors[field] ??= message;
      }
      if (Object.keys(fieldErrors).length > 0) {
        setErrors(fieldErrors);
        focusFirstInvalid();
        return;
      }
    }
    setFormError(
      error instanceof ApiError && error.code === 'RATE_LIMITED'
        ? 'You’ve saved your profile many times in a short while. Please wait a few minutes and try again.'
        : error instanceof ApiError && error.status === 0
          ? 'Check your connection, then try again. Your changes are still here.'
          : 'Your profile couldn’t be saved. Please try again; your changes are still here.',
    );
  };

  const fieldProps = { draft, errors, update, options };

  return (
    <Section aria-labelledby="page-title" className="py-12 sm:py-16">
      <Container width="reading">
        <header>
          <p className="text-xs tracking-caps text-text-muted uppercase">Your account</p>
          <h1 id="page-title" className="mt-2 text-h1 tracking-tight motion-safe:animate-rise">
            Edit your profile
          </h1>
          <p className="mt-3 text-text-muted">
            Your changes show everywhere as soon as you save them. Your email address and mobile
            number can’t be changed here.
            {ambassador && (
              <>
                {' '}
                To change your categories, send a request from{' '}
                <Link
                  to={accountSectionPath('categories')}
                  className="text-text underline decoration-accent-2-soft underline-offset-4 hover:decoration-text"
                >
                  your account
                </Link>
                ; an admin reviews it.
              </>
            )}
          </p>
          <div
            aria-hidden="true"
            className="mt-6 h-px w-24 bg-linear-to-r from-accent-soft to-accent-2-soft"
          />
        </header>

        <form
          ref={formRef}
          noValidate
          aria-labelledby="page-title"
          aria-busy={saving || undefined}
          onSubmit={(e) => void handleSubmit(e)}
          className="mt-8 flex flex-col gap-6"
        >
          {PROFILE_STEPS.map((step) => (
            <section
              key={step}
              aria-labelledby={`profile-${step}`}
              className="flex flex-col gap-7 border border-border bg-surface p-5 sm:p-8"
            >
              <h2 id={`profile-${step}`} className="font-display text-h3">
                {STEP_TITLE[step]}
              </h2>
              <StepFields step={step} withoutPhone {...fieldProps} />
              {step === 'journey' && ambassador && <WeeklyHoursField {...fieldProps} />}
            </section>
          ))}

          {formError && (
            <p role="alert" className="border-l-2 border-danger pl-3 text-sm text-danger">
              {formError}
            </p>
          )}

          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <Link to={AUTH_PATHS.account} className={buttonClasses({ variant: 'outline' })}>
              Cancel
            </Link>
            <Button type="submit" aria-disabled={saving || undefined}>
              {saving ? 'Saving…' : 'Save profile'}
            </Button>
          </div>
        </form>
      </Container>
    </Section>
  );
}
