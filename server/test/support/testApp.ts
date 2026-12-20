import type { AddressInfo } from 'node:net';

import { pino, type Logger } from 'pino';

import { createApp } from '../../src/app.ts';
import type { Db } from '../../src/db/schema.ts';
import type { AccessTokenVerifier } from '../../src/lib/accessToken.ts';
import type { AvatarStorage, AvatarUrl } from '../../src/lib/avatarStorage.ts';
import type { IdentityProvider } from '../../src/lib/identity.ts';
import type { ErrorBody } from '../../src/middleware/errorHandler.ts';
import { createFakeAvatarStorage } from './fakeAvatarStorage.ts';

export interface TestResponse<T> {
  status: number;
  headers: Headers;
  body: T;
}

export interface TestApp {
  /** The API root, e.g. for a method the helpers below don't wrap. */
  base: string;
  get<T = ErrorBody>(path: string, token?: string): Promise<TestResponse<T>>;
  post<T = ErrorBody>(path: string, body: unknown, token?: string): Promise<TestResponse<T>>;
  put<T = ErrorBody>(path: string, body: unknown, token?: string): Promise<TestResponse<T>>;
  patch<T = ErrorBody>(path: string, body: unknown, token?: string): Promise<TestResponse<T>>;
  /** DELETE, with an optional JSON body; the response body is null for 204 No Content. */
  del<T = ErrorBody | null>(path: string, token?: string, body?: unknown): Promise<TestResponse<T>>;
  /** POST multipart/form-data (e.g. a photo upload), as a browser's FormData sends it. */
  postForm<T = ErrorBody>(path: string, form: FormData, token?: string): Promise<TestResponse<T>>;
  close(): Promise<void>;
}

const NO_IDENTITY: IdentityProvider = {
  createUser: () => Promise.reject(new Error('identity not configured for this test')),
  deleteUser: () => Promise.reject(new Error('identity not configured for this test')),
};

const NO_TOKENS: AccessTokenVerifier = () => Promise.resolve(null);

/** What services that act and notify take, for tests that call them directly. */
export function serviceDeps(db: Db): { db: Db; avatarUrl: AvatarUrl; log: Logger } {
  return { db, avatarUrl: createFakeAvatarStorage().urlOf, log: pino({ level: 'silent' }) };
}

/** The real app on a random local port. Each call gets fresh rate-limit counters. */
export async function startTestApp(deps: {
  db: Db;
  identity?: IdentityProvider;
  verifyAccessToken?: AccessTokenVerifier;
  avatars?: AvatarStorage;
}): Promise<TestApp> {
  const app = createApp({
    trustProxy: 0,
    clientIpHeader: null,
    corsOrigins: [],
    logger: pino({ level: 'silent' }),
    db: deps.db,
    identity: deps.identity ?? NO_IDENTITY,
    verifyAccessToken: deps.verifyAccessToken ?? NO_TOKENS,
    avatars: deps.avatars ?? createFakeAvatarStorage(),
  });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address() as AddressInfo;
  const base = `http://127.0.0.1:${port}/api`;

  async function request(
    method: string,
    path: string,
    body?: unknown,
    token?: string,
  ): Promise<TestResponse<unknown>> {
    const headers: Record<string, string> = {};
    const isForm = body instanceof FormData;
    if (body !== undefined && !isForm) headers['Content-Type'] = 'application/json';
    if (token !== undefined) headers.Authorization = `Bearer ${token}`;
    const response = await fetch(base + path, {
      method,
      headers,
      ...(body !== undefined && { body: isForm ? body : JSON.stringify(body) }),
    });
    return {
      status: response.status,
      headers: response.headers,
      body: response.status === 204 ? null : await response.json(),
    };
  }

  return {
    base,
    // The caller names the body type it expects; the assertions then check it.
    get: async <T>(path: string, token?: string) =>
      (await request('GET', path, undefined, token)) as TestResponse<T>,
    post: async <T>(path: string, body: unknown, token?: string) =>
      (await request('POST', path, body, token)) as TestResponse<T>,
    put: async <T>(path: string, body: unknown, token?: string) =>
      (await request('PUT', path, body, token)) as TestResponse<T>,
    patch: async <T>(path: string, body: unknown, token?: string) =>
      (await request('PATCH', path, body, token)) as TestResponse<T>,
    del: async <T>(path: string, token?: string, body?: unknown) =>
      (await request('DELETE', path, body, token)) as TestResponse<T>,
    postForm: async <T>(path: string, form: FormData, token?: string) =>
      (await request('POST', path, form, token)) as TestResponse<T>,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => {
          if (error) reject(error);
          else resolve();
        });
        server.closeAllConnections();
      }),
  };
}
