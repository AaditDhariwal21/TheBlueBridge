import type { RequestHandler } from 'express';

import type { Db } from '../../db/schema.ts';
import type { AvatarStorage } from '../../lib/avatarStorage.ts';
import { parseInput } from '../../lib/validation.ts';
import { viewerOf } from '../../middleware/authenticate.ts';
import { adminReasonBody } from '../adminLog/adminLog.schemas.ts';
import { createBlogBody, createQueryBlogBody, feedQuery, listFeedQuery } from './blogs.schemas.ts';
import {
  createBlog,
  createQueryBlog,
  deleteBlog,
  deleteQueryBlog,
  getBlog,
  getQueryBlog,
  listFeed,
  listAuthorBlogs,
  listQueryBlogs,
} from './blogs.service.ts';

interface Deps {
  db: Db;
  avatars: AvatarStorage;
}
type ById = RequestHandler<{ blogId: string }>;

export function listFeedHandler({ db, avatars }: Deps): RequestHandler {
  return async (req, res) => {
    res.json(await listFeed(db, avatars.urlOf, parseInput(feedQuery, req.query)));
  };
}

export function getBlogHandler({ db, avatars }: Deps): ById {
  return async (req, res) => {
    res.json({ blog: await getBlog(db, avatars.urlOf, req.params.blogId) });
  };
}

export function createBlogHandler({ db, avatars }: Deps): RequestHandler {
  return async (req, res) => {
    const input = parseInput(createBlogBody, req.body);
    const blog = await createBlog(db, avatars.urlOf, viewerOf(req), input);
    res.status(201).json({ blog });
  };
}

export function deleteBlogHandler({ db }: Pick<Deps, 'db'>): ById {
  return async (req, res) => {
    await deleteBlog(db, viewerOf(req), req.params.blogId);
    res.status(204).end();
  };
}

export function listQueryBlogsHandler({ db, avatars }: Deps): RequestHandler {
  return async (_req, res) => {
    res.json({ queryBlogs: await listQueryBlogs(db, avatars.urlOf) });
  };
}

export function getQueryBlogHandler({ db, avatars }: Deps): ById {
  return async (req, res) => {
    res.json({ queryBlog: await getQueryBlog(db, avatars.urlOf, req.params.blogId) });
  };
}

export function createQueryBlogHandler({ db, avatars }: Deps): RequestHandler {
  return async (req, res) => {
    const input = parseInput(createQueryBlogBody, req.body);
    const queryBlog = await createQueryBlog(db, avatars.urlOf, viewerOf(req), input);
    res.status(201).json({ queryBlog });
  };
}

/** Admins: body `{ reason? }`, recorded in the admin action log. */
export function deleteQueryBlogHandler({ db }: Pick<Deps, 'db'>): ById {
  return async (req, res) => {
    const reason = parseInput(adminReasonBody, req.body);
    await deleteQueryBlog(db, viewerOf(req), req.params.blogId, reason);
    res.status(204).end();
  };
}

export function listMyBlogsHandler({ db, avatars }: Deps): RequestHandler {
  return async (req, res) => {
    const page = parseInput(listFeedQuery, req.query);
    res.json(await listAuthorBlogs(db, avatars.urlOf, viewerOf(req).id, page));
  };
}

/** A member's blogs, shown on their profile. */
export function listMemberBlogsHandler({ db, avatars }: Deps): RequestHandler<{ userId: string }> {
  return async (req, res) => {
    const page = parseInput(listFeedQuery, req.query);
    res.json(await listAuthorBlogs(db, avatars.urlOf, req.params.userId, page));
  };
}
