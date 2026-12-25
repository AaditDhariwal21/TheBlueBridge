import { useEffect, type ReactNode } from 'react';

import { preloadRoute } from '../../../app/routes';
import { ColumnsLayout, type SidePanel } from '../../blogs/components/shared/ColumnsLayout';
import { BLOGS_PATH } from '../../blogs/lib/paths';
import { queriesPath, QUERIES_PATH, queryPath } from '../lib/paths';
import { HowQueriesWork } from './HowQueriesWork';

interface QueriesLayoutProps {
  header: ReactNode;
  /** On the right; a query's own page has none, like a blog's. */
  right?: SidePanel;
  children: ReactNode;
}

/** The frame of every Queries page (ColumnsLayout, as on Blogs): "How to Ask the Community" on the left. */
export function QueriesLayout({ header, right, children }: QueriesLayoutProps) {
  // Warm the pages a click away, so following a link never shows a blank fallback.
  useEffect(() => {
    preloadRoute(QUERIES_PATH);
    preloadRoute(queriesPath({ tab: 'public', topicId: 'preload' }));
    preloadRoute(queryPath('preload'));
    preloadRoute(BLOGS_PATH);
  }, []);

  return (
    <ColumnsLayout
      header={header}
      left={{ label: 'How to Ask the Community', content: <HowQueriesWork /> }}
      {...(right && { right })}
    >
      {children}
    </ColumnsLayout>
  );
}
