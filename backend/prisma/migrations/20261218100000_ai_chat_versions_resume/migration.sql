-- AlterTable
ALTER TABLE "AiChat" ADD COLUMN     "pending" JSONB;

-- AlterTable
ALTER TABLE "AiChatMessage" ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "versions" JSONB;
