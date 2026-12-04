import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { serializeAvatar } from '@hollowmere/shared';
import { offlineAvatarAssets } from '../avatar/test-catalog';
import { createEventBus, type ClientEvents } from '../bus';
import { defaultAvatarConfig } from '../game/avatar-sprites';
import type { RemoteVideo } from '../media/media-adapter';
import type { MediaSnapshot } from '../media/media-controller';
import {
  portraitFrames,
  screenFrameKey,
  type CameraFrame,
  type PortraitFrame,
  type ScreenFrame,
} from '../media/portrait-frames';
import type { PresenceUpdate } from '../net/presence';
import { RemotePeople, type RemotePeopleSnapshot } from '../net/remote-people';
import {
  CONNECTION_FAILED_TEXT,
  PortraitBar,
  PortraitBarView,
  UNKNOWN_NAME,
  screenLabel,
  screenWaitingText,
} from './PortraitBar';

const avatar = offlineAvatarAssets();
const LOOK = serializeAvatar(defaultAvatarConfig(avatar.catalog));
const LONG_NAME = 'Countess Wilhelmina of Hollowmere';
const noop = () => {};

const frame = (userId: string, over: Partial<CameraFrame> = {}): CameraFrame => ({
  kind: 'camera',
  key: userId,
  userId,
  video: null,
  microphoneMuted: false,
  failed: false,
  ...over,
});

const track = (): RemoteVideo => ({ attach: (el) => el, detach: (el) => el });

const screen = (userId: string): ScreenFrame => ({
  kind: 'screen',
  key: screenFrameKey(userId),
  userId,
  video: track(),
});

/** React escapes the apostrophe in rendered text and attributes. */
const html$ = (text: string): string => text.replace(/'/g, '&#x27;');

const people: RemotePeopleSnapshot = new Map([
  ['a', { name: 'Ada', avatarConfig: LOOK }],
  ['b', { name: LONG_NAME.slice(0, 32), avatarConfig: LOOK }],
]);

const render = (frames: PortraitFrame[], enlarged: string | null = null) =>
  renderToStaticMarkup(
    <PortraitBarView
      frames={frames}
      people={people}
      avatar={avatar}
      enlarged={enlarged}
      speaking={new Set(['b'])}
      onToggle={noop}
    />,
  );

/** The opening tag of the frame button for `userId`. */
const frameTag = (html: string, userId: string): string =>
  html.match(new RegExp(`<button[^>]*data-user-id="${userId}"[^>]*>`))?.[0] ?? '';

/** The opening tag of `userId`'s Screen_Share frame button. */
const screenTag = (html: string, userId: string): string =>
  html.match(new RegExp(`<button[^>]*data-screen-of="${userId}"[^>]*>`))?.[0] ?? '';

/** Frames from connected calls to `cameras` and shares from `sharers`. */
const portraitFramesFor = (cameras: string[], sharers: string[]): PortraitFrame[] =>
  portraitFrames(
    cameras.map((userId) => ({
      userId,
      connected: true,
      failed: false,
      video: null,
      microphoneMuted: false,
    })),
    sharers.map((userId) => ({ userId, video: track() })),
  );

describe('PortraitBarView', () => {
  it('renders nothing without frames, so the bar is hidden (Req 15.7)', () => {
    expect(render([])).toBe('');
  });

  it('labels each frame with the full name, in the label and the focus/hover tooltip (Req 15.6)', () => {
    const html = render([frame('a'), frame('b'), frame('z')]);
    expect(html.match(/class="portrait-frame[ "]/g)).toHaveLength(3);
    const name = LONG_NAME.slice(0, 32);
    expect(html).toContain(`<span class="portrait-frame__name" aria-hidden="true">${name}</span>`);
    expect(html).toMatch(new RegExp(`role="tooltip">${name}</span>`));
    expect(frameTag(html, 'b')).toContain(`aria-label="${name}. Enlarge."`);
    // A tooltip is linked to every frame for keyboard focus.
    expect(frameTag(html, 'b')).toMatch(/aria-describedby="[^"]+"/);
    // A User whose Presence has not arrived yet still gets a frame.
    expect(frameTag(html, 'z')).toContain(`aria-label="${UNKNOWN_NAME}. Enlarge."`);
  });

  it('draws the Avatar portrait when there is no video (Req 15.2)', () => {
    const html = render([frame('a')]);
    expect(html).toContain('data-portrait="avatar"');
    expect(html).toContain('<canvas class="avatar-canvas" width="96" height="96"');
    expect(html).not.toContain('<video');
  });

  it('attaches video under the portrait until frames arrive (Req 15.2, 15.8)', () => {
    const video: RemoteVideo = { attach: (el) => el, detach: (el) => el };
    const html = render([frame('a', { video })]);
    expect(html).toContain('<video class="portrait-frame__video" data-live="false"');
    expect(html).toContain('data-portrait="avatar"');
  });

  it('shows the muted indicator only on muted frames (Req 16.4)', () => {
    const html = render([frame('a', { microphoneMuted: true }), frame('b')]);
    expect(html.match(/data-indicator="muted"/g)).toHaveLength(1);
    expect(frameTag(html, 'a')).toContain('aria-label="Ada, microphone muted. Enlarge."');
  });

  it('shows the connection-failed indicator on a failed frame (Req 13.10)', () => {
    const html = render([frame('a', { failed: true })]);
    expect(html).toContain(`data-indicator="failed">${CONNECTION_FAILED_TEXT}</span>`);
    expect(frameTag(html, 'a')).toContain('aria-label="Ada, connection failed. Enlarge."');
  });

  it('enlarges one frame at twice the portrait scale and offers to restore it (Req 15.3, 15.4)', () => {
    const html = render([frame('a'), frame('b')], 'a');
    expect(frameTag(html, 'a')).toContain('portrait-frame--enlarged');
    expect(frameTag(html, 'a')).toContain('aria-pressed="true"');
    expect(frameTag(html, 'a')).toContain('Restore size.');
    expect(frameTag(html, 'b')).not.toContain('portrait-frame--enlarged');
    expect(html).toContain('width="192" height="192"');
    // An enlarged id with no frame enlarges nothing (Req 15.5).
    expect(render([frame('b')], 'a')).not.toContain('portrait-frame--enlarged');
  });

  it('passes the Active_Speaker flag to the frame for the speaking glow', () => {
    const html = render([frame('a'), frame('b')]);
    expect(frameTag(html, 'b')).toContain('data-speaking="true"');
    expect(frameTag(html, 'a')).toContain('data-speaking="false"');
  });

  it('renders each Screen_Share frame after its sharer\'s camera, labelled "{Name}\'s screen" (Req 53.1, 53.3)', () => {
    const html = render(portraitFramesFor(['a', 'b', 'z'], ['b', 'a']));
    const keys = [...html.matchAll(/data-frame-key="([^"]+)"/g)].map((m) => m[1]);
    expect(keys).toEqual(['a', 'screen:a', 'b', 'screen:b', 'z']);
    expect(screenLabel('Ada')).toBe("Ada's screen");
    expect(screenWaitingText('Ada')).toBe("Waiting for Ada's screen");
    const name = LONG_NAME.slice(0, 32);
    // The label, its hover/focus tooltip, and the accessible name use the full label.
    expect(html).toContain(
      `<span class="portrait-frame__name" aria-hidden="true">${html$(`${name}'s screen`)}</span>`,
    );
    expect(html).toContain(`role="tooltip">${html$("Ada's screen")}</span>`);
    expect(screenTag(html, 'a')).toContain(`aria-label="${html$("Ada's screen")}. Enlarge."`);
    // Until frames arrive the waiting text shows over the fitted video.
    expect(html).toContain(`data-placeholder="screen">${html$("Waiting for Ada's screen")}</span>`);
    expect(html).toContain('portrait-frame__video portrait-frame__video--screen');
  });

  it('never glows a screen frame, even while its sharer speaks (Req 53.5)', () => {
    // 'b' is the Active_Speaker in `render`.
    const html = render([frame('b'), screen('b')]);
    expect(frameTag(html, 'b')).toContain('portrait-frame--speaking');
    expect(screenTag(html, 'b')).not.toContain('portrait-frame--speaking');
    expect(screenTag(html, 'b')).not.toContain('data-speaking');
    expect(screenTag(html, 'b')).toContain('class="portrait-frame portrait-frame--screen"');
  });

  it('enlarges one frame at a time across camera and screen frames (Req 15.3, 53.4)', () => {
    const frames = [frame('a'), screen('a')];
    const screenUp = render(frames, 'screen:a');
    expect(screenTag(screenUp, 'a')).toContain('portrait-frame--enlarged');
    expect(screenTag(screenUp, 'a')).toContain('aria-pressed="true"');
    expect(screenTag(screenUp, 'a')).toContain('Restore size.');
    expect(frameTag(screenUp, 'a')).not.toContain('portrait-frame--enlarged');
    const cameraUp = render(frames, 'a');
    expect(frameTag(cameraUp, 'a')).toContain('portrait-frame--enlarged');
    expect(screenTag(cameraUp, 'a')).not.toContain('portrait-frame--enlarged');
  });

  it('closes the enlarged view when the enlarged screen frame is removed (Req 53.2)', () => {
    expect(render([frame('a')], 'screen:a')).not.toContain('portrait-frame--enlarged');
  });

  it('scrolls horizontally through a keyboard-focusable list (Req 15.9)', () => {
    const html = render([frame('a'), frame('b')]);
    expect(html).toContain('<ul class="portrait-bar__frames" tabindex="0"');
  });
});

describe('PortraitBar', () => {
  const presence = (userId: string, name: string): PresenceUpdate => ({
    userId,
    col: 1,
    row: 1,
    direction: 'south',
    status: 'available',
    inPrivateAreaId: '',
    name,
    avatarConfig: LOOK,
    seq: 1,
  });

  it('reads frames from the media snapshot and names from Presence', () => {
    const bus = createEventBus<ClientEvents>();
    const known = new RemotePeople(bus);
    known.start();
    bus.emit('presence:remote', { presence: presence('a', 'Ada'), added: true, spawnedAt: null });
    const snapshot = {
      peers: [
        { userId: 'a', connected: true, failed: false, video: null, microphoneMuted: true },
        { userId: 'b', connected: false, failed: false, video: null, microphoneMuted: false },
      ],
    } as unknown as MediaSnapshot;
    const media = { subscribe: () => noop, getSnapshot: () => snapshot };
    const html = renderToStaticMarkup(<PortraitBar media={media} people={known} avatar={null} />);
    expect(html.match(/data-user-id=/g)).toHaveLength(1);
    expect(frameTag(html, 'a')).toContain('aria-label="Ada, microphone muted. Enlarge."');
    // Without the Avatar catalog, the portrait falls back to the name's initial.
    expect(html).toContain('<span class="portrait-frame__initial" aria-hidden="true">A</span>');
  });

  it("glows the frames of the snapshot's Active_Speakers (Req 17.3)", () => {
    const bus = createEventBus<ClientEvents>();
    const known = new RemotePeople(bus);
    const snapshot = {
      peers: [
        { userId: 'a', connected: true, failed: false, video: null, microphoneMuted: false },
        { userId: 'b', connected: true, failed: false, video: null, microphoneMuted: false },
      ],
      speaking: new Set(['b', 'me']),
    } as unknown as MediaSnapshot;
    const media = { subscribe: () => noop, getSnapshot: () => snapshot };
    const html = renderToStaticMarkup(<PortraitBar media={media} people={known} avatar={null} />);
    expect(frameTag(html, 'b')).toContain('portrait-frame--speaking');
    expect(frameTag(html, 'a')).not.toContain('portrait-frame--speaking');
  });

  it('shows Screen_Share frames in standard mode and none in basic mode (Req 33.1, 53.1)', () => {
    const bus = createEventBus<ClientEvents>();
    const known = new RemotePeople(bus);
    const snapshot = {
      peers: [{ userId: 'a', connected: true, failed: false, video: null, microphoneMuted: false }],
      speaking: new Set(['a']),
      screens: [
        { userId: 'a', video: track() },
        { userId: 'b', video: track() },
      ],
    } as unknown as MediaSnapshot;
    const media = { subscribe: () => noop, getSnapshot: () => snapshot };
    const full = renderToStaticMarkup(
      <PortraitBar media={media} people={known} avatar={null} mode="full" />,
    );
    expect(full.match(/data-screen-of=/g)).toHaveLength(2);
    // The sharer speaks: the camera frame glows, the screen frame does not.
    expect(frameTag(full, 'a')).toContain('portrait-frame--speaking');
    expect(screenTag(full, 'a')).not.toContain('portrait-frame--speaking');
    const basic = renderToStaticMarkup(
      <PortraitBar media={media} people={known} avatar={null} mode="basic" />,
    );
    expect(basic).not.toContain('data-screen-of=');
    expect(basic.match(/data-user-id=/g)).toHaveLength(1);
  });
});
