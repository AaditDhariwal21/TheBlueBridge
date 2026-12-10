import type { RequestHandler } from 'express';

import type { Db } from '../../db/schema.ts';
import type { AvatarStorage } from '../../lib/avatarStorage.ts';
import { parseInput } from '../../lib/validation.ts';
import { viewerOf } from '../../middleware/authenticate.ts';
import { createBlogBody, feedQuery, listFeedQuery } from './blogs.schemas.ts';
import { createBlog, deleteBlog, getBlog, listAuthorBlogs, listFeed } from './blogs.service.ts';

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
