/**
 * World reactions over Avatars (Req 47.4, 47.5, 47.7). Each `reaction:shown` adds one
 * 16×16 icon over the sender's Avatar, placed every frame by `reactionFloat`: it rises 24
 * world pixels and fades out over 2 s, or only fades in Lights_On_Mode, and goes at 2 s.
 *
 * Up to 6 show per Avatar; a seventh removes the oldest first. Each takes the next of six
 * horizontal slots, so stacked Reactions never sit exactly on top of each other.
 *
 * Elapsed time runs from local receipt (`now` passed to `show`), not the server's `at`,
 * so clock skew between server and browser cannot shift the animation.
 */
import { reactionFloat, type ReactionIcon } from '@hollowmere/shared';
import {
  QUICK_ICON_X,
  QUICK_ICON_Y,
  REACTION_STACK_LIMIT,
  reactionShowing,
  reactionSlotOffset,
  reactionTextureKey,
  type AvatarPositions,
  type IconFactory,
  type IconSprite,
} from './quick-icons';

interface ShownReaction {
  id: string;
  receivedAt: number;
  slot: number;
  sprite: IconSprite;
}

interface AvatarStack {
  /** Sequence number of the next Reaction; its slot is `next % 6`. */
  next: number;
  /** Oldest first. */
  items: ShownReaction[];
}

export class ReactionSprites {
  private readonly stacks = new Map<string, AvatarStack>();

  constructor(private readonly createIcon: IconFactory) {}

  /**
   * Shows Reaction `id` with `icon` over `userId`, received at `now`. A repeated `id` is
   * ignored; a seventh Reaction removes the oldest one first.
   */
  show(userId: string, id: string, icon: ReactionIcon, now: number): void {
    let stack = this.stacks.get(userId);
    if (stack?.items.some((r) => r.id === id) === true) return;
    const sprite = this.createIcon(reactionTextureKey(icon), 0);
    if (sprite === null) return;
    if (stack === undefined) {
      stack = { next: 0, items: [] };
      this.stacks.set(userId, stack);
    }
    while (stack.items.length >= REACTION_STACK_LIMIT) stack.items.shift()?.sprite.destroy();
    stack.items.push({ id, receivedAt: now, slot: stack.next % REACTION_STACK_LIMIT, sprite });
    stack.next++;
  }

  /**
   * Places every Reaction over its Avatar and removes those past 2 s or whose Avatar is
   * gone. Allocates nothing while no Reaction shows.
   */
  update(now: number, lightsOn: boolean, avatars: AvatarPositions): void {
    if (this.stacks.size === 0) return;
    for (const [userId, stack] of this.stacks) {
      const avatar = avatars.get(userId);
      if (avatar === undefined) {
        this.remove(userId);
        continue;
      }
      const items = stack.items;
      // All share one lifetime and arrive in order, so expired ones are at the front.
      while (items.length > 0 && !reactionShowing(now - items[0]!.receivedAt)) {
        items.shift()!.sprite.destroy();
      }
      if (items.length === 0) {
        this.stacks.delete(userId);
        continue;
      }
      for (const r of items) {
        const { dy, alpha } = reactionFloat(now - r.receivedAt, lightsOn);
        r.sprite.setPosition(
          avatar.x + QUICK_ICON_X + reactionSlotOffset(r.slot),
          avatar.y + QUICK_ICON_Y - Math.round(dy),
        );
        r.sprite.setAlpha(alpha);
      }
    }
  }

  /** Removes every Reaction over a User whose Avatar left. */
  remove(userId: string): void {
    const stack = this.stacks.get(userId);
    if (stack === undefined) return;
    for (const r of stack.items) r.sprite.destroy();
    this.stacks.delete(userId);
  }

  /** Number of Reactions showing over `userId`; for tests. */
  count(userId: string): number {
    return this.stacks.get(userId)?.items.length ?? 0;
  }

  /** The ids and slots over `userId`, oldest first; for tests. */
  shownOver(userId: string): { id: string; slot: number }[] {
    return (this.stacks.get(userId)?.items ?? []).map(({ id, slot }) => ({ id, slot }));
  }

  /** Destroys every Reaction (scene shutdown). */
  destroy(): void {
    for (const stack of this.stacks.values()) for (const r of stack.items) r.sprite.destroy();
    this.stacks.clear();
  }
}
