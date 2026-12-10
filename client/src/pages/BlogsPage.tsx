import { useState } from 'react';

import { useToast } from '../components/ui/toast';
import { BlogComposer } from '../features/blogs/components/composer/BlogComposer';
import { WriteBlogEntry } from '../features/blogs/components/composer/WriteBlogButtons';
import { BlogFeed } from '../features/blogs/components/feed/BlogFeed';
import { BlogsLayout } from '../features/blogs/components/shared/BlogsLayout';
import { FeedHeader } from '../features/blogs/components/shared/FeedHeader';
import { QUERIES_PATH } from '../features/queries/lib/paths';
import { MEDIA, useMediaQuery } from '../lib/useMediaQuery';

export function BlogsPage() {
  const isDesktop = useMediaQuery(MEDIA.lg);
  const [composerOpen, setComposerOpen] = useState(false);
  const toast = useToast();

  const openComposer = () => {
    setComposerOpen(true);
  };
  const write = (variant: 'pill' | 'fab') => (
    <WriteBlogEntry variant={variant} onWrite={openComposer} composerOpen={composerOpen} />
  );

  return (
    <BlogsLayout
      isFeed
      header={
        <FeedHeader
          title="Blogs"
          subtitle="Stories, lessons and advice from the women of Jodhpur."
          link={{ to: QUERIES_PATH, label: 'Have a question? Ask our ambassadors' }}
        />
      }
    >
      {isDesktop ? (
        <BlogFeed writeAction={write('pill')} emptyAction={write('pill')} />
      ) : (
        <>
          <div className="pb-24">
            <BlogFeed emptyAction={write('pill')} />
          </div>
          {write('fab')}
        </>
      )}

      <BlogComposer
        open={composerOpen}
        onClose={() => {
          setComposerOpen(false);
        }}
        onPublished={() => {
          setComposerOpen(false);
          toast.success('Your blog is published.');
          // The new row animates in, takes focus and scrolls into view.
        }}
      />
    </BlogsLayout>
  );
}
