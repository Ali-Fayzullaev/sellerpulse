-- CreateEnum
CREATE TYPE "Marketplace" AS ENUM ('WB', 'OZON');

-- CreateEnum
CREATE TYPE "ShopStatus" AS ENUM ('ACTIVE', 'INVALID_KEY');

-- CreateTable
CREATE TABLE "Shop" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "marketplace" "Marketplace" NOT NULL,
    "name" TEXT NOT NULL,
    "clientId" TEXT,
    "apiKeyEnc" TEXT NOT NULL,
    "keyFingerprint" TEXT NOT NULL,
    "scopes" TEXT[],
    "status" "ShopStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Shop_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Shop_userId_idx" ON "Shop"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "Shop_userId_marketplace_keyFingerprint_key" ON "Shop"("userId", "marketplace", "keyFingerprint");

-- AddForeignKey
ALTER TABLE "Shop" ADD CONSTRAINT "Shop_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
