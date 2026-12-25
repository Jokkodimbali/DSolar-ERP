CREATE TABLE "CashTicket" (
  "id" UUID NOT NULL,
  "sourceType" TEXT NOT NULL,
  "sourceId" UUID NOT NULL,
  "businessDate" VARCHAR(10) NOT NULL,
  "sequence" INTEGER NOT NULL,
  "number" TEXT NOT NULL,
  "storeIds" UUID[] NOT NULL,
  "snapshot" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CashTicket_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CashTicket_sourceType_sourceId_key" ON "CashTicket"("sourceType", "sourceId");
CREATE UNIQUE INDEX "CashTicket_businessDate_sequence_key" ON "CashTicket"("businessDate", "sequence");
CREATE UNIQUE INDEX "CashTicket_number_key" ON "CashTicket"("number");
CREATE INDEX "CashTicket_businessDate_createdAt_idx" ON "CashTicket"("businessDate", "createdAt");

CREATE TABLE "ArchivedSalesPdf" (
  "id" UUID NOT NULL,
  "kind" TEXT NOT NULL,
  "sourceId" UUID NOT NULL,
  "number" TEXT NOT NULL,
  "storeIds" UUID[] NOT NULL,
  "content" BYTEA NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ArchivedSalesPdf_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ArchivedSalesPdf_kind_sourceId_key" ON "ArchivedSalesPdf"("kind", "sourceId");
CREATE INDEX "ArchivedSalesPdf_createdAt_idx" ON "ArchivedSalesPdf"("createdAt");
