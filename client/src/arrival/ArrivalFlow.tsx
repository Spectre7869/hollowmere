import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { fetchHeadcount, headcountText } from './headcount-api';
import type { AvatarConfig } from '@hollowmere/shared';
import type { AssetLoader } from '../assets/asset-loader';
import { AvatarAssetsLoader, type AvatarAssets } from '../avatar/avatar-assets';
import { ArrivalController } from './arrival-controller';
import type { ArrivalState } from './arrival-machine';
import { ArrivalMessage } from './ArrivalMessage';
import { AvatarCustomizer } from './AvatarCustomizer';
import { joinSpace, spaceIdFromPath, type JoinedSession } from './join-api';
import { LanternLoader } from './LanternLoader';
import type { MediaSelection } from './mirror-state';
import { saveProfile, type SaveProfile } from './profile-api';
import { SeanceMirror } from './SeanceMirror';
import { loadSpaceAssets } from './space-assets';
import { LightsOnSwitch } from '../ui/SettingsPanel';

export interface ArrivalActions {
  retry(): void;
  completeCustomizer(displayName: string, avatarConfig: AvatarConfig): void;
  completeMirror(media: MediaSelection): void;
}

/** What the Avatar_Customizer needs: the loaded Avatar art and the profile save call. */
export interface CustomizerDeps {
  /** Set once the arrival load has finished; the customizer is unreachable before that. */
  avatar: AvatarAssets | null;
  save: SaveProfile;
}

/** Renders the one screen for `state`; `world` is the World screen's content. */
export function ArrivalScreens({
  state,
  actions,
  customizer,
  world,
}: {
  state: ArrivalState;
  actions: ArrivalActions;
  customizer: CustomizerDeps;
  world: (session: JoinedSession | null, media: MediaSelection | null) => ReactNode;
}) {
  switch (state.screen) {
    case 'loader':
      return <LanternLoader />;
    case 'customizer':
      if (customizer.avatar === null || state.session === null) return <LanternLoader />;
      return (
        <AvatarCustomizer
          user={state.session.user}
          avatar={customizer.avatar}
          save={customizer.save}
          onSaved={(name, config) => actions.completeCustomizer(name, config)}
        />
      );
    case 'mirror':
      return (
        <SeanceMirror
          displayName={state.displayName ?? ''}
          onJoin={(media) => actions.completeMirror(media)}
        />
      );
    case 'world':
      return <>{world(state.session, state.media)}</>;
    default:
      return <ArrivalMessage screen={state.screen} onRetry={() => actions.retry()} />;
  }
}

/**
 * The arrival screen above, then the Lights On strip in its own row below it (Req 27.1,
 * 57.9). The strip is part of the layout, not laid over the screen, so it never covers the
 * Avatar_Customizer's options. The World screen has no strip; Settings holds the switch.
 */
export function ArrivalLayout({
  settings,
  headcount = null,
  children,
}: {
  settings: boolean;
  /** "{n} spirits are haunting the office right now", or null to show nothing (Req 61.8). */
  headcount?: string | null;
  children: ReactNode;
}) {
  return (
    <div className="arrival-layout">
      <div className="arrival-layout__screen">{children}</div>
      {settings && headcount !== null && (
        <p className="arrival-headcount" role="status">
          {headcount}
        </p>
      )}
      {settings && (
        <div className="arrival-settings">
          <LightsOnSwitch />
        </div>
      )}
    </div>
  );
}

/**
 * The arrival flow for the page's Invite_Link (`/s/{spaceId}`): loader → Avatar_Customizer
 * → Seance_Mirror → World, or an error screen with retry (Req 1.1, 1.3–1.6, 1.8, 1.9).
 * The loader also waits for the Avatar part catalog, so the customizer opens ready to draw.
 */
export function ArrivalFlow({
  assets,
  pathname,
  world,
}: {
  assets: AssetLoader;
  pathname: string;
  world: (session: JoinedSession | null, media: MediaSelection | null) => ReactNode;
}) {
  const avatarLoader = useMemo(() => new AvatarAssetsLoader(assets), [assets]);
  const controller = useMemo(
    () =>
      new ArrivalController({
        spaceId: spaceIdFromPath(pathname),
        join: (id) => joinSpace(id),
        loadAssets: async () => {
          const [space, avatar] = await Promise.all([loadSpaceAssets(assets), avatarLoader.load()]);
          return space.ok ? avatar : space;
        },
      }),
    [assets, avatarLoader, pathname],
  );
  useEffect(() => {
    controller.start();
    return () => controller.stop();
  }, [controller]);
  const state = useSyncExternalStore(controller.subscribe, controller.getState);
  // The headcount is read once, when the arrival flow starts (Req 61.8).
  const [online, setOnline] = useState<number | null>(null);
  useEffect(() => {
    const code = spaceIdFromPath(pathname);
    if (code === null) return;
    let cancelled = false;
    void fetchHeadcount(code).then((n) => {
      if (!cancelled) setOnline(n);
    });
    return () => {
      cancelled = true;
    };
  }, [pathname]);
  return (
    <ArrivalLayout settings={state.screen !== 'world'} headcount={headcountText(online)}>
      <ArrivalScreens
        state={state}
        actions={controller}
        customizer={{
          avatar: avatarLoader.current,
          save: (name, config) => saveProfile(name, config),
        }}
        world={world}
      />
    </ArrivalLayout>
  );
}
