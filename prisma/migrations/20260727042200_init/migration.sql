-- CreateEnum
CREATE TYPE "SyncStatus" AS ENUM ('PENDING', 'PROCESSING', 'SUCCESS', 'FAILED', 'SKIPPED');

-- CreateEnum
CREATE TYPE "SyncAction" AS ENUM ('CREATED', 'UPDATED', 'SKIPPED', 'FAILED');

-- CreateTable
CREATE TABLE "ProductMapping" (
    "id" SERIAL NOT NULL,
    "wooProductId" TEXT NOT NULL,
    "sapoProductId" TEXT,
    "sku" TEXT NOT NULL,
    "productName" TEXT,
    "lastPayloadHash" TEXT,
    "lastStatus" "SyncStatus" NOT NULL DEFAULT 'PENDING',
    "lastError" TEXT,
    "lastSyncedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductMapping_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SyncLog" (
    "id" SERIAL NOT NULL,
    "productMappingId" INTEGER,
    "wooProductId" TEXT,
    "sapoProductId" TEXT,
    "sku" TEXT,
    "action" "SyncAction" NOT NULL,
    "status" "SyncStatus" NOT NULL,
    "message" TEXT,
    "requestPayload" JSONB,
    "responsePayload" JSONB,
    "errorDetail" JSONB,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "SyncLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ProductMapping_wooProductId_key" ON "ProductMapping"("wooProductId");

-- CreateIndex
CREATE UNIQUE INDEX "ProductMapping_sku_key" ON "ProductMapping"("sku");

-- CreateIndex
CREATE INDEX "ProductMapping_sapoProductId_idx" ON "ProductMapping"("sapoProductId");

-- CreateIndex
CREATE INDEX "ProductMapping_lastStatus_idx" ON "ProductMapping"("lastStatus");

-- CreateIndex
CREATE INDEX "SyncLog_wooProductId_idx" ON "SyncLog"("wooProductId");

-- CreateIndex
CREATE INDEX "SyncLog_sapoProductId_idx" ON "SyncLog"("sapoProductId");

-- CreateIndex
CREATE INDEX "SyncLog_sku_idx" ON "SyncLog"("sku");

-- CreateIndex
CREATE INDEX "SyncLog_status_idx" ON "SyncLog"("status");

-- CreateIndex
CREATE INDEX "SyncLog_startedAt_idx" ON "SyncLog"("startedAt");

-- AddForeignKey
ALTER TABLE "SyncLog" ADD CONSTRAINT "SyncLog_productMappingId_fkey" FOREIGN KEY ("productMappingId") REFERENCES "ProductMapping"("id") ON DELETE SET NULL ON UPDATE CASCADE;
