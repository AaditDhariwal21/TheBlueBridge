import { z } from 'zod';

import { QUERY_LIMITS } from '../../../../shared/limits.ts';
import { QUERY_STATUSES, QUERY_VISIBILITIES } from '../../db/schema.ts';
import { cursorParam } from '../../lib/cursor.ts';
import { multilineText, singleLineText } from '../../lib/validation.ts';

/** GET /queries: one tab (public or private), optionally one topic and one status. */
export const listQueriesQuery = z.strictObject({
  visibility: z
    .enum(QUERY_VISIBILITIES, { error: 'Choose public or private queries.' })
    .default('public'),
  topicId: z.uuid({ error: 'Choose a topic from the list.' }).optional(),
  status: z.enum(QUERY_STATUSES, { error: 'Choose answered or unanswered.' }).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: cursorParam.optional(),
});

/** GET /me/queries and /members/:id/queries. */
export const listActivityQuery = z.strictObject({
  limit: z.coerce.number().int().min(1).max(50).default(10),
  cursor: cursorParam.optional(),
});

/**
 * POST /queries. Visibility has no default: the asker always chooses, and it never changes
 * (there is no endpoint or field that updates it).
 */
export const askQueryBody = z.strictObject({
  topicId: z.uuid({ error: 'Choose a topic.' }),
  visibility: z.enum(QUERY_VISIBILITIES, { error: 'Choose who can see your query.' }),
  body: multilineText(1, QUERY_LIMITS.bodyMax, 'Write your query first.'),
});

/** POST /queries/:id/replies. */
export const replyBody = z.strictObject({
  /** The reply being replied to; null (or absent) to answer the query itself. */
  parentId: z.uuid({ error: 'That reply can’t be answered.' }).nullable().default(null),
  body: multilineText(1, QUERY_LIMITS.replyMax, 'Write something first.'),
});

/** POST /admin/query-topics. */
export const startTopicBody = z.strictObject({
  categoryId: z.uuid({ error: 'Choose a category.' }),
  title: singleLineText(
    QUERY_LIMITS.topicTitleMin,
    QUERY_LIMITS.topicTitleMax,
    'Give the topic a title.',
  ),
  description: multilineText(
    QUERY_LIMITS.topicDescriptionMin,
    QUERY_LIMITS.topicDescriptionMax,
    'Describe what people can ask here.',
  ),
});

export type ListQueriesInput = z.output<typeof listQueriesQuery>;
export type AskQueryInput = z.output<typeof askQueryBody>;
export type ReplyInput = z.output<typeof replyBody>;
export type StartTopicInput = z.output<typeof startTopicBody>;
