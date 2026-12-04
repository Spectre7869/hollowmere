/**
 * The ghost buddy (Req 61.5): the Candy Hunt reward. Once every candy is found, a small
 * ghost floats one Tile behind the local Avatar, opposite its facing, bobbing by up to 2 px
 * (not at all in Lights_On_Mode). Only the local User sees it.
 */
import { TILE_SIZE, type CardinalDirection } from '@hollowmere/shared';
import type { CandyHuntSnapshot } from '../candy/candy-hunt';

/** The ghost is the 16×16 Ghost reaction icon. */
export const BUDDY_SIZE = 16;
export const BUDDY_BOB_PX = 2;
export const BUDDY_BOB_MS = 1600;

/** True once the Hunt has candies and every one has been found. */
export function buddyUnlocked(hunt: CandyHuntSnapshot): boolean {
  return hunt.spots.length > 0 && hunt.spots.every((s) => hunt.found.has(s.areaName));
}

/** The buddy shows when unlocked and the "Ghost buddy" setting is On (Req 61.6). */
export function buddyVisible(unlocked: boolean, setting: 'on' | 'off'): boolean {
  return unlocked && setting === 'on';
}

const BEHIND: Readonly<Record<CardinalDirection, { dc: number; dr: number }>> = {
  north: { dc: 0, dr: 1 },
  south: { dc: 0, dr: -1 },
  east: { dc: -1, dr: 0 },
  west: { dc: 1, dr: 0 },
};

/** The Tile offset behind an Avatar facing `facing`. */
export function buddyBehind(facing: CardinalDirection): { dc: number; dr: number } {
  return BEHIND[facing];
}

/** The vertical bob at `now`, in whole pixels within ±2; 0 in Lights_On_Mode. */
export function buddyBob(now: number, lightsOn: boolean): number {
  if (lightsOn || !Number.isFinite(now)) return 0;
  return Math.round(-Math.sin((2 * Math.PI * now) / BUDDY_BOB_MS) * BUDDY_BOB_PX);
}

/**
 * Where the buddy's top-left corner goes, in Map pixels, for an Avatar drawn at
 * (`avatarX`, `avatarY`) (its Tile's top-left corner): centered on the Tile behind it.
 */
export function buddyPosition(
  avatarX: number,
  avatarY: number,
  facing: CardinalDirection,
  now: number,
  lightsOn: boolean,
): { x: number; y: number } {
  const { dc, dr } = buddyBehind(facing);
  const inset = (TILE_SIZE - BUDDY_SIZE) / 2;
  return {
    x: avatarX + dc * TILE_SIZE + inset,
    y: avatarY + dr * TILE_SIZE + inset + buddyBob(now, lightsOn),
  };
}
