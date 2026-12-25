import { lazy, type ComponentType } from 'react';
import { matchPath } from 'react-router';

import { HomePage } from '../pages/HomePage';
import type { PageMeta } from './head';
import { MEMBERSHIP_PATH } from './site';

interface RouteDef {
  path: string;
  Component: ComponentType;
  meta: PageMeta;
  /** Signed-in users only; others are sent to sign-in and brought back (RequireAuth). */
  requiresAuth?: true;
  /** Warms the route's chunk, e.g. on link hover/focus. */
  preload?: () => Promise<unknown>;
}

/** Route-level code splitting with an explicit preload hook. */
function lazyPage<K extends string>(
  load: () => Promise<Record<K, ComponentType>>,
  exportName: K,
): Pick<RouteDef, 'Component' | 'preload'> {
  return {
    Component: lazy<ComponentType>(() => load().then((mod) => ({ default: mod[exportName] }))),
    preload: load,
  };
}

const SOCIAL_DESCRIPTION =
  'A professional community of women connected to Jodhpur, bringing together talent, experience and ambition across industries, generations and geographies.';

/**
 * The single route table. Home is bundled eagerly because it is the main
 * landing page; secondary pages load on demand.
 */
export const ROUTES = {
  home: {
    path: '/',
    Component: HomePage,
    meta: {
      title: 'The Blue Bridge | A professional community of women connected to Jodhpur',
      description:
        'Connected by Jodhpur. United by ambition. An invitation-led community of accomplished professionals, entrepreneurs and emerging talent.',
      socialDescription: SOCIAL_DESCRIPTION,
    },
  },
  about: {
    path: '/about',
    ...lazyPage(() => import('../pages/AboutPage'), 'AboutPage'),
    meta: {
      title: 'About Us | The Blue Bridge',
      description:
        'Why The Blue Bridge exists: its story, vision, mission and philosophy, and the shared connection to Jodhpur behind them.',
      socialDescription: SOCIAL_DESCRIPTION,
    },
  },
  community: {
    path: '/community',
    ...lazyPage(() => import('../pages/CommunityPage'), 'CommunityPage'),
    meta: {
      title: 'Community | The Blue Bridge',
      description:
        'Who you will meet in The Blue Bridge: established and emerging professional women connected to Jodhpur, what each brings, and how members take part.',
      socialDescription: SOCIAL_DESCRIPTION,
    },
  },
  membership: {
    path: MEMBERSHIP_PATH,
    ...lazyPage(() => import('../pages/MembershipPage'), 'MembershipPage'),
    meta: {
      title: 'Membership | The Blue Bridge',
      description:
        'Who can join The Blue Bridge and how: a connection to Jodhpur, a referral code from an existing member, an application and an admin’s review.',
      socialDescription: SOCIAL_DESCRIPTION,
    },
  },
  /** Shown as "Insights"; the paths and code keep the name blogs, so shared links still work. */
  blogs: {
    path: '/blogs',
    ...lazyPage(() => import('../pages/BlogsPage'), 'BlogsPage'),
    meta: {
      title: 'Insights | The Blue Bridge',
      description:
        'Articles, professional experience and industry perspectives from the members of The Blue Bridge.',
      socialDescription: SOCIAL_DESCRIPTION,
    },
  },
  blog: {
    path: '/blogs/:blogId',
    ...lazyPage(() => import('../pages/BlogPage'), 'BlogPage'),
    meta: {
      title: 'Insights | The Blue Bridge',
      description:
        'An article from The Blue Bridge, a professional community of women connected to Jodhpur.',
    },
  },
  /** Shown as "Ask the Community"; the paths and code keep the name queries. */
  queries: {
    path: '/queries',
    ...lazyPage(() => import('../pages/QueriesPage'), 'QueriesPage'),
    requiresAuth: true,
    meta: {
      title: 'Ask the Community | The Blue Bridge',
      description:
        'Ask the Blue Bridge’s ambassadors a question, publicly or privately, and get answers from women who know the topic.',
      noindex: true,
    },
  },
  queryTopic: {
    path: '/queries/topic/:topicId',
    ...lazyPage(() => import('../pages/QueryTopicPage'), 'QueryTopicPage'),
    requiresAuth: true,
    meta: {
      title: 'Ask the Community | The Blue Bridge',
      description: 'Questions answered by the Blue Bridge’s ambassadors.',
      noindex: true,
    },
  },
  query: {
    path: '/queries/:queryId',
    ...lazyPage(() => import('../pages/QueryPage'), 'QueryPage'),
    requiresAuth: true,
    // Generic, and never the query's text; the page sets its own once it loads.
    meta: {
      title: 'Query | The Blue Bridge',
      description: 'A question answered by the Blue Bridge’s ambassadors.',
      noindex: true,
    },
  },
  oldTopicLink: {
    path: '/blogs/query/:topicId',
    ...lazyPage(() => import('../pages/OldTopicLinkPage'), 'OldTopicLinkPage'),
    meta: {
      title: 'Ask the Community | The Blue Bridge',
      description: 'Ask the Blue Bridge’s ambassadors a question.',
      noindex: true,
    },
  },
  signIn: {
    path: '/sign-in',
    ...lazyPage(() => import('../pages/SignInPage'), 'SignInPage'),
    meta: {
      title: 'Sign in | The Blue Bridge',
      description: 'Sign in to The Blue Bridge.',
      noindex: true,
    },
  },
  signUp: {
    path: '/sign-up',
    ...lazyPage(() => import('../pages/SignUpPage'), 'SignUpPage'),
    meta: {
      title: 'Create your account | The Blue Bridge',
      description: 'Join The Blue Bridge with a referral code from an existing member.',
      noindex: true,
    },
  },
  adminPanel: {
    // The panel's sections are nested routes inside the page (pages/AdminPanelPage.tsx).
    path: '/adminpanel/*',
    ...lazyPage(() => import('../pages/AdminPanelPage'), 'AdminPanelPage'),
    requiresAuth: true,
    meta: {
      title: 'Admin panel | The Blue Bridge',
      description: 'Run The Blue Bridge: approvals, query topics and the activity log.',
      noindex: true,
    },
  },
  account: {
    path: '/account',
    ...lazyPage(() => import('../pages/AccountPage'), 'AccountPage'),
    requiresAuth: true,
    meta: {
      title: 'Your account | The Blue Bridge',
      description: 'Your Blue Bridge account.',
      noindex: true,
    },
  },
  editProfile: {
    path: '/account/profile',
    ...lazyPage(() => import('../pages/EditProfilePage'), 'EditProfilePage'),
    requiresAuth: true,
    meta: {
      title: 'Edit your profile | The Blue Bridge',
      description: 'Update your Blue Bridge profile.',
      noindex: true,
    },
  },
  reapply: {
    path: '/account/reapply',
    ...lazyPage(() => import('../pages/ReapplyPage'), 'ReapplyPage'),
    requiresAuth: true,
    meta: {
      title: 'Apply again | The Blue Bridge',
      description: 'Send your application to The Blue Bridge again.',
      noindex: true,
    },
  },
} satisfies Record<string, RouteDef>;

export const NOT_FOUND = {
  ...lazyPage(() => import('../pages/NotFoundPage'), 'NotFoundPage'),
  meta: {
    title: 'Page not found | The Blue Bridge',
    description: 'This page could not be found.',
    noindex: true,
  },
} satisfies Omit<RouteDef, 'path'>;

export const ROUTE_LIST: readonly RouteDef[] = Object.values(ROUTES);

/** The route whose pattern matches `pathname` (static or `:param` segments). */
export function findRoute(pathname: string): RouteDef | undefined {
  return ROUTE_LIST.find((r) => matchPath({ path: r.path, end: true }, pathname) !== null);
}

export function preloadRoute(path: string): void {
  void findRoute(path)?.preload?.();
}
