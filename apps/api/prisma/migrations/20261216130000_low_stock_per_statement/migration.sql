-- One posting can insert both a decrease and an increase for the same product (a cell move), so
-- the low-stock flag is decided from the balance after the whole statement, not after each row.
CREATE OR REPLACE FUNCTION movements_apply() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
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
    UPDATE warehouse_product_stock SET on_hand = on_hand + NEW.qty
    WHERE warehouse_id = NEW.warehouse_id AND product_id = NEW.product_id;
    IF NOT FOUND THEN
      INSERT INTO warehouse_product_stock AS w (warehouse_id, product_id, on_hand)
      VALUES (NEW.warehouse_id, NEW.product_id, NEW.qty)
      ON CONFLICT (warehouse_id, product_id) DO UPDATE SET on_hand = w.on_hand + EXCLUDED.on_hand;
    END IF;
  END IF;
  RETURN NULL;
END $$;

CREATE FUNCTION movements_flag_low_stock() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  UPDATE warehouse_product_stock w SET below_min = w.on_hand < w.min_qty
  FROM (
    SELECT DISTINCT n.warehouse_id, n.product_id
    FROM new_movements n JOIN cells c ON c.id = n.cell_id
    WHERE c.kind = 'STORAGE'
  ) touched
  WHERE w.warehouse_id = touched.warehouse_id AND w.product_id = touched.product_id
    AND w.on_hand <> w.min_qty
    AND w.below_min IS DISTINCT FROM (w.on_hand < w.min_qty);
  RETURN NULL;
END $$;

CREATE TRIGGER movements_flag_low_stock AFTER INSERT ON stock_movements
  REFERENCING NEW TABLE AS new_movements
  FOR EACH STATEMENT EXECUTE FUNCTION movements_flag_low_stock();
