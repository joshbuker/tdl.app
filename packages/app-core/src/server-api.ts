import type { AccountInput, FieldError, Id, Person } from '@tdl/domain';
import { errorBodySchema, NetworkError, PROTOCOL_HEADER, PROTOCOL_VERSION, type FetchLike } from '@tdl/sync';
import { z } from 'zod';

/** The server refused a request: its HTTP status and the error contract's `code` (and field errors, for 422). */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly errors?: FieldError[];

  constructor(status: number, code: string, errors?: FieldError[]) {
    super(code);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    if (errors !== undefined) this.errors = errors;
  }
}

// The response shapes of the server's routes (apps/server/src/routes).
const meSchema = z.object({ userId: z.uuid(), username: z.string(), defaultListId: z.uuid() });
export const personSchema = z.object({ id: z.uuid(), username: z.string(), givenName: z.string(), familyName: z.string() });
const targetSchema = z.object({ kind: z.enum(['list', 'task']), id: z.uuid() });
const roleSchema = z.enum(['editor', 'commenter', 'viewer']);
const invitationSchema = z.object({ id: z.uuid(), inviter: z.object({ username: z.string() }), target: targetSchema, role: roleSchema });
const createdSchema = z.object({ id: z.uuid() });
const sessionSchema = z.object({
  id: z.uuid(),
  userAgent: z.string().nullable(),
  createdAt: z.iso.datetime(),
  lastSyncedAt: z.iso.datetime().nullable(),
  current: z.boolean(),
});

export { meSchema, roleSchema, targetSchema };

/** The logged-in user. */
export type Me = z.infer<typeof meSchema>;
/** What can be shared: a list or a single task. */
export type ShareTarget = z.infer<typeof targetSchema>;
export type ShareRole = z.infer<typeof roleSchema>;
/** An invitation the user has received. */
export type Invitation = z.infer<typeof invitationSchema>;
/** One of the user's logged-in devices. */
export type SessionView = z.infer<typeof sessionSchema>;

export interface ServerApiOptions {
  /** The server's URL, e.g. https://tdl.app, without a trailing slash. */
  baseUrl: string;
  fetch?: FetchLike;
  /** A bearer token (native apps). Without one, the session cookie is sent. */
  token?: string;
  /**
   * `'include'` sends the session cookie (web); `'omit'` sends none (native apps, whose CORS
   * refuses credentials). Defaults to `'include'` without a token.
   */
  credentials?: 'include' | 'omit';
}

type Method = Parameters<FetchLike>[1]['method'];
type Reply = Awaited<ReturnType<FetchLike>>;

const platformFetch: FetchLike = (url, init) => (globalThis as unknown as { fetch: FetchLike }).fetch(url, init);

/**
 * The server's HTTP API other than sync. Failed requests throw `ApiError`; a server that can't
 * be reached throws `NetworkError`.
 */
export class ServerApi {
  private readonly baseUrl: string;
  private readonly fetch: FetchLike;
  private readonly token: string | undefined;
  private readonly credentials: 'include' | 'omit' | undefined;

  constructor(options: ServerApiOptions) {
    this.baseUrl = options.baseUrl;
    this.fetch = options.fetch ?? platformFetch;
    this.token = options.token;
    this.credentials = options.credentials ?? (options.token === undefined ? 'include' : undefined);
  }

  /** Creates an account. Sends only the keys sign-up accepts. */
  async signUp(input: AccountInput & { acceptTerms: boolean }): Promise<{ token: string | null }> {
    const { username, email, password, givenName, familyName, acceptTerms } = input;
    const reply = await this.send('POST', '/api/auth/sign-up/email', { username, email, password, givenName, familyName, acceptTerms });
    return { token: tokenOf(reply) };
  }

  /** Logs in by email if `identifier` contains `@`, else by username. Aborting `signal` cancels it, and it fails as if offline. */
  async logIn(identifier: string, password: string, signal?: AbortSignal): Promise<{ token: string | null }> {
    const reply = identifier.includes('@')
      ? await this.send('POST', '/api/auth/sign-in/email', { email: identifier, password }, signal)
      : await this.send('POST', '/api/auth/sign-in/username', { username: identifier, password }, signal);
    return { token: tokenOf(reply) };
  }

  /** Ends this session on the server. With `timeoutMs`, a request not answered by then is cancelled, and fails as if offline. */
  async logOut(timeoutMs?: number): Promise<void> {
    if (timeoutMs === undefined) {
      await this.send('POST', '/api/auth/sign-out');
      return;
    }
    const cancel = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Beside the signal, in case the platform's fetch doesn't follow it.
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        cancel.abort();
        reject(new NetworkError());
      }, timeoutMs);
    });
    try {
      await Promise.race([this.send('POST', '/api/auth/sign-out', undefined, cancel.signal), late]);
    } finally {
      clearTimeout(timer);
    }
  }

  /** The logged-in user. `signal` as in `logIn`. */
  async me(signal?: AbortSignal): Promise<Me> {
    return meSchema.parse(await (await this.send('GET', '/api/me', undefined, signal)).json());
  }

  /** The people among `ids` you share with (and yourself); anyone else is left out. At most 200 IDs. */
  async people(ids: Id[]): Promise<Person[]> {
    const reply = await this.send('POST', '/api/people', { ids });
    return z.object({ people: z.array(personSchema) }).parse(await reply.json()).people;
  }

  async invitations(): Promise<Invitation[]> {
    return z.array(invitationSchema).parse(await (await this.send('GET', '/api/invitations')).json());
  }

  async invite(target: ShareTarget, username: string, role: ShareRole): Promise<{ id: Id }> {
    return createdSchema.parse(await (await this.send('POST', '/api/invitations', { target, username, role })).json());
  }

  async acceptInvitation(id: Id): Promise<void> {
    await this.send('POST', `/api/invitations/${encodeURIComponent(id)}/accept`);
  }

  async declineInvitation(id: Id): Promise<void> {
    await this.send('POST', `/api/invitations/${encodeURIComponent(id)}/decline`);
  }

  /** Leaves a share (as its grantee), or removes a collaborator (as its owner). */
  async removeGrant(id: Id): Promise<void> {
    await this.send('DELETE', `/api/grants/${encodeURIComponent(id)}`);
  }

  async sessions(): Promise<SessionView[]> {
    return z.array(sessionSchema).parse(await (await this.send('GET', '/api/sessions')).json());
  }

  async revokeSession(id: Id): Promise<void> {
    await this.send('DELETE', `/api/sessions/${encodeURIComponent(id)}`);
  }

  /** Sends a request with the session's credentials, returning a 2xx reply. */
  private async send(method: Method, path: string, body?: unknown, signal?: AbortSignal): Promise<Reply> {
    const headers: Record<string, string> = { [PROTOCOL_HEADER]: PROTOCOL_VERSION };
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (this.token !== undefined) headers.authorization = `Bearer ${this.token}`;
    let reply: Reply;
    try {
      reply = await this.fetch(`${this.baseUrl}${path}`, {
        method,
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        ...(signal === undefined ? {} : { signal }),
        ...(this.credentials === undefined ? {} : { credentials: this.credentials }),
      });
    } catch (error) {
      throw new NetworkError(error);
    }
    if (reply.status < 200 || reply.status >= 300) throw await apiError(reply);
    return reply;
  }
}

/** The bearer token the server returns at sign-up and login (Better Auth's bearer plugin), if any. */
function tokenOf(reply: Reply): string | null {
  const token = reply.headers.get('set-auth-token');
  return token === null || token === '' ? null : token;
}

async function apiError(reply: Reply): Promise<ApiError> {
  let body: unknown = null;
  try {
    body = await reply.json();
  } catch {
    // No JSON body: the code is unknown.
  }
  const parsed = errorBodySchema.safeParse(body);
  return parsed.success ? new ApiError(reply.status, parsed.data.code, parsed.data.errors) : new ApiError(reply.status, 'unknown');
}
