-- AlterTable
ALTER TABLE "documents" ADD COLUMN     "received_by" UUID,
ADD COLUMN     "shipped_at" TIMESTAMPTZ(6),
ADD COLUMN     "shipped_by" UUID;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_shipped_by_fkey" FOREIGN KEY ("shipped_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_received_by_fkey" FOREIGN KEY ("received_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Rule 8: the reserved quantity of a balance is the sum of its reservation rows, and only this trigger writes it.
ALTER TABLE reservations ADD CONSTRAINT reservation_qty_positive CHECK (qty > 0);

CREATE FUNCTION reservations_apply() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE stock_balances SET reserved = reserved + NEW.qty
    WHERE cell_id = NEW.cell_id AND product_id = NEW.product_id AND lot_id = NEW.lot_id;
  ELSE
    UPDATE stock_balances SET reserved = reserved - OLD.qty
    WHERE cell_id = OLD.cell_id AND product_id = OLD.product_id AND lot_id = OLD.lot_id;
  END IF;
  RETURN NULL;
END $$;

CREATE TRIGGER reservations_apply AFTER INSERT OR DELETE ON reservations
  FOR EACH ROW EXECUTE FUNCTION reservations_apply();

REVOKE UPDATE, TRUNCATE ON reservations FROM app;

CREATE FUNCTION documents_reservations_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'RESERVED' AND NEW.status <> 'RESERVED'
     AND EXISTS (SELECT 1 FROM reservations r WHERE r.document_id = OLD.id) THEN
    RAISE EXCEPTION 'document % still has reservations', OLD.id USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER documents_reservations_guard BEFORE UPDATE ON documents
  FOR EACH ROW EXECUTE FUNCTION documents_reservations_guard();

-- Goods on the road may expire on the way, or already be expired in the destination's time zone,
-- so the expiry rule applies to storage cells only. Blocking rules are unchanged.
CREATE OR REPLACE FUNCTION movements_validate() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  blocked boolean;
  zone text;
  cell_kind "CellKind";
  expires date;
BEGIN
  SELECT c.is_blocked, c.kind, w.time_zone INTO blocked, cell_kind, zone
  FROM cells c JOIN warehouses w ON w.id = c.warehouse_id
  WHERE c.id = NEW.cell_id;
  IF blocked AND NOT (NEW.kind IN ('CELL_MOVE', 'TRANSFER_SHIP') AND NEW.qty < 0) THEN
    RAISE EXCEPTION 'cell % is blocked', NEW.cell_id USING ERRCODE = 'check_violation';
  END IF;
  SELECT l.expires_on INTO expires FROM lots l WHERE l.id = NEW.lot_id;
  IF cell_kind = 'STORAGE'
     AND NEW.kind NOT IN ('WRITE_OFF', 'ADJUSTMENT', 'REVERSAL', 'TRANSFER_RECEIVE', 'DISCREPANCY')
     AND lot_expired(expires, NEW.occurred_at, zone) THEN
    RAISE EXCEPTION 'lot % is expired', NEW.lot_id USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
