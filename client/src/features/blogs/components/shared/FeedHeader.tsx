import { Link } from 'react-router';

import { ArrowRightIcon } from './Icons';

interface FeedHeaderProps {
  title: string;
  subtitle: string;
  /** Below `lg`, where the pointer card on the right isn't shown: the same pointer as a link. */
  link: { to: string; label: string };
}

/**
 * The heading of the Blogs and the Queries page: one slim line, so the first card sits high on
 * the screen. The side columns start below it, level with whatever comes first.
 */
export function FeedHeader({ title, subtitle, link }: FeedHeaderProps) {
  return (
    <header className="flex min-w-0 flex-wrap items-baseline gap-x-4 pt-2 pb-3 lg:pt-6 lg:pb-5">
      <h1
        id="page-title"
        className="shrink-0 font-display text-page-title font-semibold text-primary motion-safe:animate-rise"
      >
        {title}
      </h1>
      <p className="hidden min-w-0 text-sm text-text-muted sm:block">{subtitle}</p>
      <Link
        to={link.to}
        className="group mt-1 inline-flex min-h-11 basis-full items-center gap-1.5 text-sm font-medium text-text underline decoration-accent-soft underline-offset-4 hover:decoration-text lg:hidden"
      >
        {link.label}
        <ArrowRightIcon className="size-4 transition-transform group-hover:translate-x-0.5" />
      </Link>
    </header>
  );
}
