import { describe, expect, it } from 'vitest';
import {
  ATTACHMENT_LIMITS,
  ok,
  validateAttachment,
  type ChatSendRequest,
} from '@hollowmere/shared';
import { createEventBus, type ClientEvents } from '../bus';
import {
  ATTACHMENT_LIMIT_MESSAGE,
  formatAttachmentSize,
  takeAttachmentFiles,
  uploadAttachmentFile,
  UPLOAD_FAILED_TEXT,
  type AttachmentFile,
  type PendingAttachment,
  type UploadRequest,
  type UploadResponse,
  type UploadTransport,
} from './attachments-upload';
import { ChatCenter } from './chat-center';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>');

const file = (name: string, bytes: Uint8Array, size = bytes.length) => {
  let reads = 0;
  const f: AttachmentFile & { reads(): number } = {
    name,
    size,
    arrayBuffer: async () => {
      reads++;
      return bytes.slice().buffer;
    },
    reads: () => reads,
  };
  return f;
};

/** A transport that records requests and answers each with `answer`. */
function fakeTransport(answer: (r: UploadRequest, n: number) => UploadResponse | Error) {
  const requests: UploadRequest[] = [];
  const transport: UploadTransport = async (r) => {
    requests.push(r);
    r.onProgress(0.5);
    const a = answer(r, requests.length);
    if (a instanceof Error) throw a;
    return a;
  };
  return { requests, transport };
}

const created = (r: UploadRequest, n: number): UploadResponse => ({
  status: 201,
  body: { id: `att-${n}`, name: r.name, size: r.bytes.length, contentType: 'image/png' },
  retryAfter: null,
});

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('formatAttachmentSize', () => {
  it('prints bytes, KB, and MB', () => {
    expect(formatAttachmentSize(512)).toBe('512 B');
    expect(formatAttachmentSize(1536)).toBe('1.5 KB');
    expect(formatAttachmentSize(200 * 1024)).toBe('200 KB');
    expect(formatAttachmentSize(ATTACHMENT_LIMITS.maxBytes)).toBe('2.0 MB');
  });
});

describe('takeAttachmentFiles (3 per message)', () => {
  const chip = (status: PendingAttachment['status']): PendingAttachment => ({
    localId: status,
    name: 'a.png',
    size: 1,
    status,
    progress: 0,
  });

  it('keeps at most 3 active files and ignores failed chips', () => {
    expect(takeAttachmentFiles([], [1, 2, 3, 4])).toEqual({ accepted: [1, 2, 3], overLimit: true });
    expect(takeAttachmentFiles([chip('done'), chip('uploading')], [1, 2])).toEqual({
      accepted: [1],
      overLimit: true,
    });
    expect(takeAttachmentFiles([chip('failed')], [1, 2, 3])).toEqual({
      accepted: [1, 2, 3],
      overLimit: false,
    });
  });
});

describe('uploadAttachmentFile', () => {
  it('uploads a valid PNG with its name and forwards progress', async () => {
    const { requests, transport } = fakeTransport(created);
    const progress: number[] = [];
    const result = await uploadAttachmentFile(file('ghost.png', PNG), {
      spaceId: 's 1',
      transport,
      onProgress: (p) => progress.push(p),
    });
    expect(result).toEqual(
      ok({ id: 'att-1', name: 'ghost.png', size: PNG.length, contentType: 'image/png' }),
    );
    expect(requests).toHaveLength(1);
    expect(requests[0]!.url).toBe('/api/spaces/s%201/attachments');
    expect(requests[0]!.name).toBe('ghost.png');
    expect([...requests[0]!.bytes]).toEqual([...PNG]);
    expect(progress).toEqual([0.5]);
  });

  it('refuses an SVG on the client with the shared validator text', async () => {
    const { requests, transport } = fakeTransport(created);
    const result = await uploadAttachmentFile(file('logo.svg', SVG), { spaceId: 's', transport });
    const expected = validateAttachment({ name: 'logo.svg', size: SVG.length, bytes: SVG });
    expect(expected.ok).toBe(false);
    expect(result).toEqual(expected);
    expect(requests).toHaveLength(0);
  });

  it('refuses a file over 2 MiB without reading it', async () => {
    const { requests, transport } = fakeTransport(created);
    const big = file('big.png', PNG, ATTACHMENT_LIMITS.maxBytes + 1);
    const result = await uploadAttachmentFile(big, { spaceId: 's', transport });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.field).toBe('size');
    expect(big.reads()).toBe(0);
    expect(requests).toHaveLength(0);
  });

  it("shows the server's validation text, the rate wait, and a network failure", async () => {
    const refused = fakeTransport(() => ({
      status: 413,
      body: { error: { field: 'quota', message: 'This Space has no room for more files.' } },
      retryAfter: null,
    }));
    const quota = await uploadAttachmentFile(file('a.png', PNG), {
      spaceId: 's',
      transport: refused.transport,
    });
    expect(quota).toEqual({
      ok: false,
      error: { field: 'quota', message: 'This Space has no room for more files.' },
    });

    const limited = fakeTransport(() => ({
      status: 429,
      body: { error: { field: 'rate', message: 'Too many uploads.' } },
      retryAfter: '12',
    }));
    const rate = await uploadAttachmentFile(file('a.png', PNG), {
      spaceId: 's',
      transport: limited.transport,
    });
    expect(rate.ok ? '' : rate.error.message).toBe('Too many uploads. Try again in 12 seconds.');

    const down = fakeTransport(() => new Error('offline'));
    const network = await uploadAttachmentFile(file('a.png', PNG), {
      spaceId: 's',
      transport: down.transport,
    });
    expect(network.ok ? '' : network.error.message).toBe(UPLOAD_FAILED_TEXT);
  });
});

describe('ChatCenter attachments', () => {
  function setup(answer: (r: UploadRequest, n: number) => UploadResponse | Error = created) {
    const bus = createEventBus<ClientEvents>();
    const { requests, transport } = fakeTransport(answer);
    const center = new ChatCenter({
      bus,
      spaceId: 'space-1',
      localUserId: 'me',
      fetchHistory: async () => ok([]),
      uploadTransport: transport,
    });
    center.start();
    const sent: ChatSendRequest[] = [];
    bus.on('chat:send', (r) => sent.push(r));
    center.open();
    center.selectTab('everyone');
    return { bus, center, requests, sent };
  }
  const chips = (center: ChatCenter) => center.getSnapshot().chat.attachments['everyone'] ?? [];

  it('uploads at most 3 files and shows the limit text for the rest', async () => {
    const { center, requests } = setup();
    center.addAttachments([1, 2, 3, 4].map((i) => file(`f${i}.png`, PNG)));
    expect(chips(center).map((c) => c.status)).toEqual(['uploading', 'uploading', 'uploading']);
    expect(center.getSnapshot().chat.errors['everyone']).toBe(ATTACHMENT_LIMIT_MESSAGE);
    await flush();
    expect(requests.map((r) => r.name)).toEqual(['f1.png', 'f2.png', 'f3.png']);
    expect(chips(center).map((c) => c.status)).toEqual(['done', 'done', 'done']);
    center.addAttachments([file('f5.png', PNG)]);
    expect(chips(center)).toHaveLength(3);
  });

  it('takes no files on Nearby', () => {
    const { center } = setup();
    center.selectTab('nearby');
    center.addAttachments([file('a.png', PNG)]);
    expect(center.getSnapshot().chat.attachments['nearby']).toBeUndefined();
  });

  it('marks a refused upload failed with its error text', async () => {
    const { center } = setup(() => ({
      status: 400,
      body: { error: { field: 'name', message: 'Bad name.' } },
      retryAfter: null,
    }));
    center.addAttachments([file('a.png', PNG)]);
    await flush();
    expect(chips(center)).toMatchObject([{ status: 'failed', error: 'Bad name.' }]);
  });

  it('sends an empty body with an attachment, and a rejection keeps the text and files', async () => {
    const { bus, center, sent } = setup();
    center.addAttachments([file('a.png', PNG)]);
    await flush();
    center.send();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ channel: 'everyone', body: '', attachmentIds: ['att-1'] });

    bus.emit('chat:rejected', {
      clientId: sent[0]!.clientId!,
      field: 'attachmentIds',
      message: 'These files cannot be attached.',
    });
    const after = center.getSnapshot().chat;
    expect(after.errors['everyone']).toBe('These files cannot be attached.');
    expect(chips(center)).toMatchObject([{ status: 'done', name: 'a.png' }]);

    center.setDraft('everyone', 'see file');
    center.send();
    expect(sent[1]).toMatchObject({ body: 'see file', attachmentIds: ['att-1'] });
    bus.emit('chat:message', {
      id: 'm1',
      channel: 'everyone',
      senderId: 'me',
      senderName: 'Me',
      senderAvatarConfig: '',
      recipientId: '',
      body: 'see file',
      createdAt: 1,
      clientId: sent[1]!.clientId!,
      attachments: [{ id: 'att-1', name: 'a.png', size: PNG.length, contentType: 'image/png' }],
    });
    expect(chips(center)).toEqual([]);
    expect(center.getSnapshot().chat.drafts['everyone']).toBe('');
  });

  it('refuses an empty body without a finished attachment', async () => {
    const { center, sent } = setup(() => new Error('offline'));
    center.send();
    expect(sent).toHaveLength(0);
    center.addAttachments([file('a.png', PNG)]);
    center.send(); // still uploading
    expect(sent).toHaveLength(0);
    await flush();
    center.send(); // the upload failed, so nothing is attached
    expect(sent).toHaveLength(0);
  });

  it('removes a pending chip before sending', async () => {
    const { center, sent } = setup();
    center.addAttachments([file('a.png', PNG), file('b.png', PNG)]);
    await flush();
    center.removeAttachment('everyone', chips(center)[0]!.localId);
    center.send();
    expect(sent[0]!.attachmentIds).toEqual(['att-2']);
  });
});
