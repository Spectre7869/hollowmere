import { useEffect, useRef, useState } from 'react';
import { parseMapFile, type GameMap } from '@hollowmere/shared';
import type { MediaSelection } from './arrival/mirror-state';
import type { AssetLoader } from './assets/asset-loader';
import { AvatarAssetsLoader, type AvatarAssets } from './avatar/avatar-assets';
import { bus } from './bus';
import { fetchChatHistory } from './chat/chat-api';
import { ChatCenter } from './chat/chat-center';
import { ChatButton, ChatPanel } from './chat/ChatPanel';
import { NotificationLetters } from './chat/NotificationLetters';
import { drawnPositions } from './drawn-positions';
import { getMode } from './mode';
import { OFFICE_MAP_PATH } from './game/world-data';
import type { MediaController } from './media/media-controller';
import { PeopleDirectory } from './net/people-directory';
import { RemotePeople } from './net/remote-people';
import { LinkPanelHost } from './ui/LinkPanel';
import { MediaControls } from './ui/MediaControls';
import { PeopleButton, PeoplePanel } from './ui/PeoplePanel';
import { PortraitBar } from './ui/PortraitBar';
import { DoorKnock } from './ui/DoorKnock';
import { ReactionPicker } from './ui/ReactionPicker';
import { attachReactionKeys } from './ui/reaction-keys';
import { RoomCallError } from './ui/RoomCallError';
import { Joystick } from './ui/Joystick';
import {
  HELP_GROUP_TITLE,
  MovementSettingsGroup,
  SettingsControl,
  SettingsGroup,
  SOUND_GROUP_TITLE,
  GhostBuddyRow,
  TutorialResetRow,
  VideoResetRow,
  ViewSettingRow,
} from './ui/SettingsPanel';
import { MovablePortraitBar } from './ui/MovablePortraitBar';
import { SoundToggles } from './ui/SoundToggles';
import { StatusSelector } from './ui/StatusSelector';
import { WhiteboardHost } from './ui/WhiteboardHost';
import { WorldTop } from './ui/WorldTop';
import { AreaBannerHost } from './ui/AreaBanner';
import { Tutorial } from './ui/Tutorial';
import { CandyHuntHost } from './ui/CandyHunt';
import { SpaceNameLabel } from './ui/SpaceNameLabel';
import { PostcardButton } from './ui/Postcard';
import { PhoneMenu } from './ui/PhoneMenu';
import { ShortcutsCard } from './ui/ShortcutsCard';
import { WispHost } from './ui/WispPanel';
import { shortcutFor, type ShortcutAction } from './ui/shortcuts';
import { attachTrickOrTreat } from './trick-or-treat';
import { attachFortunes } from './game/fortune';
import { candyHunt } from './candy/candy-hunt';
import { clientSettings } from './settings';
import { canShowMembersControl } from './admin/role-menu';
import { roleStore, useRole } from './net/role-store';
import { MembersButton, MembersHost } from './ui/MembersPanel';
import { rejoinFromInviteLink, SessionEndedScreen } from './ui/SessionEndedScreen';
import type { SessionEnded } from '@hollowmere/shared';
import { spaceNameStore } from './net/space-name-store';

/** The joined Space and User the World screen connects as. */
export interface WorldSession {
  spaceId: string;
  userId: string;
  /** The Space name from the join response; `space:renamed` replaces it later. */
  spaceName?: string;
}

/**
 * Hosts the Phaser game canvas, the SpaceRoom connection, and client media. Phaser, the
 * Colyseus SDK, and LiveKit are loaded lazily so the React shell (lantern loader,
 * Summoning screen) can render before those bundles arrive. They only meet through the
 * bus. The Avatar part catalog and layer images load through the same allowlisted
 * AssetLoader; if the catalog cannot load, Avatars draw as placeholder ghosts. Media
 * starts with the Seance_Mirror's devices and states (`media`), opening its own tracks.
 */
function WorldScreen({
  assets,
  session,
  media = null,
}: {
  assets: AssetLoader;
  session: WorldSession;
  media?: MediaSelection | null;
}) {
  const host = useRef<HTMLDivElement>(null);
  const audioHost = useRef<HTMLDivElement>(null);
  const [controller, setController] = useState<MediaController | null>(null);
  const [people, setPeople] = useState<RemotePeople | null>(null);
  const [chat, setChat] = useState<ChatCenter | null>(null);
  const [directory, setDirectory] = useState<PeopleDirectory | null>(null);
  const [peopleOpen, setPeopleOpen] = useState(false);
  // The parsed Map_File, for the door Knock action (Req 45.1).
  const [worldMap, setWorldMap] = useState<GameMap | null>(null);
  const [membersOpen, setMembersOpen] = useState(false);
  // The local display name, for the Ghost Postcard (Req 59.5).
  const [localName, setLocalName] = useState('');
  const localRole = useRole();
  // The Members control needs `members.view` and is hidden in basic mode (Req 36.1, 36.2).
  const showMembers = canShowMembersControl(localRole, getMode());
  const [avatarAssets, setAvatarAssets] = useState<AvatarAssets | null>(null);
  const { spaceId, userId } = session;
  // The selection is read once, when the World opens.
  const selection = useRef(media);

  useEffect(() => {
    const parent = host.current;
    const audio = audioHost.current;
    if (!parent || !audio) return;
    let game: { destroy(removeCanvas: boolean): void } | undefined;
    let connection: { stop(): void } | undefined;
    let mediaController: MediaController | undefined;
    let cancelled = false;
    // Names and looks for the Portrait_Bar; listening before the connection starts.
    const remotePeople = new RemotePeople(bus);
    remotePeople.start();
    setPeople(remotePeople);
    // Every connected User for the People_Panel; the Map's Areas arrive once it loads.
    const peopleDirectory = new PeopleDirectory(bus);
    peopleDirectory.start();
    setDirectory(peopleDirectory);
    void assets.loadMapText(OFFICE_MAP_PATH).then((text) => {
      if (cancelled || !text.ok) return;
      const map = parseMapFile(text.value, OFFICE_MAP_PATH);
      if (!map.ok) return;
      peopleDirectory.setAreas(map.value.areas);
      setWorldMap(map.value);
    });
    // The crystal ball's fortunes (Req 61.2).
    const offFortunes = attachFortunes(bus);
    // Answers to the local User's Knock (Req 59.8, 59.9).
    const offTrickOrTreat = attachTrickOrTreat(bus, {
      addBonusCandy: () => candyHunt.addBonus(),
      lightsOn: () => clientSettings.getSnapshot().lightsOnMode,
    });
    // Number keys 1–6 send World reactions while no text field has focus (Req 47.2).
    const offReactionKeys = attachReactionKeys(bus, document);
    // Chat_Panel state and notification letters; listening before the connection starts.
    const chatCenter = new ChatCenter({
      bus,
      spaceId,
      localUserId: userId,
      fetchHistory: fetchChatHistory,
    });
    chatCenter.start();
    setChat(chatCenter);
    const offLocalName = bus.on('presence:local', ({ presence }) => setLocalName(presence.name));
    const offConnection = bus.on('net:connection', (e) => {
      if (e.state === 'disconnected') console.warn(`World connection closed: ${e.message ?? ''}`);
    });
    void Promise.all([
      import('./game/create-game'),
      import('./net/space-connection'),
      import('./net/colyseus-room'),
      import('./media/start-media'),
      new AvatarAssetsLoader(assets).load(),
    ]).then(([{ createGame }, { SpaceConnection }, { joinSpaceRoom }, { startMedia }, avatar]) => {
      if (cancelled) return;
      if (!avatar.ok) {
        bus.emit('asset:error', {
          kind: 'catalog',
          path: avatar.error.field,
          message: avatar.error.message,
        });
      }
      // Media and the connection subscribe first, so they hear the first token, peer set,
      // and Presences, and the connection is listening when the World scene is ready.
      mediaController = startMedia({
        bus,
        localUserId: userId,
        selection: selection.current,
        positions: drawnPositions,
        audioHost: audio,
      });
      setController(mediaController);
      setAvatarAssets(avatar.ok ? avatar.value : null);
      const space = new SpaceConnection({
        localUserId: userId,
        join: () => joinSpaceRoom(spaceId),
        bus,
      });
      connection = space;
      void space.start();
      game = createGame(parent, assets, avatar.ok ? avatar.value : null);
    });
    return () => {
      cancelled = true;
      offLocalName();
      offConnection();
      offReactionKeys();
      offTrickOrTreat();
      offFortunes();
      setWorldMap(null);
      connection?.stop();
      mediaController?.stop();
      remotePeople.stop();
      peopleDirectory.stop();
      setDirectory(null);
      chatCenter.stop();
      setChat(null);
      setController(null);
      setPeople(null);
      setAvatarAssets(null);
      game?.destroy(true);
    };
  }, [assets, spaceId, userId]);

  // A demotion removes `members.view`: the control and the panel go away together.
  useEffect(() => {
    if (!showMembers) setMembersOpen(false);
  }, [showMembers]);

  // Basic mode (Req 33.1): the panels fill the narrow screen, so opening Chat closes People.
  useEffect(() => {
    if (chat === null || getMode() !== 'basic') return;
    const closeWhenChatOpens = () => {
      if (chat.getSnapshot().chat.open) setPeopleOpen(false);
    };
    return chat.subscribe(closeWhenChatOpens);
  }, [chat]);

  const togglePeople = () => {
    if (!peopleOpen && getMode() === 'basic') chat?.close();
    if (!peopleOpen) setMembersOpen(false);
    setPeopleOpen(!peopleOpen);
  };

  // Keyboard shortcuts (Req 61.3, 61.4): "?" for the card, C for Chat, P for People, and
  // comma for Settings. The listener reads the latest handlers through a ref.
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const shortcutActions = useRef<Record<ShortcutAction, () => void>>({
    help: () => undefined,
    chat: () => undefined,
    people: () => undefined,
    settings: () => undefined,
  });
  shortcutActions.current = {
    help: () => setShortcutsOpen((open) => !open),
    chat: () => chat?.toggle(),
    people: () => togglePeople(),
    settings: () =>
      host.current
        ?.closest('.world-screen')
        ?.querySelector<HTMLButtonElement>('.media-controls [data-menu-item="settings"]')
        ?.click(),
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const action = shortcutFor(e, document.activeElement);
      if (action === null) return;
      e.preventDefault();
      shortcutActions.current[action]();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  // Both panels sit on the left edge, so opening one closes the other.
  const toggleMembers = () => {
    if (!membersOpen) setPeopleOpen(false);
    setMembersOpen(!membersOpen);
  };

  return (
    <div className="world-screen">
      <div ref={host} className="game-canvas" data-testid="game-canvas" />
      <div ref={audioHost} className="media-audio" aria-hidden="true" />
      {/* Touch-only devices in Joystick mode: the floating Joystick (Req 62.1). */}
      <Joystick bus={bus} surface={host} />
      {controller !== null && (
        <MediaControls media={controller}>
          <StatusSelector bus={bus} />
          {/* Grouped: Display, Movement (touch-only), Sound, Help (Req 58.12). */}
          <SettingsControl
            display={
              <>
                <ViewSettingRow />
                <GhostBuddyRow />
                <VideoResetRow />
              </>
            }
          >
            <MovementSettingsGroup />
            <SettingsGroup title={SOUND_GROUP_TITLE}>
              <SoundToggles />
            </SettingsGroup>
            <SettingsGroup title={HELP_GROUP_TITLE}>
              <TutorialResetRow />
            </SettingsGroup>
          </SettingsControl>
          {/* The reaction picker stays in basic mode (Req 33.1, 47.1). */}
          <ReactionPicker bus={bus} />
          <PostcardButton bus={bus} name={localName} />
          <PeopleButton open={peopleOpen} onToggle={togglePeople} />
          {showMembers && <MembersButton open={membersOpen} onToggle={toggleMembers} />}
          {chat !== null && <ChatButton chat={chat} />}
          {/* Touch-only devices: everything else is in the Menu (Req 60.3). */}
          <PhoneMenu />
        </MediaControls>
      )}
      {chat !== null && people !== null && (
        <ChatPanel chat={chat} people={people} avatar={avatarAssets} />
      )}
      {chat !== null && directory !== null && (
        <PeoplePanel
          open={peopleOpen}
          onClose={() => setPeopleOpen(false)}
          directory={directory}
          bus={bus}
          openDirect={(userId) => chat.openDirect(userId)}
          avatar={avatarAssets}
        />
      )}
      {showMembers && (
        <MembersHost
          spaceId={spaceId}
          userId={userId}
          bus={bus}
          open={membersOpen}
          onClose={() => setMembersOpen(false)}
        />
      )}
      {/* The top edge: Portrait_Bar, then the letters, then notices (Req 58.4). */}
      <WorldTop
        portraits={
          controller !== null &&
          people !== null && (
            // The bar can be dragged anywhere on screen (Req 60.7).
            <MovablePortraitBar>
              <PortraitBar media={controller} people={people} avatar={avatarAssets} />
            </MovablePortraitBar>
          )
        }
        letters={chat !== null && <NotificationLetters center={chat} />}
        notices={controller !== null && <RoomCallError media={controller} />}
        banner={<AreaBannerHost bus={bus} map={worldMap} />}
      />
      <DoorKnock bus={bus} map={worldMap} />
      <CandyHuntHost bus={bus} map={worldMap} spaceId={spaceId} />
      {/* First-visit tutorial cards above the toolbar (Req 58.11). */}
      <Tutorial bus={bus} peopleOpen={peopleOpen} media={controller} />
      <LinkPanelHost bus={bus} />
      {shortcutsOpen && <ShortcutsCard onClose={() => setShortcutsOpen(false)} />}
      {/* Wisp's dialogue at the front desk (Req 63.3, 63.4). */}
      <WispHost
        bus={bus}
        name={localName}
        onOpenPeople={() => {
          if (!peopleOpen) togglePeople();
        }}
      />
      <WhiteboardHost bus={bus} />
      <SpaceNameLabel />
    </div>
  );
}

/**
 * The World screen, or the session-ended screen once the server removes this User (Req 38.6,
 * 39.4). The SpaceConnection stops itself and emits `session:ended`; unmounting the World
 * then stops media, the chat center, and the Phaser game through the World's own cleanup.
 * The local Role also follows the bus here, so it is known before the first message.
 */
export function GameCanvas(props: {
  assets: AssetLoader;
  session: WorldSession;
  media?: MediaSelection | null;
}) {
  const [ended, setEnded] = useState<SessionEnded | null>(null);
  // The Space name starts from the join response and follows `space:renamed`.
  const joinedName = props.session.spaceName ?? null;
  useEffect(() => {
    spaceNameStore.setName(joinedName);
    const offName = spaceNameStore.attach(bus);
    return () => {
      offName();
      spaceNameStore.setName(null);
    };
  }, [joinedName]);
  useEffect(() => {
    const offRole = roleStore.attach(bus);
    const offEnded = bus.on('session:ended', (e) => {
      roleStore.setRole(null);
      setEnded(e);
    });
    return () => {
      offRole();
      offEnded();
      roleStore.setRole(null);
    };
  }, []);
  if (ended !== null) {
    return <SessionEndedScreen reason={ended.reason} onRejoin={rejoinFromInviteLink} />;
  }
  return <WorldScreen {...props} />;
}
