-- Support the date/status scans that feed LedgerPendingSource and the automatic ledger worker.
CREATE INDEX "GoodsReceipt_status_receivedAt_idx" ON "GoodsReceipt" ("status", "receivedAt");
CREATE INDEX "GoodsReceiptLine_receiptId_idx" ON "GoodsReceiptLine" ("receiptId");
CREATE INDEX "Invoice_status_issuedAt_idx" ON "Invoice" ("status", "issuedAt");
CREATE INDEX "CreditNote_issuedAt_idx" ON "CreditNote" ("issuedAt");
CREATE INDEX "Payment_receivedAt_idx" ON "Payment" ("receivedAt");
CREATE INDEX "PaymentReversal_paymentId_idx" ON "PaymentReversal" ("paymentId");
CREATE INDEX "PaymentReversal_createdAt_idx" ON "PaymentReversal" ("createdAt");
CREATE INDEX "CashMovement_createdAt_idx" ON "CashMovement" ("createdAt");
CREATE INDEX "Expense_status_paidAt_idx" ON "Expense" ("status", "paidAt");
CREATE INDEX "Expense_status_endedAt_idx" ON "Expense" ("status", "endedAt");
CREATE INDEX "SupplierReturn_status_confirmedAt_idx" ON "SupplierReturn" ("status", "confirmedAt");
