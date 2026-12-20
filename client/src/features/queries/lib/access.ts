import type { QueryAccess } from '../../auth/permissions';
import { ANONYMOUS_AUTHOR, type Query } from '../model/types';

/**
 * What the permission rules need to know about a query, for `viewerId`. Whether she asked it
 * comes from the API (`mine`): an anonymous query carries no author id.
 */
export const accessOf = (query: Query, viewerId: string | null): QueryAccess => ({
  authorId: query.mine && viewerId !== null ? viewerId : (query.author?.id ?? ANONYMOUS_AUTHOR.id),
  categoryId: query.topic.category.id,
  visibility: query.visibility,
});
