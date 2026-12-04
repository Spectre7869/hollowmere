/**
 * Where the World_Renderer last drew each Avatar, in Tile units (the Avatar's top-left, so
 * its center is `x + 0.5`, `y + 0.5`). The World scene writes it every frame from the
 * interpolated positions, and client media reads it for distance-based volume (Req 14.1,
 * 14.6). It has no Phaser dependency, so media code never imports the renderer.
 */

export interface DrawnPosition {
  x: number;
  y: number;
}

export class DrawnPositions {
  private readonly positions = new Map<string, DrawnPosition>();

  set(userId: string, x: number, y: number): void {
    const current = this.positions.get(userId);
    if (current === undefined) this.positions.set(userId, { x, y });
    else {
      current.x = x;
      current.y = y;
    }
  }

  /** The drawn top-left of the User's Avatar in Tiles, or undefined when it is not drawn. */
  get(userId: string): DrawnPosition | undefined {
    const p = this.positions.get(userId);
    return p === undefined ? undefined : { x: p.x, y: p.y };
  }

  delete(userId: string): void {
    this.positions.delete(userId);
  }

  clear(): void {
    this.positions.clear();
  }
}

/** The application-wide store the World scene writes and client media reads. */
export const drawnPositions = new DrawnPositions();
