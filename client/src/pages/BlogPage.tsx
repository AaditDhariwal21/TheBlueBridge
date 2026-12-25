import { useCallback, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';

import { usePageHead } from '../app/head';
import { Button } from '../components/ui/Button';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { DeadEnd } from '../components/ui/DeadEnd';
import { StateMessage } from '../components/ui/StateMessage';
import { buttonClasses, dangerTextClasses } from '../components/ui/buttonClasses';
import { useToast } from '../components/ui/toast';
import { canComment, canModerate } from '../features/auth/permissions';
import { ArticleSkeleton } from '../features/blogs/components/article/ArticleSkeleton';
import { BlogArticle } from '../features/blogs/components/article/BlogArticle';
import { ReadingProgress } from '../features/blogs/components/article/ReadingProgress';
import { CommentsSection } from '../features/blogs/components/comments/CommentsSection';
import {
  BLOG_COMMENTS_COPY,
  type CommentTag,
} from '../features/blogs/components/comments/threadContext';
import { BackLink } from '../features/blogs/components/shared/BackLink';
import { BlogsLayout } from '../features/blogs/components/shared/BlogsLayout';
import { JoinPrompt } from '../features/blogs/components/shared/JoinPrompt';
import { BLOGS_PATH } from '../features/blogs/lib/paths';
import { summarise } from '../features/blogs/lib/text';
import type { Blog, Comment } from '../features/blogs/model/types';
import { useBlog, useDeleteBlog, useThread } from '../features/blogs/state/hooks';
import { useBlogActor } from '../features/blogs/state/viewer';

const DESCRIPTION_LENGTH = 155;

export function BlogPage() {
  const { blogId = '' } = useParams();
  const { data: blog, status, retry } = useBlog(blogId);
  const articleRef = useRef<HTMLElement>(null);

  usePageHead(
    blog
      ? {
          title: `${blog.title} | The Blue Bridge`,
          description: summarise(blog.body ?? blog.excerpt, DESCRIPTION_LENGTH),
        }
      : status === 'missing'
        ? {
            title: 'Article not available | The Blue Bridge',
            description: 'This article is no longer available.',
            noindex: true,
          }
        : null,
  );

  return (
    <BlogsLayout
      header={
        <div className="flex flex-wrap items-center justify-between gap-x-4 pb-6 lg:pt-4">
          <BackLink fallback={BLOGS_PATH} label="Back to Insights" />
          {blog && <RemoveBlog blog={blog} />}
        </div>
      }
    >
      <div>
        {blog ? (
          <>
            <ReadingProgress target={articleRef} />
            <BlogArticle ref={articleRef} blog={blog} />
            {/* A rule, then the conversation on the page itself (as on a query's page). */}
            <div className="mt-12 border-t border-border pt-8">
              <BlogComments blog={blog} />
            </div>
          </>
        ) : status === 'missing' ? (
          <DeadEnd
            headingLevel="h1"
            title="This article is no longer available"
            actions={
              <Link to={BLOGS_PATH} className={buttonClasses()}>
                Back to the feed
              </Link>
            }
          >
            <p>It may have been removed by its author or a moderator, or the link is incomplete.</p>
          </DeadEnd>
        ) : status === 'error' ? (
          <StateMessage
            role="alert"
            headingLevel="h1"
            title="This article didn’t load"
            action={
              <Button variant="subtle" onClick={retry}>
                Try again
              </Button>
            }
          >
            Check your connection and try again.
          </StateMessage>
        ) : (
          <ArticleSkeleton label="Loading article…" />
        )}
      </div>
    </BlogsLayout>
  );
}

/** Moderators only: removes the blog after a confirmation, then returns to the feed. */
function RemoveBlog({ blog }: { blog: Blog }) {
  const actor = useBlogActor();
  const deleteBlog = useDeleteBlog();
  const navigate = useNavigate();
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);

  if (
    !canModerate(
      actor,
      blog.categories.map((category) => category.id),
    )
  )
    return null;

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setConfirming(true);
        }}
        aria-haspopup="dialog"
        className={dangerTextClasses('-mr-2')}
      >
        Remove article
      </button>
      <ConfirmDialog
        open={confirming}
        title="Remove this article?"
        tone="danger"
        confirmLabel="Remove article"
        busyLabel="Removing…"
        onClose={() => {
          setConfirming(false);
        }}
        onConfirm={async () => {
          await deleteBlog(blog.id);
          setConfirming(false);
          toast.success('The article was removed.');
          void navigate(BLOGS_PATH, { replace: true });
        }}
      >
        <p>
          <strong className="font-medium text-text">{blog.title}</strong> will disappear from the
          feed, along with its comments. This can’t be undone.
        </p>
      </ConfirmDialog>
    </>
  );
}

const AUTHOR_TAG: CommentTag = { kind: 'author' };

/** The blog's comments: any approved member comments and replies; its moderators remove. */
function BlogComments({ blog }: { blog: Blog }) {
  const thread = useThread(blog.id);
  const actor = useBlogActor();
  const authorId = blog.author.id;
  const tagOf = useCallback(
    (comment: Comment) => (comment.author?.id === authorId ? AUTHOR_TAG : null),
    [authorId],
  );
  const categoryIds = blog.categories.map((category) => category.id);
  return (
    <CommentsSection
      thread={thread}
      copy={BLOG_COMMENTS_COPY}
      access={{
        canPost: canComment(actor),
        canReply: canComment(actor),
        canRemove: canModerate(actor, categoryIds),
      }}
      tagOf={tagOf}
      cannotPost={<JoinPrompt action="comment" />}
      showCount
    />
  );
}
