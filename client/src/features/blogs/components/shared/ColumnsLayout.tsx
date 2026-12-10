import type { ReactNode } from 'react';

import { Container } from '../../../../components/layout/Container';
import { cn } from '../../../../lib/cn';
import { MEDIA, useMediaQuery } from '../../../../lib/useMediaQuery';
import { SIDE_COLUMN } from './surface';

export interface SidePanel {
  /** Names the column for screen readers. */
  label: string;
  content: ReactNode;
}

interface ColumnsLayoutProps {
  /** Above the centre column only (the page heading, a back link); the side columns start below it. */
  header: ReactNode;
  /** The explainer on the left. */
  left: SidePanel;
  /** On the right of a feed; a page for reading one thing has none. */
  right?: SidePanel;
  children: ReactNode;
}

/**
 * The one frame of every Blogs and Queries page, so moving between them nothing shifts.
 * - A feed (with `right`): from `xl` (1280px), three columns in a container wider than the
 *   navbar's (up to 1488px): `left`, the feed in the centre (up to 760px), `right`, 28px
 *   apart. The side columns are always equal, so the centre stays centred. `lg` to `xl`:
 *   inside the navbar's edges, the feed beside a 280px column with `left` under `right`.
 *   Below `lg`: the feed only.
 * - A blog or a query (no `right`): from `xl`, `left` and the page filling the rest; below
 *   `xl`, the page only.
 * The `header` takes the first grid row above the page, so the side columns begin level with
 * the first thing under it, however the header wraps. Each panel is rendered once.
 */
export function ColumnsLayout({ header, left, right, children }: ColumnsLayoutProps) {
  const isDesktop = useMediaQuery(MEDIA.lg);
  const isWide = useMediaQuery(MEDIA.xl);

  // Grid placement is ignored wherever the container isn't a grid.
  const centre = 'min-w-0 lg:col-start-1 xl:col-start-2';
  return (
    <Container
      className={cn(
        'pt-4 pb-16 lg:pb-24 xl:max-w-blogs',
        // Side columns from `xl`: 282px at 1280, 312px from about 1420px.
        right
          ? 'lg:grid lg:grid-cols-[minmax(0,1fr)_17.5rem] lg:gap-x-7 xl:grid-cols-[clamp(17rem,22vw,19.5rem)_minmax(0,47.5rem)_clamp(17rem,22vw,19.5rem)] xl:justify-center'
          : 'xl:grid xl:grid-cols-[clamp(17rem,22vw,19.5rem)_minmax(0,1fr)] xl:gap-x-7',
      )}
    >
      <div className={cn(centre, 'lg:row-start-1')}>{header}</div>
      {isWide && (
        <aside aria-label={left.label} className="col-start-1 row-start-2">
          <div className={SIDE_COLUMN}>{left.content}</div>
        </aside>
      )}
      <div className={cn(centre, 'lg:row-start-2')}>{children}</div>
      {right && isDesktop && (
        <aside aria-label={right.label} className="col-start-2 row-start-2 xl:col-start-3">
          <div className={SIDE_COLUMN}>
            {right.content}
            {!isWide && left.content}
          </div>
        </aside>
      )}
    </Container>
  );
}
