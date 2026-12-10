import { Skeleton } from '../../../../components/ui/Skeleton';
import { ARTICLE_BODY } from './articleBody';

/** A blog's or a query's page while it loads. */
export function ArticleSkeleton({ label }: { label: string }) {
  return (
    <div aria-busy="true">
      <span className="sr-only">{label}</span>
      <Skeleton className="h-10 w-11/12" />
      <Skeleton className="mt-3 h-10 w-2/3" />
      <div className="mt-7 flex items-center gap-4">
        <Skeleton className="size-14 shrink-0 rounded-full" />
        <div className="flex-1">
          <Skeleton className="h-3.5 w-36" />
          <Skeleton className="mt-2 h-3 w-28" />
          <Skeleton className="mt-2 h-3 w-40" />
        </div>
      </div>
      <div className={ARTICLE_BODY}>
        <div className="space-y-3">
          {['w-full', 'w-full', 'w-11/12', 'w-full', 'w-3/4'].map((w, i) => (
            <Skeleton key={i} className={`h-4 ${w}`} />
          ))}
        </div>
      </div>
    </div>
  );
}
