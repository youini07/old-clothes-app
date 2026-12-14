-- CreateTable
CREATE TABLE IF NOT EXISTS "CancelNotification" (
    "id" TEXT NOT NULL,
    "requestId" TEXT,
    "partnerId" TEXT,
    "customerName" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "sigungu" TEXT,
    "visitDate" TIMESTAMP(3),
    "isRead" BOOLEAN NOT NULL DEFAULT false,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CancelNotification_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CancelNotification_partnerId_isRead_createdAt_idx" ON "CancelNotification"("partnerId", "isRead", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CancelNotification_createdAt_idx" ON "CancelNotification"("createdAt");

-- AddForeignKey
DO $$
BEGIN
    ALTER TABLE "CancelNotification" ADD CONSTRAINT "CancelNotification_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "Request"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$
BEGIN
    ALTER TABLE "CancelNotification" ADD CONSTRAINT "CancelNotification_partnerId_fkey" FOREIGN KEY ("partnerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;
