import express, {
  type Application,
  type ErrorRequestHandler,
  type Request,
  type RequestHandler,
  type Response,
} from 'express';
import {
  ATTACHMENT_LIMITS,
  err,
  ok,
  sanitizeAttachmentName,
  type ChatHistoryResponse,
  type MemberListItem,
  type Permission,
  type Result,
  type ValidationError,
} from '@hollowmere/shared';
import type { AttachmentService } from './attachment-service';
import { loadChatHistory, parseChatHistoryQuery } from './chat-history';
import type { ChatStore } from './chat-store';
import type { OnlineRegistry } from './online-registry';
import { createPermissionService } from './permission-service';
import { createRateLimits, type RateLimits } from './rate-limits';
import { HOLLOWMERE_OFFICE_TEMPLATE } from './space-templates';
import {
  absoluteInviteLink,
  inviteLinkFor,
  isSpaceId,
  SPACE_NOT_FOUND_MESSAGE,
  type SpaceService,
} from './space-service';
import type { SpaceStore } from './space-store';
import {
  ACCESS_DENIED_MESSAGE,
  isSessionToken,
  NO_SESSION_MESSAGE,
  type IssuedSession,
  type SessionService,
} from './session-service';
import type { UserRecord } from './session-store';

/** Name of the HttpOnly cookie that carries the session token. */
export const SESSION_COOKIE = 'hollowmere_session';

/** Largest accepted JSON request body. A profile with a full Avatar_Config is well under 4 KB. */
export const API_BODY_LIMIT = '16kb';

export const JOIN_FAILED_MESSAGE = 'Joining failed';
export const SAVE_FAILED_MESSAGE = 'Saving failed';
export const ORIGIN_REJECTED_MESSAGE = 'Request origin is not allowed';
export const CHAT_HISTORY_FAILED_MESSAGE = 'Chat history could not be loaded';

export const MEMBERS_FAILED_MESSAGE = 'Members could not be loaded';
export const SETTINGS_FAILED_MESSAGE = 'Settings could not be loaded';
export const COUNT_FAILED_MESSAGE = 'The headcount could not be loaded';

export const ATTACHMENT_NOT_FOUND_MESSAGE = 'Attachment not found';
export const UPLOAD_FAILED_MESSAGE = 'The file could not be uploaded';
export const DOWNLOAD_FAILED_MESSAGE = 'The file could not be downloaded';
export const UPLOAD_RATE_MESSAGE = 'You are uploading files too quickly. Wait a moment.';
export const ATTACHMENT_NAME_HEADER_MESSAGE = 'X-Attachment-Name must be a URL-encoded file name';
/** Longest accepted `X-Attachment-Name` header (encoded); names are cut to 100 characters anyway. */
const ATTACHMENT_NAME_HEADER_MAX_LENGTH = 2048;
/** Attachment ids are UUIDs; anything longer is not looked up. */
const ATTACHMENT_ID_MAX_LENGTH = 64;

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export interface ApiDeps {
  sessions: SessionService;
  spaces: SpaceService;
  /** Space_Member lookups for the chat history access check. */
  members: Pick<SpaceStore, 'findMember' | 'findSpace' | 'listMembers' | 'listDeskClaims'>;
  /** Everyone and Direct_Message history (Req 19.8). */
  chats: ChatStore;
  /** Who is in the World now, shared with the SpaceRooms (Req 36.3, 61.7). Absent means nobody. */
  online?: Pick<OnlineRegistry, 'isOnline' | 'online'>;
  /** File Attachments (Req 54); absent turns the attachment routes off (404). */
  attachments?: AttachmentService;
  /** Per-User rate buckets for uploads (Req 54.8); defaults to fresh in-process ones. */
  limits?: RateLimits;
  /**
   * Public origin of the client app, used to build absolute Invite_Links. When null or
   * unset the first allowed origin is used, then the request's own origin.
   */
  publicOrigin?: string | null;
  /** Browser origins allowed to call state-changing endpoints, besides the server's own origin. */
  allowedOrigins: readonly string[];
  /** Error sink; receives only an error's name and code, never request data or tokens. */
  log?: (message: string) => void;
}

/**
 * Mounts the Session_Service and Space_Service endpoints under `/api`:
 *
 * - `POST /api/join/:spaceId` issues or reuses a Temporary_Session (Req 1.2, 1.3, 1.4, 1.7, 2.4).
 * - `POST /api/spaces` creates a Space owned by the caller (Req 2.1, 2.5, 2.7, 2.8).
 * - `PUT /api/me` saves the caller's name and Avatar_Config (Req 3.4, 3.6).
 * - `GET /api/spaces/:code/count` returns `{ online }`, the number of connected Avatars in
 *   the Space with that Invite_Code, with no names or ids and no session needed (Req 61.7).
 * - `GET /api/spaces/:spaceId/chat?channel=everyone` or `?dm=<userId>` returns the
 *   latest 50 stored messages of that Channel or Direct_Message pair, oldest first
 *   (Req 19.8). It needs the session cookie and a non-banned Space_Member record.
 * - `POST /api/spaces/:spaceId/attachments` stores one upload (raw body of at most 2 MiB,
 *   name in `X-Attachment-Name`) for a Role holding `attachment.upload` and returns its
 *   `AttachmentInfo` (Req 54.1–54.4, 54.8). The type comes from the bytes only.
 * - `GET /api/spaces/:spaceId/attachments/:id` downloads one Attachment the caller may read,
 *   always as a download (Req 54.5, 54.6).
 *
 * CSRF: the session cookie is SameSite=Lax, so browsers do not send it on
 * cross-site POST/PUT. Because SameSite treats every port of a host (and
 * sibling subdomains) as the same site, every state-changing request must also
 * carry an `Origin` header naming the server's own origin or an allowed origin;
 * a missing or other Origin is rejected with 403 before any work. Bodies must be
 * `application/json`, which a cross-origin page cannot send without a CORS
 * preflight that this router only answers for allowed origins. The upload route
 * takes any Content-Type, so for it the Origin check is the CSRF defense.
 */
export function registerApiRoutes(app: Application, deps: ApiDeps): void {
  const { sessions, spaces } = deps;
  const log = deps.log ?? ((message: string) => console.error(message));
  const allowed = new Set(deps.allowedOrigins);
  const router = express.Router();

  const permissions = createPermissionService(deps.members);
  const limits = deps.limits ?? createRateLimits();

  /** Shared 404/401/403 handling; resolves to the Space and User ids when `permission` is granted. */
  async function authorizeSpaceRoute(
    req: Request,
    res: Response,
    permission: Permission,
  ): Promise<{ spaceId: string; userId: string } | null> {
    const spaceId = String(req.params['spaceId'] ?? '');
    if (!isSpaceId(spaceId)) {
      sendError(res, 404, { field: 'spaceId', message: SPACE_NOT_FOUND_MESSAGE });
      return null;
    }
    const user = await sessions.authenticate(readSessionToken(req));
    if (user === null) {
      sendError(res, 401, { field: 'session', message: NO_SESSION_MESSAGE });
      return null;
    }
    const granted = await permissions.authorize(spaceId, user.id, permission);
    if (!granted.ok) {
      // "Access denied" for a missing or banned member, the forbidden message for a low Role.
      sendError(res, 403, granted.error);
      return null;
    }
    return { spaceId, userId: user.id };
  }

  router.use(originGuard(allowed));

  // The upload route is registered before the JSON parser: its body is raw bytes whatever
  // Content-Type the client claims, and the type is sniffed from the bytes (Req 54.2).
  const attachmentService = deps.attachments;
  const authorizeUpload: RequestHandler = async (req, res, next) => {
    if (attachmentService === undefined) {
      sendError(res, 404, { field: 'path', message: 'Not found' });
      return;
    }
    const granted = await authorizeSpaceRoute(req, res, 'attachment.upload');
    if (granted === null) return;
    // Counted before the body is read, so a flood of large bodies is cut off early (Req 54.8).
    const rate = limits.check('upload', granted.userId);
    if (!rate.allowed) {
      res.set('Retry-After', String(Math.max(1, Math.ceil(rate.retryAfterMs / 1000))));
      sendError(res, 429, { field: 'rate', message: UPLOAD_RATE_MESSAGE });
      return;
    }
    res.locals['upload'] = granted;
    next();
  };
  // A Content-Length over the limit is refused with 413 before any byte is buffered; a
  // chunked body is cut off as soon as it passes the limit (`entity.too.large`).
  const rawUploadBody = express.raw({ type: () => true, limit: ATTACHMENT_LIMITS.maxBytes });

  router.post('/spaces/:spaceId/attachments', authorizeUpload, rawUploadBody, async (req, res) => {
    const { spaceId, userId } = res.locals['upload'] as { spaceId: string; userId: string };
    const name = readAttachmentName(req);
    if (!name.ok) {
      sendError(res, 400, name.error);
      return;
    }
    const body: unknown = req.body;
    const bytes = Buffer.isBuffer(body) ? new Uint8Array(body) : new Uint8Array(0);
    try {
      const uploaded = await attachmentService!.upload({
        spaceId,
        uploaderId: userId,
        name: name.value,
        bytes,
      });
      if (!uploaded.ok) {
        sendError(res, uploaded.error.field === 'quota' ? 413 : 400, uploaded.error);
        return;
      }
      res.status(201).json(uploaded.value);
    } catch (error) {
      log(`[hollowmere] attachment upload failed: ${describeError(error)}`);
      sendError(res, 500, { field: 'attachment', message: UPLOAD_FAILED_MESSAGE });
    }
  });

  router.get('/spaces/:spaceId/attachments/:id', async (req, res) => {
    const notFound = (): void =>
      sendError(res, 404, { field: 'attachment', message: ATTACHMENT_NOT_FOUND_MESSAGE });
    if (attachmentService === undefined) {
      notFound();
      return;
    }
    const spaceId = req.params['spaceId'] ?? '';
    if (!isSpaceId(spaceId)) {
      sendError(res, 404, { field: 'spaceId', message: SPACE_NOT_FOUND_MESSAGE });
      return;
    }
    try {
      const user = await sessions.authenticate(readSessionToken(req));
      if (user === null) {
        sendError(res, 401, { field: 'session', message: NO_SESSION_MESSAGE });
        return;
      }
      // The Space id is checked against the caller's member record before the file is loaded.
      const member = await deps.members.findMember(spaceId, user.id);
      if (member === null || member.banned) {
        sendError(res, 403, { field: 'access', message: ACCESS_DENIED_MESSAGE });
        return;
      }
      const id = req.params['id'] ?? '';
      if (id === '' || id.length > ATTACHMENT_ID_MAX_LENGTH) {
        notFound();
        return;
      }
      // A missing Attachment and one this User may not read get the same 404 (Req 54.6).
      const record = await attachmentService.readable(spaceId, id, user.id);
      if (record === null) {
        notFound();
        return;
      }
      const bytes = await attachmentService.bytesOf(record);
      if (bytes === null) {
        log(`[hollowmere] attachment ${record.id} has no stored blob`);
        notFound();
        return;
      }
      res.status(200);
      res.set({
        'Content-Type': record.contentType,
        'Content-Disposition': attachmentDisposition(record.name),
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': 'sandbox',
        'Cache-Control': 'private, no-store',
      });
      res.send(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
    } catch (error) {
      log(`[hollowmere] attachment download failed: ${describeError(error)}`);
      sendError(res, 500, { field: 'attachment', message: DOWNLOAD_FAILED_MESSAGE });
    }
  });

  router.use(express.json({ limit: API_BODY_LIMIT, type: 'application/json', strict: true }));

  router.post('/join/:spaceId', async (req, res) => {
    try {
      // The :spaceId segment is the Invite_Code; the response carries the stable Space id.
      const result = await sessions.join(req.params['spaceId'] ?? '', readSessionToken(req));
      if (!result.ok) {
        sendError(res, result.error.field === 'access' ? 403 : 404, result.error);
        return;
      }
      const { space, user, member, reused, issued } = result.value;
      if (issued) setSessionCookie(req, res, issued);
      res.json({
        spaceId: space.id,
        spaceName: space.name,
        role: member.role,
        reused,
        user: publicUser(user),
      });
    } catch (error) {
      log(`[hollowmere] join failed: ${describeError(error)}`);
      sendError(res, 500, { field: 'session', message: JOIN_FAILED_MESSAGE });
    }
  });

  router.post('/spaces', requireJson, async (req, res) => {
    const body: unknown = req.body;
    if (body === null || typeof body !== 'object' || Array.isArray(body)) {
      sendError(res, 400, { field: 'body', message: 'Request body must be a JSON object' });
      return;
    }
    const { name, template = HOLLOWMERE_OFFICE_TEMPLATE } = body as Record<string, unknown>;
    if (typeof template !== 'string') {
      sendError(res, 400, { field: 'template', message: 'template must be a string' });
      return;
    }

    let issued: IssuedSession | null = null;
    try {
      let user = await sessions.authenticate(readSessionToken(req));
      if (user === null) {
        // A host without a session gets one, so the new Space has an Owner (Req 2.1).
        issued = await sessions.issue();
        user = issued.user;
      }
      const created = await spaces.createSpace(user.id, template, name as string);
      if (!created.ok) {
        if (issued) await sessions.discard(issued);
        // "could not be created" is a storage failure (Req 2.8); the rest are validation errors.
        sendError(res, created.error.field === 'space' ? 500 : 400, created.error);
        return;
      }
      if (issued) setSessionCookie(req, res, issued);
      const { space, owner, inviteLink } = created.value;
      res.status(201).json({
        spaceId: space.id,
        name: space.name,
        template: space.template,
        inviteLink,
        role: owner.role,
      });
    } catch (error) {
      if (issued) await sessions.discard(issued).catch(() => undefined);
      log(`[hollowmere] Space creation failed: ${describeError(error)}`);
      sendError(res, 500, { field: 'space', message: 'Space could not be created' });
    }
  });

  router.put('/me', requireJson, async (req, res) => {
    try {
      const user = await sessions.authenticate(readSessionToken(req));
      if (user === null) {
        sendError(res, 401, { field: 'session', message: NO_SESSION_MESSAGE });
        return;
      }
      const saved = await sessions.saveProfile(user.id, req.body);
      if (!saved.ok) {
        sendError(res, saved.error.field === 'session' ? 401 : 400, saved.error);
        return;
      }
      res.json({ user: publicUser(saved.value) });
    } catch (error) {
      log(`[hollowmere] profile save failed: ${describeError(error)}`);
      sendError(res, 500, { field: 'profile', message: SAVE_FAILED_MESSAGE });
    }
  });

  // The arrival headcount (Req 61.7): how many Avatars are in the Space now, by Invite_Code.
  // A number only, no names or ids, so it needs no session; unknown codes get the join's 404.
  router.get('/spaces/:code/count', async (req, res) => {
    const code = req.params['code'] ?? '';
    try {
      const space = isSpaceId(code) ? await spaces.resolveInvite(inviteLinkFor(code)) : null;
      if (space === null || !space.ok) {
        sendError(res, 404, { field: 'spaceId', message: SPACE_NOT_FOUND_MESSAGE });
        return;
      }
      res.set('Cache-Control', 'no-store');
      res.json({ online: deps.online?.online(space.value.id).size ?? 0 });
    } catch (error) {
      log(`[hollowmere] headcount failed: ${describeError(error)}`);
      sendError(res, 500, { field: 'count', message: COUNT_FAILED_MESSAGE });
    }
  });

  router.get('/spaces/:spaceId/chat', async (req, res) => {
    const spaceId = req.params['spaceId'] ?? '';
    if (!isSpaceId(spaceId)) {
      sendError(res, 404, { field: 'spaceId', message: SPACE_NOT_FOUND_MESSAGE });
      return;
    }
    const query = parseChatHistoryQuery(req.query as Record<string, unknown>);
    if (!query.ok) {
      sendError(res, 400, query.error);
      return;
    }
    try {
      const user = await sessions.authenticate(readSessionToken(req));
      if (user === null) {
        sendError(res, 401, { field: 'session', message: NO_SESSION_MESSAGE });
        return;
      }
      const member = await deps.members.findMember(spaceId, user.id);
      if (member === null || member.banned) {
        sendError(res, 403, { field: 'access', message: ACCESS_DENIED_MESSAGE });
        return;
      }
      const messages = await loadChatHistory(
        deps.chats,
        spaceId,
        user.id,
        query.value,
        deps.attachments,
      );
      const body: ChatHistoryResponse = { messages };
      res.json(body);
    } catch (error) {
      log(`[hollowmere] chat history failed: ${describeError(error)}`);
      sendError(res, 500, { field: 'chat', message: CHAT_HISTORY_FAILED_MESSAGE });
    }
  });

  router.get('/spaces/:spaceId/members', async (req, res) => {
    try {
      const granted = await authorizeSpaceRoute(req, res, 'members.view');
      if (granted === null) return;
      const { spaceId } = granted;
      const [entries, claims] = await Promise.all([
        deps.members.listMembers(spaceId),
        deps.members.listDeskClaims(spaceId),
      ]);
      const deskByUser = new Map(claims.map((claim) => [claim.userId, claim.deskId]));
      // Only the fields of MemberListItem leave the server: no session data, no Invite_Code.
      const members: MemberListItem[] = entries.map((entry) => ({
        userId: entry.userId,
        displayName: entry.displayName,
        role: entry.role,
        banned: entry.banned,
        online: !entry.banned && deps.online?.isOnline(spaceId, entry.userId) === true,
        deskId: deskByUser.get(entry.userId) ?? null,
      }));
      res.json({ members });
    } catch (error) {
      log(`[hollowmere] member list failed: ${describeError(error)}`);
      sendError(res, 500, { field: 'members', message: MEMBERS_FAILED_MESSAGE });
    }
  });

  router.get('/spaces/:spaceId/settings', async (req, res) => {
    try {
      const granted = await authorizeSpaceRoute(req, res, 'space.settings');
      if (granted === null) return;
      const { spaceId } = granted;
      const space = await deps.members.findSpace(spaceId);
      if (space === null) {
        sendError(res, 404, { field: 'spaceId', message: SPACE_NOT_FOUND_MESSAGE });
        return;
      }
      res.json({
        name: space.name,
        inviteLink: absoluteInviteLink(space.inviteCode, deps, `${req.protocol}://${req.host}`),
      });
    } catch (error) {
      log(`[hollowmere] settings failed: ${describeError(error)}`);
      sendError(res, 500, { field: 'settings', message: SETTINGS_FAILED_MESSAGE });
    }
  });

  router.use((_req, res) => {
    sendError(res, 404, { field: 'path', message: 'Not found' });
  });

  // Express recognizes an error handler by its four parameters, so `next` must stay declared.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const onError: ErrorRequestHandler = (error: unknown, _req, res, _next) => {
    const type = (error as { type?: unknown } | null)?.type;
    if (type === 'entity.too.large') {
      sendError(res, 413, { field: 'body', message: 'Request body is too large' });
    } else if (type === 'entity.parse.failed') {
      sendError(res, 400, { field: 'body', message: 'Request body must be valid JSON' });
    } else {
      log(`[hollowmere] API request failed: ${describeError(error)}`);
      sendError(res, 500, { field: 'server', message: 'Request failed' });
    }
  };
  router.use(onError);

  app.use('/api', router);
}

function originGuard(allowed: ReadonlySet<string>): RequestHandler {
  return (req, res, next) => {
    // Responses carry session state; never let a cache keep them.
    res.set('Cache-Control', 'no-store');
    const origin = req.get('origin');
    const permitted =
      origin !== undefined && (allowed.has(origin) || origin === `${req.protocol}://${req.host}`);
    if (permitted) {
      res.set('Access-Control-Allow-Origin', origin);
      res.set('Access-Control-Allow-Credentials', 'true');
    }
    res.vary('Origin');

    if (req.method === 'OPTIONS') {
      if (!permitted) {
        sendError(res, 403, { field: 'origin', message: ORIGIN_REJECTED_MESSAGE });
        return;
      }
      res.set('Access-Control-Allow-Methods', 'POST, PUT');
      res.set('Access-Control-Allow-Headers', 'Content-Type, X-Attachment-Name');
      res.set('Access-Control-Max-Age', '600');
      res.status(204).end();
      return;
    }
    if (!SAFE_METHODS.has(req.method) && !permitted) {
      sendError(res, 403, { field: 'origin', message: ORIGIN_REJECTED_MESSAGE });
      return;
    }
    next();
  };
}

const requireJson: RequestHandler = (req, res, next) => {
  if (!req.is('application/json')) {
    sendError(res, 415, { field: 'body', message: 'Content-Type must be application/json' });
    return;
  }
  next();
};

/** The session token from the cookie, or undefined when it is absent or malformed. */
export function readSessionToken(req: Request): string | undefined {
  return sessionTokenFromCookieHeader(req.headers.cookie);
}

/**
 * The session token from a raw `Cookie` header, or undefined when it is absent
 * or malformed. Shared with the World_Server's WebSocket join (`space-room-auth.ts`).
 */
export function sessionTokenFromCookieHeader(
  header: string | null | undefined,
): string | undefined {
  if (typeof header !== 'string') return undefined;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1 || part.slice(0, eq).trim() !== SESSION_COOKIE) continue;
    const value = part.slice(eq + 1).trim();
    return isSessionToken(value) ? value : undefined;
  }
  return undefined;
}

function setSessionCookie(req: Request, res: Response, issued: IssuedSession): void {
  res.cookie(SESSION_COOKIE, issued.token, {
    httpOnly: true,
    sameSite: 'lax',
    // Secure whenever the request arrived over https (behind a TLS proxy, set Express `trust proxy`).
    secure: req.secure,
    path: '/',
    expires: issued.expiresAt,
  });
}

function publicUser(user: UserRecord): {
  id: string;
  displayName: string | null;
  avatarConfig: unknown;
} {
  return { id: user.id, displayName: user.displayName, avatarConfig: user.avatarConfig ?? null };
}

/**
 * The display name from `X-Attachment-Name` (percent-encoded UTF-8), sanitized
 * (Req 54.3). A malformed or oversized header is refused; a missing one becomes "file",
 * which then fails the extension rule.
 */
export function readAttachmentName(req: Request): Result<string> {
  const raw = req.get('x-attachment-name') ?? '';
  if (raw.length > ATTACHMENT_NAME_HEADER_MAX_LENGTH) {
    return err('name', ATTACHMENT_NAME_HEADER_MESSAGE);
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return err('name', ATTACHMENT_NAME_HEADER_MESSAGE);
  }
  return ok(sanitizeAttachmentName(decoded));
}

/**
 * `Content-Disposition: attachment` with an ASCII `filename` fallback and the exact name
 * in an RFC 5987 `filename*` (UTF-8, percent-encoded), so no header injection is possible.
 */
export function attachmentDisposition(name: string): string {
  const fallback =
    Array.from(name)
      .map((ch) => {
        const cp = ch.codePointAt(0)!;
        return cp >= 0x20 && cp < 0x7f && ch !== '"' && ch !== '\\' && ch !== '%' ? ch : '_';
      })
      .join('') || 'file';
  let encoded: string;
  try {
    encoded = encodeURIComponent(name).replace(
      /['()*]/g,
      (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
    );
  } catch {
    // A lone surrogate (sanitized names have none) cannot be encoded; the fallback stays.
    return `attachment; filename="${fallback}"`;
  }
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

function sendError(res: Response, status: number, error: ValidationError): void {
  res.status(status).json({ error: { field: error.field, message: error.message } });
}

/** Error name and code only: messages from drivers can quote query values. */
function describeError(error: unknown): string {
  if (!(error instanceof Error)) return 'unknown error';
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? `${error.name} (${code})` : error.name;
}
