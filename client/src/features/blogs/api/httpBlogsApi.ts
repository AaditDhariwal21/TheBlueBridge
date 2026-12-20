import { ApiError, apiRequest } from '../../../lib/api';
import { getAccessToken } from '../../auth/session';
import type { Category } from '../../categories/types';
import type { RichDoc } from '../model/richText';
import type { Blog, Comment, MyComment, Page, User } from '../model/types';
import type { BlogsApi } from './contract';

/* Wire shapes (server/src/features/blogs and comments). */

interface AuthorDto {
  id: string;
  name: string;
  occupation: string;
  avatarUrl: string | null;
}

interface BlogDto {
  id: string;
  title: string;
  excerpt: string;
  body?: string;
  content?: RichDoc | null;
  categories: Category[];
  author: AuthorDto;
  createdAt: string;
  readTimeMinutes: number;
  commentCount: number;
}

interface CommentDto {
  id: string;
  parentId: string | null;
  /** Null for a removed comment (a placeholder that holds its replies). */
  author: AuthorDto | null;
  body: string | null;
  removed: boolean;
  createdAt: string;
}

const toUser = (author: AuthorDto): User => ({
  id: author.id,
  name: author.name,
  profession: author.occupation,
  avatarUrl: author.avatarUrl,
});

const toBlog = (dto: BlogDto): Blog => ({
  id: dto.id,
  title: dto.title,
  excerpt: dto.excerpt,
  body: dto.body ?? null,
  content: dto.content ?? null,
  categories: dto.categories,
  author: toUser(dto.author),
  createdAt: dto.createdAt,
  readTimeMinutes: dto.readTimeMinutes,
  commentCount: dto.commentCount,
});

const toComment = (dto: CommentDto): Comment => ({
  id: dto.id,
  parentId: dto.parentId,
  author: dto.author && toUser(dto.author),
  authorRole: null,
  byAsker: false,
  body: dto.body,
  removed: dto.removed,
  createdAt: dto.createdAt,
});

const path = (...parts: string[]) => '/' + parts.map(encodeURIComponent).join('/');

function pageQuery({ cursor, limit }: { cursor: string | null; limit: number }): string {
  const params = new URLSearchParams({ limit: String(limit) });
  if (cursor !== null) params.set('cursor', cursor);
  return params.toString();
}

/** A 404 means "no such thing" to the UI, not an error. */
async function orNull<T>(request: Promise<T>): Promise<T | null> {
  try {
    return await request;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

function feedQuery(params: {
  cursor: string | null;
  limit: number;
  q?: string;
  categoryIds?: readonly string[];
}): string {
  const query = new URLSearchParams(pageQuery(params));
  if (params.q) query.set('q', params.q);
  if (params.categoryIds?.length) query.set('categories', params.categoryIds.join(','));
  return query.toString();
}

async function write(method: 'POST' | 'DELETE', url: string, body?: unknown): Promise<unknown> {
  return apiRequest(url, {
    method,
    token: await getAccessToken(),
    ...(body !== undefined && { body }),
  });
}

/** One author's blogs (signed-in requests: the viewer's own, or a member's on their profile). */
async function blogsBy(url: string, signal?: AbortSignal): Promise<Page<Blog>> {
  const data = (await apiRequest(url, { token: await getAccessToken(), signal })) as {
    blogs: BlogDto[];
    nextCursor: string | null;
  };
  return { items: data.blogs.map(toBlog), nextCursor: data.nextCursor };
}

/** One author's comments and replies, with the blog each is on. */
async function commentsBy(url: string, signal?: AbortSignal): Promise<Page<MyComment>> {
  const data = (await apiRequest(url, { token: await getAccessToken(), signal })) as {
    comments: MyComment[];
    nextCursor: string | null;
  };
  return { items: data.comments, nextCursor: data.nextCursor };
}

export const httpBlogsApi: BlogsApi = {
  async listBlogs(params, signal) {
    const data = (await apiRequest(`/blogs?${feedQuery(params)}`, { signal })) as {
      blogs: BlogDto[];
      nextCursor: string | null;
    };
    return { items: data.blogs.map(toBlog), nextCursor: data.nextCursor };
  },

  async getBlog(id, signal) {
    const data = await orNull(
      apiRequest(path('blogs', id), { signal }) as Promise<{ blog: BlogDto }>,
    );
    return data && toBlog(data.blog);
  },

  async createBlog(input) {
    const data = (await write('POST', '/blogs', input)) as { blog: BlogDto };
    return toBlog(data.blog);
  },

  async deleteBlog(id) {
    await write('DELETE', path('blogs', id));
  },

  async listComments(blogId, signal) {
    const data = (await apiRequest(path('blogs', blogId, 'comments'), { signal })) as {
      comments: CommentDto[];
    };
    return data.comments.map(toComment);
  },

  async createComment({ blogId, parentId, body }) {
    const data = (await write('POST', path('blogs', blogId, 'comments'), {
      parentId,
      body,
    })) as { comment: CommentDto };
    return toComment(data.comment);
  },

  async deleteComment(blogId, commentId) {
    await write('DELETE', path('blogs', blogId, 'comments', commentId));
  },

  listMyBlogs: (page, signal) => blogsBy(`/me/blogs?${pageQuery(page)}`, signal),
  listMyComments: (page, signal) => commentsBy(`/me/comments?${pageQuery(page)}`, signal),
  listAuthorBlogs: ({ authorId, ...page }, signal) =>
    blogsBy(`${path('members', authorId, 'blogs')}?${pageQuery(page)}`, signal),
  listAuthorComments: ({ authorId, ...page }, signal) =>
    commentsBy(`${path('members', authorId, 'comments')}?${pageQuery(page)}`, signal),
};
