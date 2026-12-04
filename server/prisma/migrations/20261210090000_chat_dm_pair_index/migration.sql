-- CreateIndex
CREATE INDEX "ChatMessage_spaceId_senderId_recipientId_createdAt_idx" ON "ChatMessage"("spaceId", "senderId", "recipientId", "createdAt");
