import { useEffect, type RefObject } from 'react';
import { useLocation } from 'react-router';

import { scrollIntoViewGently } from './motion';

/**
 * Brings a section into view when the URL's #hash names it (e.g. /account#notifications from
 * the bell), on arrival and on a same-page link. `ready` waits until the section has content.
 */
export function useHashTarget(id: string, ref: RefObject<HTMLElement | null>, ready = true): void {
  const { hash, key } = useLocation();
  useEffect(() => {
    if (!ready || hash !== `#${id}`) return;
    // After the page has settled at its top (RootLayout) and painted.
    const frame = requestAnimationFrame(() => {
      if (ref.current) scrollIntoViewGently(ref.current, 'start');
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [id, ref, ready, hash, key]);
}
