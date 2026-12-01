import type { RequestHandler } from 'express';
import type { Logger } from 'pino';

import type { Db } from '../../db/schema.ts';
import type { AvatarStorage } from '../../lib/avatarStorage.ts';
import { parseInput } from '../../lib/validation.ts';
import { viewerOf } from '../../middleware/authenticate.ts';
import { listReferralsQuery } from '../referrals/referrals.schemas.ts';
import {
  adminMembersQuery,
  approveBody,
  demoteBody,
  directoryQuery,
  promoteBody,
  rejectBody,
} from './members.schemas.ts';
import {
  approveMember,
  demoteAmbassador,
  getAdminOverview,
  getMemberForAdmin,
  getMemberProfile,
  getCommunitySize,
  listDirectory,
  listMemberReferrals,
  listMembersForAdmin,
  promoteMember,
  rejectMember,
} from './members.service.ts';

interface Deps {
  db: Db;
  avatars: AvatarStorage;
}
type ByUser = RequestHandler<{ userId: string }>;

/** For admin actions: photo URLs for the record returned, and the request's logger. */
function actionDeps({ db, avatars }: Deps, req: { log: Logger }) {
  return { db, avatarUrl: avatars.urlOf, log: req.log };
}

/* ---------------------------------------------------------- directory */

export function listDirectoryHandler({ db, avatars }: Deps): RequestHandler {
  return async (req, res) => {
    res.json(await listDirectory(db, avatars.urlOf, parseInput(directoryQuery, req.query)));
  };
}

/** Public: just the number, for the Community page ("We're 78 strong"). */
export function getCommunitySizeHandler({ db }: Pick<Deps, 'db'>): RequestHandler {
  return async (_req, res) => {
    res.json({ count: await getCommunitySize(db) });
  };
}

export function getMemberProfileHandler({ db, avatars }: Deps): ByUser {
  return async (req, res) => {
    res.json({ member: await getMemberProfile(db, avatars.urlOf, req.params.userId) });
  };
}

/* -------------------------------------------------------------- admin */

/** What waits for a decision: applications and category change requests. */
export function getOverviewHandler({ db }: Pick<Deps, 'db'>): RequestHandler {
  return async (_req, res) => {
    res.json(await getAdminOverview(db));
  };
}

export function listMembersForAdminHandler({ db, avatars }: Deps): RequestHandler {
  return async (req, res) => {
    const query = parseInput(adminMembersQuery, req.query);
    res.json(await listMembersForAdmin(db, avatars.urlOf, query));
  };
}

export function getMemberForAdminHandler({ db, avatars }: Deps): ByUser {
  return async (req, res) => {
    res.json(await getMemberForAdmin(db, avatars.urlOf, req.params.userId));
  };
}

export function listMemberReferralsHandler({ db, avatars }: Deps): ByUser {
  return async (req, res) => {
    const page = parseInput(listReferralsQuery, req.query);
    res.json(await listMemberReferrals(db, avatars.urlOf, req.params.userId, page));
  };
}

/** Body `{ note? }`: shown to the member and kept in the admin log. */
export function approveMemberHandler(deps: Deps): ByUser {
  return async (req, res) => {
    const note = parseInput(approveBody, req.body);
    res.json(await approveMember(actionDeps(deps, req), viewerOf(req), req.params.userId, note));
  };
}

/** Body `{ note }` (required): shown to the applicant and kept in the admin log. */
export function rejectMemberHandler(deps: Deps): ByUser {
  return async (req, res) => {
    const note = parseInput(rejectBody, req.body);
    res.json(await rejectMember(actionDeps(deps, req), viewerOf(req), req.params.userId, note));
  };
}

/** Body `{ categoryIds, weeklyHours, note? }`: member to ambassador, with the updated record. */
export function promoteMemberHandler(deps: Deps): ByUser {
  return async (req, res) => {
    const input = parseInput(promoteBody, req.body);
    res.json(await promoteMember(actionDeps(deps, req), viewerOf(req), req.params.userId, input));
  };
}

/** Body `{ note? }`: ambassador to member, with the updated record. */
export function demoteMemberHandler(deps: Deps): ByUser {
  return async (req, res) => {
    const note = parseInput(demoteBody, req.body);
    res.json(await demoteAmbassador(actionDeps(deps, req), viewerOf(req), req.params.userId, note));
  };
}
