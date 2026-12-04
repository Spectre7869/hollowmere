/**
 * Which Users are online, per Space (Req 36.3). One room per Space runs in one process,
 * so this in-process set is exact. Each SpaceRoom updates it on join and leave; the member
 * list reads it.
 */
export interface OnlineRegistry {
  add(spaceId: string, userId: string): void;
  remove(spaceId: string, userId: string): void;
  isOnline(spaceId: string, userId: string): boolean;
  /** A copy of the ids online in the Space. */
  online(spaceId: string): ReadonlySet<string>;
}

export function createOnlineRegistry(): OnlineRegistry {
  const spaces = new Map<string, Set<string>>();
  return {
    add(spaceId, userId) {
      let users = spaces.get(spaceId);
      if (users === undefined) {
        users = new Set();
        spaces.set(spaceId, users);
      }
      users.add(userId);
    },
    remove(spaceId, userId) {
      const users = spaces.get(spaceId);
      if (users === undefined) return;
      users.delete(userId);
      if (users.size === 0) spaces.delete(spaceId);
    },
    isOnline: (spaceId, userId) => spaces.get(spaceId)?.has(userId) === true,
    online: (spaceId) => new Set(spaces.get(spaceId) ?? []),
  };
}
