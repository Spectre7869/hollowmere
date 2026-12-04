-- Phase-1 migration (roles, desks, channels, reactions, moderation, attachments).
-- Generated with `prisma migrate diff --from-schema <old schema> --to-schema schema.prisma --script`,
-- then HAND-EDITED for existing data:
--   1. Space.inviteCode is added nullable, backfilled with UPDATE (= id), set NOT NULL, then given its unique index.
--   2. One default 'general' Channel is inserted for every existing Space.
--   3. ChatMessage.channelId is backfilled for existing 'everyone' messages (at the end of this file).

-- CreateEnum
CREATE TYPE "ModerationKind" AS ENUM ('ROLE_CHANGE', 'KICK', 'BAN', 'UNBAN', 'SPACE_RENAME', 'INVITE_ROTATE', 'DESK_ASSIGN', 'DESK_CLEAR', 'MESSAGE_DELETE', 'CHANNEL_ARCHIVE');

-- AlterTable (hand-edited: steps 1-3 of the inviteCode backfill)
ALTER TABLE "Space" ADD COLUMN "inviteCode" TEXT;
UPDATE "Space" SET "inviteCode" = "id" WHERE "inviteCode" IS NULL;
ALTER TABLE "Space" ALTER COLUMN "inviteCode" SET NOT NULL;

-- AlterTable
ALTER TABLE "ChatMessage" ADD COLUMN     "channelId" TEXT,
ADD COLUMN     "parentId" TEXT;

-- CreateTable
CREATE TABLE "DeskClaim" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "deskId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "assignedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeskClaim_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Channel" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "archivedAt" TIMESTAMP(3),

    CONSTRAINT "Channel_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChannelMember" (
    "channelId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChannelMember_pkey" PRIMARY KEY ("channelId","userId")
);

-- CreateTable
CREATE TABLE "MessageReaction" (
    "messageId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "icon" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MessageReaction_pkey" PRIMARY KEY ("messageId","userId","icon")
);

-- CreateTable
CREATE TABLE "ModerationEvent" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "targetId" TEXT,
    "kind" "ModerationKind" NOT NULL,
    "detail" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ModerationEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Attachment" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "uploaderId" TEXT NOT NULL,
    "messageId" TEXT,
    "name" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "blobKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Attachment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DeskClaim_spaceId_deskId_key" ON "DeskClaim"("spaceId", "deskId");

-- CreateIndex
CREATE UNIQUE INDEX "DeskClaim_spaceId_userId_key" ON "DeskClaim"("spaceId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "Channel_spaceId_name_key" ON "Channel"("spaceId", "name");

-- CreateIndex
CREATE INDEX "ModerationEvent_spaceId_createdAt_idx" ON "ModerationEvent"("spaceId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Attachment_blobKey_key" ON "Attachment"("blobKey");

-- CreateIndex
CREATE INDEX "Attachment_spaceId_idx" ON "Attachment"("spaceId");

-- CreateIndex
CREATE INDEX "Attachment_messageId_idx" ON "Attachment"("messageId");

-- CreateIndex (step 4 of the inviteCode backfill)
CREATE UNIQUE INDEX "Space_inviteCode_key" ON "Space"("inviteCode");

-- CreateIndex
CREATE INDEX "ChatMessage_channelId_parentId_createdAt_idx" ON "ChatMessage"("channelId", "parentId", "createdAt");

-- CreateIndex
CREATE INDEX "ChatMessage_parentId_createdAt_idx" ON "ChatMessage"("parentId", "createdAt");

-- AddForeignKey
ALTER TABLE "ChatMessage" ADD CONSTRAINT "ChatMessage_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "Channel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatMessage" ADD CONSTRAINT "ChatMessage_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "ChatMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeskClaim" ADD CONSTRAINT "DeskClaim_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "Space"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeskClaim" ADD CONSTRAINT "DeskClaim_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Channel" ADD CONSTRAINT "Channel_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "Space"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChannelMember" ADD CONSTRAINT "ChannelMember_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "Channel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChannelMember" ADD CONSTRAINT "ChannelMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MessageReaction" ADD CONSTRAINT "MessageReaction_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "ChatMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ModerationEvent" ADD CONSTRAINT "ModerationEvent_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "Space"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "Space"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "ChatMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill (hand-written): one default `general` channel per existing Space.
INSERT INTO "Channel" ("id", "spaceId", "name", "isDefault", "createdAt")
SELECT gen_random_uuid()::text, "id", 'general', true, CURRENT_TIMESTAMP
FROM "Space";

-- Backfill (hand-written): existing Everyone messages belong to the general channel.
UPDATE "ChatMessage" AS m
SET "channelId" = c."id"
FROM "Channel" AS c
WHERE m."channel" = 'everyone'
  AND c."spaceId" = m."spaceId"
  AND c."isDefault" = true
  AND m."channelId" IS NULL;
