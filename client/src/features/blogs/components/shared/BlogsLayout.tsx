import { useEffect, type ReactNode } from 'react';

import { preloadRoute } from '../../../../app/routes';
import { QUERIES_PATH } from '../../../queries/lib/paths';
import { BLOGS_PATH, blogPath } from '../../lib/paths';
import { ColumnsLayout } from './ColumnsLayout';
import { HowBlogsWork } from './HowBlogsWork';
import { PointerCard } from './PointerCard';

interface BlogsLayoutProps {
  header: ReactNode;
  children: ReactNode;
  /** The feed: a pointer to Queries on the right. */
  isFeed?: boolean;
}

/** The frame of every Blogs page (ColumnsLayout): "How Blogs Work" on the left. */
export function BlogsLayout({ header, children, isFeed = false }: BlogsLayoutProps) {
  // Warm the pages a click away, so following a link never shows a blank fallback.
  useEffect(() => {
    preloadRoute(BLOGS_PATH);
    preloadRoute(blogPath('preload'));
    preloadRoute(QUERIES_PATH);
  }, []);

  return (
    <ColumnsLayout
      header={header}
      left={{ label: 'How Blogs Work', content: <HowBlogsWork /> }}
      {...(isFeed && {
        right: {
          label: 'Ask our ambassadors',
          content: (
            <PointerCard
              title="Have a question?"
              text="Ask our ambassadors in Queries, publicly or privately."
              to={QUERIES_PATH}
              action="Ask our ambassadors"
            />
          ),
        },
      })}
    >
      {children}
    </ColumnsLayout>
  );
}
