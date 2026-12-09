-- A sales order has at most one non-cancelled invoice.
-- Cancelling a draft invoice must allow the order to be invoiced again; otherwise its
-- payments would remain on the customer account without any revenue being recorded.
DROP INDEX IF EXISTS "Invoice_orderId_unique";

CREATE UNIQUE INDEX "Invoice_orderId_active_unique"
ON "Invoice" ("orderId")
WHERE "orderId" IS NOT NULL AND "status" <> 'CANCELLED';
