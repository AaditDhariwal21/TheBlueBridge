import { QUERY_LIMITS } from '../../../../../shared/limits';
import { normaliseText } from '../../blogs/model/validation';
import type { NewQueryInput, NewTopicInput, QueryVisibility } from './types';

/**
 * Input rules from shared/limits.ts (the server validates with the same numbers). Client-side
 * checks are for feedback only; the API validates again.
 */
export const QUERY_RULES = QUERY_LIMITS;

export interface QueryDraft {
  /** Null until the asker chooses: nothing is preselected. */
  visibility: QueryVisibility | null;
  /** Only counts for a public query; a private one is never anonymous. */
  anonymous: boolean;
  body: string;
}

export type QueryDraftErrors = Partial<Record<keyof NewQueryInput, string>>;

export function validateQueryDraft(draft: QueryDraft): {
  values: Omit<NewQueryInput, 'topicId'> | null;
  errors: QueryDraftErrors;
} {
  const body = normaliseText(draft.body);
  const errors: QueryDraftErrors = {};
  if (draft.visibility === null) errors.visibility = 'Choose who can see your query.';
  if (!body) errors.body = 'Write your query first.';
  else if (body.length > QUERY_RULES.bodyMax)
    errors.body = `Please keep it under ${QUERY_RULES.bodyMax.toLocaleString('en-IN')} characters.`;

  const { visibility } = draft;
  return {
    values:
      Object.keys(errors).length === 0 && visibility !== null
        ? { visibility, anonymous: draft.anonymous && visibility === 'public', body }
        : null,
    errors,
  };
}

export type TopicDraft = NewTopicInput;
export type TopicDraftErrors = Partial<Record<keyof TopicDraft, string>>;

const singleLine = (value: string) => value.replace(/\s+/g, ' ').trim();

export function validateTopicDraft(draft: TopicDraft): {
  values: NewTopicInput | null;
  errors: TopicDraftErrors;
} {
  const title = singleLine(draft.title);
  const description = normaliseText(draft.description);
  const errors: TopicDraftErrors = {};
  const r = QUERY_RULES;

  if (!draft.categoryId) errors.categoryId = 'Please choose a category.';

  if (!title) errors.title = 'Please add a title.';
  else if (title.length < r.topicTitleMin)
    errors.title = `Use at least ${r.topicTitleMin} characters.`;
  else if (title.length > r.topicTitleMax)
    errors.title = `Keep the title under ${r.topicTitleMax} characters.`;

  if (!description) errors.description = 'Say what people can ask here.';
  else if (description.length < r.topicDescriptionMin)
    errors.description = `Use at least ${r.topicDescriptionMin} characters.`;
  else if (description.length > r.topicDescriptionMax)
    errors.description = `Keep this under ${r.topicDescriptionMax} characters.`;

  return {
    values:
      Object.keys(errors).length === 0
        ? { categoryId: draft.categoryId, title, description }
        : null,
    errors,
  };
}
