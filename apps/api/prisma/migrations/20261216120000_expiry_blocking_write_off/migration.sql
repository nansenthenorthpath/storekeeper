-- AlterTable
ALTER TABLE "document_lines" ADD COLUMN     "target_cell_id" UUID;

-- AlterTable
ALTER TABLE "documents" ADD COLUMN     "approved_at" TIMESTAMPTZ(6),
ADD COLUMN     "cancelled_at" TIMESTAMPTZ(6),
ADD COLUMN     "cancelled_by" UUID,
ADD COLUMN     "review_note" TEXT;

-- CreateIndex
CREATE INDEX "stock_movements_lot_id_idx" ON "stock_movements"("lot_id");

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_approved_by_fkey" FOREIGN KEY ("approved_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_cancelled_by_fkey" FOREIGN KEY ("cancelled_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_lines" ADD CONSTRAINT "document_lines_cell_id_fkey" FOREIGN KEY ("cell_id") REFERENCES "cells"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_lines" ADD CONSTRAINT "document_lines_target_cell_id_fkey" FOREIGN KEY ("target_cell_id") REFERENCES "cells"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Rule 6: a lot is unusable from the start of its expiry date in the warehouse's local time.
CREATE FUNCTION lot_expired(expires_on date, at timestamptz, zone text) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT expires_on IS NOT NULL AND expires_on <= (at AT TIME ZONE zone)::date
$$;

-- Rules 6 and 10, checked per movement. Runs after movements_stamp (triggers fire in name order),
-- so occurred_at is already the posting time.
CREATE FUNCTION movements_validate() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  blocked boolean;
  zone text;
  expires date;
BEGIN
  SELECT c.is_blocked, w.time_zone INTO blocked, zone
  FROM cells c JOIN warehouses w ON w.id = c.warehouse_id
  WHERE c.id = NEW.cell_id;
  IF blocked AND NOT (NEW.kind IN ('CELL_MOVE', 'TRANSFER_SHIP') AND NEW.qty < 0) THEN
    RAISE EXCEPTION 'cell % is blocked', NEW.cell_id USING ERRCODE = 'check_violation';
  END IF;
  SELECT l.expires_on INTO expires FROM lots l WHERE l.id = NEW.lot_id;
  IF NEW.kind NOT IN ('WRITE_OFF', 'ADJUSTMENT', 'REVERSAL', 'TRANSFER_RECEIVE', 'DISCREPANCY')
     AND lot_expired(expires, NEW.occurred_at, zone) THEN
    RAISE EXCEPTION 'lot % is expired', NEW.lot_id USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER movements_validate BEFORE INSERT ON stock_movements
  FOR EACH ROW EXECUTE FUNCTION movements_validate();

-- Expiry and cost are facts about goods already on the shelf: frozen once the lot has moved.
CREATE FUNCTION lots_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.product_id, NEW.expires_on, NEW.unit_cost) IS DISTINCT FROM (OLD.product_id, OLD.expires_on, OLD.unit_cost)
     AND EXISTS (SELECT 1 FROM stock_movements m WHERE m.lot_id = OLD.id) THEN
    RAISE EXCEPTION 'lot % has stock history; product, expiry and cost cannot change', OLD.id USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER lots_guard BEFORE UPDATE ON lots
  FOR EACH ROW EXECUTE FUNCTION lots_guard();

-- Rule 9: the cost is the sum of the write-off's own movements, inserted earlier in the same transaction.
CREATE FUNCTION write_off_approval_limit() RETURNS numeric LANGUAGE sql IMMUTABLE AS $$ SELECT 10000::numeric $$;

CREATE FUNCTION documents_write_off_limit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  total numeric;
BEGIN
  IF NEW.type = 'WRITE_OFF' AND NEW.status = 'POSTED' AND OLD.status <> 'POSTED' THEN
    SELECT coalesce(-sum(m.amount), 0) INTO total
    FROM stock_movements m WHERE m.document_id = NEW.id AND m.kind = 'WRITE_OFF';
    IF total > write_off_approval_limit() AND NOT (OLD.status = 'PENDING_APPROVAL' AND NEW.approved_by IS NOT NULL) THEN
      RAISE EXCEPTION 'write-off of % UAH needs manager approval', total USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER documents_write_off_limit BEFORE UPDATE ON documents
  FOR EACH ROW EXECUTE FUNCTION documents_write_off_limit();

ALTER TABLE documents
  ADD CONSTRAINT approval_is_complete CHECK ((approved_by IS NULL) = (approved_at IS NULL)),
  ADD CONSTRAINT cancellation_is_complete CHECK ((status = 'CANCELLED') = (cancelled_at IS NOT NULL AND cancelled_by IS NOT NULL));
