ALTER TABLE stock_movements
  ADD CONSTRAINT pieces_are_whole CHECK (unit = 'KG' OR qty = trunc(qty)),
  ADD CONSTRAINT movement_not_zero CHECK (qty <> 0);

ALTER TABLE stock_balances
  ADD CONSTRAINT non_negative_qty CHECK (qty >= 0),
  ADD CONSTRAINT reserved_within_qty CHECK (reserved >= 0 AND reserved <= qty),
  ADD CONSTRAINT pieces_are_whole_balance CHECK (unit = 'KG' OR (qty = trunc(qty) AND reserved = trunc(reserved)));

ALTER TABLE document_lines
  ADD CONSTRAINT pieces_are_whole_line CHECK (unit = 'KG' OR qty = trunc(qty)),
  ADD CONSTRAINT line_qty_positive CHECK (qty > 0),
  ADD CONSTRAINT line_price_non_negative CHECK (price >= 0);

ALTER TABLE line_allocations ADD CONSTRAINT allocation_qty_positive CHECK (qty > 0);
ALTER TABLE lots ADD CONSTRAINT lot_cost_non_negative CHECK (unit_cost >= 0);
ALTER TABLE warehouse_product_stock ADD CONSTRAINT min_qty_non_negative CHECK (min_qty >= 0);
ALTER TABLE documents
  ADD CONSTRAINT transfer_has_target CHECK ((type = 'TRANSFER') = (target_warehouse_id IS NOT NULL)),
  ADD CONSTRAINT transfer_target_differs CHECK (target_warehouse_id IS NULL OR target_warehouse_id <> warehouse_id),
  ADD CONSTRAINT write_off_has_reason CHECK (type <> 'WRITE_OFF' OR status = 'DRAFT' OR length(trim(coalesce(reason, ''))) > 0),
  ADD CONSTRAINT cancel_has_reason CHECK (status <> 'CANCELLED' OR length(trim(coalesce(cancel_reason, ''))) > 0);

CREATE UNIQUE INDEX one_transit_cell_per_warehouse ON cells (warehouse_id) WHERE kind = 'TRANSIT';
CREATE INDEX stock_balances_available ON stock_balances (warehouse_id, product_id) WHERE qty > 0;

CREATE FUNCTION movements_stamp() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.occurred_at := clock_timestamp();
  RETURN NEW;
END $$;

CREATE TRIGGER movements_stamp BEFORE INSERT ON stock_movements
  FOR EACH ROW EXECUTE FUNCTION movements_stamp();

CREATE FUNCTION movements_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'stock_movements is append-only' USING ERRCODE = 'restrict_violation';
END $$;

CREATE TRIGGER movements_append_only BEFORE UPDATE OR DELETE ON stock_movements
  FOR EACH ROW EXECUTE FUNCTION movements_append_only();

CREATE FUNCTION movements_apply() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  cell_kind "CellKind";
BEGIN
  UPDATE stock_balances SET qty = qty + NEW.qty
  WHERE cell_id = NEW.cell_id AND product_id = NEW.product_id AND lot_id = NEW.lot_id;
  IF NOT FOUND THEN
    INSERT INTO stock_balances (cell_id, product_id, lot_id, warehouse_id, unit, qty)
    VALUES (NEW.cell_id, NEW.product_id, NEW.lot_id, NEW.warehouse_id, NEW.unit, NEW.qty)
    ON CONFLICT (cell_id, product_id, lot_id) DO UPDATE SET qty = stock_balances.qty + EXCLUDED.qty;
  END IF;

  SELECT kind INTO cell_kind FROM cells WHERE id = NEW.cell_id;
  IF cell_kind = 'STORAGE' THEN
    INSERT INTO warehouse_product_stock AS w (warehouse_id, product_id, on_hand)
    VALUES (NEW.warehouse_id, NEW.product_id, NEW.qty)
    ON CONFLICT (warehouse_id, product_id) DO UPDATE SET
      on_hand = w.on_hand + EXCLUDED.on_hand,
      below_min = CASE
        WHEN w.on_hand + EXCLUDED.on_hand < w.min_qty THEN true
        WHEN w.on_hand + EXCLUDED.on_hand > w.min_qty THEN false
        ELSE w.below_min
      END;
  END IF;
  RETURN NULL;
END $$;

CREATE TRIGGER movements_apply AFTER INSERT ON stock_movements
  FOR EACH ROW EXECUTE FUNCTION movements_apply();

CREATE FUNCTION min_qty_changed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.min_qty IS DISTINCT FROM OLD.min_qty THEN
    IF NEW.on_hand < NEW.min_qty THEN
      NEW.below_min := true;
    ELSIF NEW.on_hand > NEW.min_qty THEN
      NEW.below_min := false;
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER min_qty_changed BEFORE UPDATE ON warehouse_product_stock
  FOR EACH ROW EXECUTE FUNCTION min_qty_changed();

CREATE FUNCTION document_transition_allowed(t "DocumentType", f "DocumentStatus", n "DocumentStatus") RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT (f, n) IN (('DRAFT', 'POSTED'), ('POSTED', 'CANCELLED'))
      AND NOT (t = 'TRANSFER' AND f = 'DRAFT')
    OR (t = 'SHIPMENT' AND (f, n) IN (('DRAFT', 'RESERVED'), ('RESERVED', 'POSTED'), ('RESERVED', 'DRAFT')))
    OR (t = 'WRITE_OFF' AND (f, n) IN (('DRAFT', 'PENDING_APPROVAL'), ('PENDING_APPROVAL', 'POSTED'), ('PENDING_APPROVAL', 'DRAFT')))
    OR (t = 'TRANSFER' AND (f, n) IN (('DRAFT', 'IN_TRANSIT'), ('IN_TRANSIT', 'POSTED')))
$$;

CREATE FUNCTION documents_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status <> 'DRAFT' AND (
    NEW.type, NEW.warehouse_id, NEW.target_warehouse_id, NEW.year, NEW.number, NEW.date,
    NEW.author_id, NEW.reason, NEW.comment, NEW.parent_id, NEW.created_at
  ) IS DISTINCT FROM (
    OLD.type, OLD.warehouse_id, OLD.target_warehouse_id, OLD.year, OLD.number, OLD.date,
    OLD.author_id, OLD.reason, OLD.comment, OLD.parent_id, OLD.created_at
  ) THEN
    RAISE EXCEPTION 'document header is immutable once it leaves DRAFT' USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.status <> OLD.status AND NOT document_transition_allowed(OLD.type, OLD.status, NEW.status) THEN
    RAISE EXCEPTION 'invalid transition % -> % for %', OLD.status, NEW.status, OLD.type USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER documents_guard BEFORE UPDATE ON documents
  FOR EACH ROW EXECUTE FUNCTION documents_guard();

CREATE FUNCTION documents_delete_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status <> 'DRAFT' THEN
    RAISE EXCEPTION 'only a draft document can be deleted' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN OLD;
END $$;

CREATE TRIGGER documents_delete_guard BEFORE DELETE ON documents
  FOR EACH ROW EXECUTE FUNCTION documents_delete_guard();

CREATE FUNCTION lines_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  doc_status "DocumentStatus";
BEGIN
  SELECT status INTO doc_status FROM documents WHERE id = COALESCE(NEW.document_id, OLD.document_id);
  IF doc_status IS NOT NULL AND doc_status <> 'DRAFT' THEN
    RAISE EXCEPTION 'document is not a draft' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;

CREATE TRIGGER lines_guard BEFORE INSERT OR UPDATE OR DELETE ON document_lines
  FOR EACH ROW EXECUTE FUNCTION lines_guard();

CREATE FUNCTION allocations_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  doc_status "DocumentStatus";
BEGIN
  SELECT d.status INTO doc_status
  FROM document_lines l JOIN documents d ON d.id = l.document_id
  WHERE l.id = COALESCE(NEW.line_id, OLD.line_id);
  IF doc_status IN ('POSTED', 'CANCELLED') THEN
    RAISE EXCEPTION 'allocations of a posted document are immutable' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;

CREATE TRIGGER allocations_guard BEFORE INSERT OR UPDATE OR DELETE ON line_allocations
  FOR EACH ROW EXECUTE FUNCTION allocations_guard();

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app;
REVOKE ALL ON _prisma_migrations FROM app;
REVOKE UPDATE, DELETE, TRUNCATE ON stock_movements FROM app;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON stock_balances FROM app;
REVOKE ALL ON warehouse_product_stock FROM app;
GRANT SELECT ON warehouse_product_stock TO app;
GRANT INSERT (warehouse_id, product_id, min_qty), UPDATE (min_qty) ON warehouse_product_stock TO app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO app;
