/**
 * Chat Attachment uploads on the client (Req 54.1, 54.7, 54.10).
 *
 * - A file is checked with the shared `validateAttachment` before it is sent: the size first
 *   (without reading a file that is too large), then the bytes and the name, so a bad file
 *   never leaves the browser. The server checks everything again; its error text is shown
 *   when it refuses an upload.
 * - Uploads go through an injectable `UploadTransport`. The default one uses XMLHttpRequest
 *   so the chip can show upload progress (fetch has no upload progress events). The body is
 *   the raw file bytes and the name travels percent-encoded in `X-Attachment-Name`; the
 *   session cookie goes with it (`withCredentials`).
 * - At most `ATTACHMENT_LIMITS.maxPerMessage` (3) files wait on one message.
 */
import {
  ATTACHMENT_LIMITS,
  err,
  ok,
  validateAttachment,
  type AttachmentInfo,
  type Result,
} from '@hollowmere/shared';
import { apiUrl } from '../net/server-url';

export const ATTACHMENT_LIMIT_MESSAGE = `You can attach up to ${ATTACHMENT_LIMITS.maxPerMessage} files to one message.`;
export const ATTACHMENT_UPLOADING_MESSAGE = 'Wait for the files to finish uploading.';
export const UPLOAD_FAILED_TEXT = 'The file could not be uploaded. Please try again.';
export const UPLOAD_TOO_LARGE_TEXT = 'An attachment must be between 1 byte and 2 MiB.';
/** The file types the picker offers; the bytes decide the real type. */
export const ATTACHMENT_ACCEPT = '.png,.jpg,.jpeg,.gif,.webp,.pdf,.txt';

export type AttachmentUploadStatus = 'uploading' | 'done' | 'failed';

/** A file waiting on the message being written (a pending chip). */
export interface PendingAttachment {
  /** Client-side id of the chip. */
  localId: string;
  name: string;
  size: number;
  status: AttachmentUploadStatus;
  /** Upload progress from 0 to 1. */
  progress: number;
  /** The server's record once the upload is done. */
  info?: AttachmentInfo;
  /** Why the upload failed. */
  error?: string;
}

/** The parts of a browser `File` the uploader reads. */
export interface AttachmentFile {
  name: string;
  size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface UploadRequest {
  url: string;
  /** The client's filename; the transport percent-encodes it into `X-Attachment-Name`. */
  name: string;
  bytes: Uint8Array<ArrayBuffer>;
  onProgress(fraction: number): void;
  signal?: AbortSignal;
}

export interface UploadResponse {
  status: number;
  /** Parsed JSON body, or null when the body was not JSON. */
  body: unknown;
  /** The `Retry-After` header, if any. */
  retryAfter: string | null;
}

/** Sends one upload. Rejects on a network failure or an abort. */
export type UploadTransport = (request: UploadRequest) => Promise<UploadResponse>;

export function attachmentUploadPath(spaceId: string): string {
  return `/api/spaces/${encodeURIComponent(spaceId)}/attachments`;
}

/** The download URL of a stored Attachment (served with `Content-Disposition: attachment`). */
export function attachmentDownloadUrl(spaceId: string, attachmentId: string): string {
  return apiUrl(
    `/api/spaces/${encodeURIComponent(spaceId)}/attachments/${encodeURIComponent(attachmentId)}`,
  );
}

/** A short human size: "512 B", "1.5 KB", "2.0 MB" (binary units). */
export function formatAttachmentSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

/** Whether a conversation can carry Attachments: stored ones only, so never Nearby. */
export function conversationTakesAttachments(key: string | null): boolean {
  return key !== null && key !== 'nearby';
}

/** Chips that count toward the per-message limit (a failed chip does not). */
export function activeAttachments(list: readonly PendingAttachment[]): PendingAttachment[] {
  return list.filter((a) => a.status !== 'failed');
}

/** How many more files fit on the message. */
export function remainingAttachmentSlots(list: readonly PendingAttachment[]): number {
  return Math.max(0, ATTACHMENT_LIMITS.maxPerMessage - activeAttachments(list).length);
}

/** Splits picked files into the ones that fit and whether the limit cut some off. */
export function takeAttachmentFiles<T>(
  list: readonly PendingAttachment[],
  files: readonly T[],
): { accepted: T[]; overLimit: boolean } {
  const slots = remainingAttachmentSlots(list);
  return { accepted: files.slice(0, slots), overLimit: files.length > slots };
}

function parseAttachmentInfo(value: unknown): AttachmentInfo | null {
  if (value === null || typeof value !== 'object') return null;
  const { id, name, size, contentType } = value as Record<string, unknown>;
  if (typeof id !== 'string' || id === '' || typeof name !== 'string') return null;
  if (typeof size !== 'number' || !Number.isFinite(size) || size < 0) return null;
  if (typeof contentType !== 'string') return null;
  return { id, name, size, contentType };
}

/** Every well-formed AttachmentInfo of a delivery's `attachments`. */
export function parseAttachmentList(value: unknown): AttachmentInfo[] {
  if (!Array.isArray(value)) return [];
  const list: AttachmentInfo[] = [];
  for (const item of value) {
    const info = parseAttachmentInfo(item);
    if (info !== null) list.push(info);
  }
  return list;
}

/** The text shown on a refused upload: the server's own message where it sent one. */
export function uploadErrorMessage(response: UploadResponse): string {
  const error = (response.body as { error?: { message?: unknown } } | null)?.error;
  const serverText = typeof error?.message === 'string' ? error.message : '';
  if (response.status === 429) {
    const seconds = Number(response.retryAfter);
    const wait =
      Number.isFinite(seconds) && seconds > 0
        ? ` Try again in ${Math.ceil(seconds)} second${Math.ceil(seconds) === 1 ? '' : 's'}.`
        : '';
    return `${serverText || 'Too many uploads.'}${wait}`;
  }
  if (serverText !== '') return serverText;
  if (response.status === 413) return UPLOAD_TOO_LARGE_TEXT;
  return UPLOAD_FAILED_TEXT;
}

export interface UploadOptions {
  spaceId: string;
  transport: UploadTransport;
  onProgress?(fraction: number): void;
  signal?: AbortSignal;
}

/**
 * Checks one file with the shared validator and uploads it. Returns the stored
 * AttachmentInfo, or the text to show on the chip.
 */
export async function uploadAttachmentFile(
  file: AttachmentFile,
  options: UploadOptions,
): Promise<Result<AttachmentInfo>> {
  // The size rule comes first in validateAttachment, so an oversized file is refused
  // without reading it.
  const sizeCheck = validateAttachment({
    name: file.name,
    size: file.size,
    bytes: new Uint8Array(0),
  });
  if (!sizeCheck.ok && sizeCheck.error.field === 'size') return sizeCheck;

  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch {
    return err('file', UPLOAD_FAILED_TEXT);
  }
  const checked = validateAttachment({ name: file.name, size: bytes.length, bytes });
  if (!checked.ok) return checked;

  let response: UploadResponse;
  try {
    response = await options.transport({
      url: apiUrl(attachmentUploadPath(options.spaceId)),
      name: file.name,
      bytes,
      onProgress: (fraction) => options.onProgress?.(Math.min(1, Math.max(0, fraction))),
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    });
  } catch {
    return err('network', UPLOAD_FAILED_TEXT);
  }
  if (response.status !== 201 && response.status !== 200) {
    const field = (response.body as { error?: { field?: unknown } } | null)?.error?.field;
    return err(typeof field === 'string' ? field : 'upload', uploadErrorMessage(response));
  }
  const info = parseAttachmentInfo(response.body);
  return info === null ? err('upload', UPLOAD_FAILED_TEXT) : ok(info);
}

/** The browser transport: XMLHttpRequest, for upload progress events. */
export const xhrUploadTransport: UploadTransport = (request) =>
  new Promise<UploadResponse>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', request.url);
    xhr.withCredentials = true;
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.setRequestHeader('X-Attachment-Name', encodeURIComponent(request.name));
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && e.total > 0) request.onProgress(e.loaded / e.total);
    };
    xhr.onload = () => {
      let body: unknown = null;
      try {
        body = xhr.responseText === '' ? null : JSON.parse(xhr.responseText);
      } catch {
        body = null;
      }
      resolve({ status: xhr.status, body, retryAfter: xhr.getResponseHeader('Retry-After') });
    };
    xhr.onerror = () => reject(new Error('upload failed'));
    xhr.onabort = () => reject(new Error('upload aborted'));
    request.signal?.addEventListener('abort', () => xhr.abort(), { once: true });
    xhr.send(request.bytes);
  });
