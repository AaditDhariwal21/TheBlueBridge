import type { RequestHandler } from 'express';

import type { Db } from '../../db/schema.ts';
import type { AvatarStorage } from '../../lib/avatarStorage.ts';
import { parseInput } from '../../lib/validation.ts';
import { viewerOf } from '../../middleware/authenticate.ts';
import { applicationBody, profileBody } from './users.schemas.ts';
import { changeAvatar, editProfile, getMe, reapply, removeAvatar } from './users.service.ts';

interface Deps {
  db: Db;
  avatars: AvatarStorage;
}

export function getMeHandler({ db, avatars }: Deps): RequestHandler {
  return async (req, res) => {
    res.json({ user: await getMe(db, avatars.urlOf, viewerOf(req)) });
  };
}

/** Multipart, field `avatar` (read by receiveAvatar); answers with her updated profile. */
export function changeAvatarHandler({ db, avatars }: Deps): RequestHandler {
  return async (req, res) => {
    // receiveAvatar has made sure there is exactly one file.
    const upload = req.file?.buffer ?? Buffer.alloc(0);
    res.json({ user: await changeAvatar({ db, avatars, log: req.log }, viewerOf(req), upload) });
  };
}

export function removeAvatarHandler({ db, avatars }: Deps): RequestHandler {
  return async (req, res) => {
    res.json({ user: await removeAvatar({ db, avatars, log: req.log }, viewerOf(req)) });
  };
}

/** A rejected applicant's new application; answers with her updated (pending) profile. */
export function reapplyHandler({ db, avatars }: Deps): RequestHandler {
  return async (req, res) => {
    const input = parseInput(applicationBody, req.body);
    const deps = { db, avatarUrl: avatars.urlOf, log: req.log };
    res.json({ user: await reapply(deps, viewerOf(req), input) });
  };
}

/** The approved account's whole editable profile; answers with her updated profile. */
export function editProfileHandler({ db, avatars }: Deps): RequestHandler {
  return async (req, res) => {
    const input = parseInput(profileBody, req.body);
    res.json({ user: await editProfile({ db, avatarUrl: avatars.urlOf }, viewerOf(req), input) });
  };
}
