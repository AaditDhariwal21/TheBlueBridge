import type { Category } from '../../categories/types';

/** A topic's heading: its own title, or "Finance Queries" when that is just its category's name. */
export function topicTitle({ title, category }: { title: string; category: Category }): string {
  return title.toLowerCase() === category.name.toLowerCase() ? `${category.name} Queries` : title;
}
