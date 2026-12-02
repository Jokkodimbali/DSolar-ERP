-- Opening inventory valuation is a posted accounting source. Include it in the
-- provenance view so the ledger guard accepts its entry on the first day of the
-- period. Zero-value imports do not create ledger entries and are not pending.
CREATE OR REPLACE VIEW "LedgerPendingSource" AS
WITH sources AS (
      SELECT 'INVOICE'::text AS type, id, "issuedAt" AS date, 1 AS priority
      FROM "Invoice" WHERE status = 'ISSUED' AND "totalTtc" > 0
      UNION ALL
      SELECT 'PAYMENT', id, "receivedAt", 2 FROM "Payment" WHERE amount > 0
      UNION ALL
      SELECT 'EXPENSE', id, "paidAt", 2 FROM "Expense"
      WHERE status IN ('PAID','REFUNDED') AND amount > 0
      UNION ALL
      SELECT 'GOODS_RECEIPT', r.id, r."receivedAt", 2 FROM "GoodsReceipt" r
      WHERE r.status = 'CONFIRMED' AND EXISTS (
        SELECT 1 FROM "GoodsReceiptLine" l WHERE l."receiptId" = r.id
        AND round(l.quantity * l."unitCost", 2) > 0
      )
      UNION ALL
      SELECT 'CREDIT_NOTE', id, "issuedAt", 3 FROM "CreditNote" WHERE amount > 0
      UNION ALL
      SELECT 'PAYMENT_REVERSAL', id, "createdAt", 3 FROM "PaymentReversal" WHERE amount > 0
      UNION ALL
      SELECT 'EXPENSE_REFUND', id, "endedAt", 3 FROM "Expense" WHERE status = 'REFUNDED' AND amount > 0
      UNION ALL
      SELECT 'SUPPLIER_RETURN', id, "confirmedAt", 3 FROM "SupplierReturn" WHERE status = 'CONFIRMED' AND total > 0
      UNION ALL
      SELECT 'CASH_TRANSFER', "transferKey", coalesce(min("createdAt") FILTER (WHERE amount < 0), min("createdAt")), 2
      FROM "CashMovement" WHERE "transferKey" IS NOT NULL GROUP BY "transferKey"
      UNION ALL
      SELECT 'CASH_MOVEMENT', m.id, m."createdAt", CASE WHEN m."reversalOfId" IS NULL THEN 2 ELSE 3 END
      FROM "CashMovement" m
      LEFT JOIN "CashMovement" original ON original.id = m."reversalOfId"
      WHERE m."transferKey" IS NULL AND m."paymentId" IS NULL AND original."paymentId" IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM "Expense" e WHERE e."cashMovementId" IN (m.id, original.id)
          OR e."refundMovementId" = m.id
        )
      UNION ALL
      SELECT 'CASH_VARIANCE', id, "closedAt", 4 FROM "CashSession"
      WHERE "closedAt" IS NOT NULL AND "counted" IS NOT NULL AND "expected" IS NOT NULL
        AND "counted" <> "expected"
      UNION ALL
      SELECT 'CASH_SESSION_OPENING', session.id, session."openedAt", 2
      FROM "CashSession" session
      LEFT JOIN LATERAL (
        SELECT previous."counted" FROM "CashSession" previous
        WHERE previous."registerId" = session."registerId" AND previous.id <> session.id
          AND previous."closedAt" IS NOT NULL AND previous."openedAt" < session."openedAt"
        ORDER BY previous."closedAt" DESC, previous."openedAt" DESC LIMIT 1
      ) previous ON true
      WHERE session.opening IS DISTINCT FROM coalesce(previous.counted, 0)
      UNION ALL
      SELECT 'STOCK_OPENING_VALUATION', batch.id, batch."effectiveAt" + 1, 0
      FROM "StockOpeningValuationBatch" batch
      WHERE EXISTS (
        SELECT 1 FROM "StockOpeningValuationLine" line
        WHERE line."batchId" = batch.id AND line."totalValue" > 0
      )
      UNION ALL
      SELECT 'STOCK_PERIODIC_VALUATION', p.id, p."endsAt", 5
      FROM "LedgerPeriod" p
      WHERE p."endsAt" < CURRENT_DATE
        AND NOT EXISTS (SELECT 1 FROM "LedgerStockPeriodValuation" v WHERE v."periodId" = p.id)
        AND (
          EXISTS (SELECT 1 FROM "StockOpeningValuationBatch" b
            WHERE b."effectiveAt" = p."startsAt" - 1)
          OR EXISTS (
            SELECT 1 FROM "LedgerPeriod" previous
            JOIN "LedgerStockPeriodValuation" valuation ON valuation."periodId" = previous.id
            WHERE previous."endsAt" = p."startsAt" - 1
          )
        )
    )
SELECT s.type, s.id, s.date, s.priority FROM sources s
WHERE NOT EXISTS (
  SELECT 1 FROM "LedgerEntry" e WHERE e."sourceType" = s.type
    AND e."sourceId" = s.id AND e."postedAt" IS NOT NULL
);
