import { Link, useNavigate, useParams } from 'react-router';

import { usePageHead } from '../app/head';
import { Button } from '../components/ui/Button';
import { DeadEnd } from '../components/ui/DeadEnd';
import { StateMessage } from '../components/ui/StateMessage';
import { buttonClasses } from '../components/ui/buttonClasses';
import { ARTICLE_BODY } from '../features/blogs/components/article/articleBody';
import { ArticleHeader } from '../features/blogs/components/article/ArticleHeader';
import { ArticleSkeleton } from '../features/blogs/components/article/ArticleSkeleton';
import { BackLink } from '../features/blogs/components/shared/BackLink';
import { CategoryChip } from '../features/blogs/components/shared/CategoryChip';
import { LockIcon } from '../features/blogs/components/shared/Icons';
import { QueriesLayout } from '../features/queries/components/QueriesLayout';
import { QueryThread } from '../features/queries/components/QueryThread';
import { RemoveQuery } from '../features/queries/components/RemoveQuery';
import { StatusBadge, VisibilityBadge } from '../features/queries/components/QueryBadges';
import { queriesPath, QUERIES_PATH } from '../features/queries/lib/paths';
import { ANONYMOUS_AUTHOR, type Query } from '../features/queries/model/types';
import { useQueryPage } from '../features/queries/state/hooks';

/**
 * /queries/:queryId: a query with its answers and replies. One that doesn't exist and one the
 * viewer may not see look the same (the API answers 404 for both). The page's title and
 * description never carry the query's text.
 */
export function QueryPage() {
  const { queryId = '' } = useParams();
  const { query, status, retry, thread } = useQueryPage(queryId);
  const navigate = useNavigate();
  const backTo = query
    ? queriesPath({ tab: query.visibility, topicId: query.topic.id })
    : QUERIES_PATH;

  usePageHead(
    query
      ? {
          title: `${query.visibility === 'private' ? 'Private query' : 'Query'} in ${query.topic.title} | The Blue Bridge`,
          description: `A question in ${query.topic.title}, answered by the Blue Bridge’s ambassadors.`,
          noindex: true,
        }
      : status === 'missing'
        ? {
            title: 'Query not available | The Blue Bridge',
            description: 'This query is not available.',
            noindex: true,
          }
        : null,
  );

  return (
    <QueriesLayout
      header={
        <div className="flex flex-wrap items-center justify-between gap-x-4 pb-6 lg:pt-4">
          <BackLink fallback={backTo} label="Back to Ask the Community" />
          {query && (
            <RemoveQuery query={query} onRemoved={() => void navigate(backTo, { replace: true })} />
          )}
        </div>
      }
    >
      {query ? (
        <>
          <QueryArticle query={query} />
          <div className="mt-12 border-t border-border pt-8">
            <QueryThread query={query} thread={thread} />
          </div>
        </>
      ) : status === 'missing' ? (
        <MissingQuery />
      ) : status === 'error' ? (
        <StateMessage
          role="alert"
          headingLevel="h1"
          title="This query didn’t load"
          action={
            <Button variant="subtle" onClick={retry}>
              Try again
            </Button>
          }
        >
          Check your connection and try again.
        </StateMessage>
      ) : (
        <ArticleSkeleton label="Loading query…" />
      )}
    </QueriesLayout>
  );
}

/** The question, laid out as a blog is. */
function QueryArticle({ query }: { query: Query }) {
  const { author, topic } = query;
  const isPrivate = query.visibility === 'private';
  return (
    <article aria-labelledby="page-title">
      <ArticleHeader
        title={`${isPrivate ? 'Private query' : 'Query'} in ${topic.title}`}
        author={author ?? ANONYMOUS_AUTHOR}
        createdAt={query.createdAt}
        {...(author && { role: author.role })}
      >
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <CategoryChip category={topic.category} />
          <VisibilityBadge visibility={query.visibility} />
          <StatusBadge status={query.status} />
        </div>
        {isPrivate && (
          <p className="mt-4 flex gap-2 border border-border bg-surface px-3 py-2 text-sm text-text-muted">
            <LockIcon className="mt-0.5 size-4 shrink-0 text-text" />
            <span>
              Only {query.mine ? 'you' : 'the person who asked'}, the ambassadors of {topic.title}{' '}
              and admins can see this query and its answers.
            </span>
          </p>
        )}
        {query.anonymous && query.mine && (
          <p className="mt-4 flex gap-2 border border-border bg-surface px-3 py-2 text-sm text-text-muted">
            <span>
              <strong className="font-medium text-text">
                Posted anonymously, only you can see this is yours.
              </strong>{' '}
              Your replies under it are anonymous too.
            </span>
          </p>
        )}
      </ArticleHeader>
      <div className={ARTICLE_BODY}>
        <p className="text-reading wrap-break-word whitespace-pre-line text-text">{query.body}</p>
      </div>
    </article>
  );
}

/** Missing, removed, or private and not the viewer's to see: all the same to her. */
function MissingQuery() {
  return (
    <DeadEnd
      headingLevel="h1"
      title="This query isn’t available"
      actions={
        <Link to={QUERIES_PATH} className={buttonClasses()}>
          See all topics
        </Link>
      }
    >
      <p>It may have been removed, or the link is incomplete.</p>
    </DeadEnd>
  );
}
