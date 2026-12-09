-- The persistent stock alert trigger now creates the detailed event. Remove the
-- older trigger so one stock change cannot create duplicate notifications.
DROP TRIGGER IF EXISTS notify_low_stock ON "StoreStock";
DROP FUNCTION IF EXISTS notify_low_stock();
