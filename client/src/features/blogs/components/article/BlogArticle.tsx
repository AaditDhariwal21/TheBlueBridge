import type { Ref } from 'react';

import { keepDashTogether, toParagraphs } from '../../lib/text';
import type { Blog } from '../../model/types';
import { CategoryChip } from '../shared/CategoryChip';
import { ClockIcon } from '../shared/Icons';
import { ShareButton } from '../shared/ShareButton';
import { ARTICLE_BODY } from './articleBody';
import { ArticleHeader } from './ArticleHeader';
import { RichText } from './RichText';

/**
 * The full blog for reading: a large title (the page's h1) and the author block (photo or
 * initials, name, occupation, date, reading time, "Copy link", categories) and the body at
 * 18px with generous line height, all across the full width of the page column.
 */
export function BlogArticle({ blog, ref }: { blog: Blog; ref?: Ref<HTMLElement> }) {
  return (
    <article ref={ref} aria-labelledby="page-title">
      <ArticleHeader
        title={keepDashTogether(blog.title)}
        author={blog.author}
        createdAt={blog.createdAt}
        meta={
          <span className="inline-flex items-center gap-1.5">
            <ClockIcon />
            {blog.readTimeMinutes} min read
          </span>
        }
        action={<ShareButton blogId={blog.id} />}
      >
        {blog.categories.length > 0 && (
          <ul aria-label="Categories" className="mt-5 flex flex-wrap gap-2">
            {blog.categories.map((category) => (
              <li key={category.id} className="max-w-full min-w-0">
                <CategoryChip category={category} />
              </li>
            ))}
          </ul>
        )}
      </ArticleHeader>

      <div className={ARTICLE_BODY}>
        {blog.content ? (
          <RichText doc={blog.content} className="text-reading" />
        ) : (
          <div className="rich-text text-reading">
            {toParagraphs(blog.body ?? blog.excerpt).map((paragraph, i) => (
              <p key={i}>{paragraph}</p>
            ))}
          </div>
        )}
      </div>

      <div aria-hidden="true" className="mt-12 flex items-center gap-2">
        <span className="size-1.5 rounded-full bg-accent-soft" />
        <span className="h-px w-16 bg-linear-to-r from-accent-soft to-accent-2-soft" />
        <span className="size-1.5 rounded-full bg-accent-2-soft" />
      </div>
    </article>
  );
}
