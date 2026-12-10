import type { QueryAccess } from '../../auth/permissions';
import type { Query } from '../model/types';

/** What the permission rules need to know about a query. */
export const accessOf = (query: Query): QueryAccess => ({
  authorId: query.author.id,
  categoryId: query.topic.category.id,
  visibility: query.visibility,
});
