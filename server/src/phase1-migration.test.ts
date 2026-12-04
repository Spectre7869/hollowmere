import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const migrationsDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'prisma', 'migrations');
const phase1Dir = readdirSync(migrationsDir).find((name) => name.endsWith('_phase1'));
const sql = phase1Dir ? readFileSync(join(migrationsDir, phase1Dir, 'migration.sql'), 'utf8') : '';

/** Index of the first match of `re` in the SQL, or -1. */
function at(re: RegExp): number {
  return sql.search(re);
}

describe('Phase-1 migration SQL', () => {
  it('exists', () => {
    expect(phase1Dir).toBeDefined();
    expect(sql.length).toBeGreaterThan(0);
  });

  it('backfills Space.inviteCode in four ordered steps', () => {
    const add = at(/ALTER TABLE "Space" ADD COLUMN\s+"inviteCode" TEXT;/);
    const update = at(/UPDATE "Space" SET "inviteCode" = "id"/);
    const notNull = at(/ALTER TABLE "Space" ALTER COLUMN "inviteCode" SET NOT NULL;/);
    const unique = at(/CREATE UNIQUE INDEX "Space_inviteCode_key" ON "Space"\("inviteCode"\);/);
    expect(add).toBeGreaterThanOrEqual(0);
    expect(update).toBeGreaterThan(add);
    expect(notNull).toBeGreaterThan(update);
    expect(unique).toBeGreaterThan(notNull);
    expect(sql).not.toMatch(/ADD COLUMN\s+"inviteCode" TEXT NOT NULL/);
  });

  it('inserts one default general channel per existing Space', () => {
    expect(sql).toMatch(
      /INSERT INTO "Channel"[^;]*SELECT gen_random_uuid\(\)::text, "id", 'general', true[^;]*FROM "Space";/,
    );
    expect(at(/INSERT INTO "Channel"/)).toBeGreaterThan(at(/CREATE TABLE "Channel"/));
  });

  it("backfills ChatMessage.channelId for 'everyone' messages after the general insert", () => {
    const update = at(/UPDATE "ChatMessage"[^;]*SET "channelId" = c\."id"/);
    expect(update).toBeGreaterThan(at(/INSERT INTO "Channel"/));
    expect(sql).toMatch(/m\."channel" = 'everyone'/);
    expect(sql).toMatch(/c\."isDefault" = true/);
  });

  it('creates the DeskClaim unique indexes', () => {
    expect(sql).toMatch(
      /CREATE UNIQUE INDEX "DeskClaim_spaceId_deskId_key" ON "DeskClaim"\("spaceId", "deskId"\);/,
    );
    expect(sql).toMatch(
      /CREATE UNIQUE INDEX "DeskClaim_spaceId_userId_key" ON "DeskClaim"\("spaceId", "userId"\);/,
    );
  });
});
