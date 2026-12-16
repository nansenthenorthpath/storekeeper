CREATE TYPE "InventoryStatus" AS ENUM ('ACTIVE', 'COMPLETED', 'CANCELLED');
CREATE TYPE "InventoryCellStatus" AS ENUM ('PENDING', 'COUNTED', 'EXCLUDED');

CREATE TABLE "inventories" (
  "id" UUID NOT NULL,
  "warehouse_id" UUID NOT NULL,
  "status" "InventoryStatus" NOT NULL DEFAULT 'ACTIVE',
  "created_by" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "closed_by" UUID,
  "closed_at" TIMESTAMPTZ(6),
  "adjustment_document_id" UUID,
  CONSTRAINT "inventories_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "inventories_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "inventories_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "inventories_closed_by_fkey" FOREIGN KEY ("closed_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "inventories_adjustment_document_id_fkey" FOREIGN KEY ("adjustment_document_id") REFERENCES "documents"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "closing_is_complete" CHECK ((status = 'ACTIVE') = (closed_at IS NULL) AND (closed_at IS NULL) = (closed_by IS NULL)),
  CONSTRAINT "only_completed_has_adjustment" CHECK (adjustment_document_id IS NULL OR status = 'COMPLETED')
);
CREATE UNIQUE INDEX "inventories_adjustment_document_id_key" ON "inventories"("adjustment_document_id");
CREATE INDEX "inventories_warehouse_id_created_at_idx" ON "inventories"("warehouse_id", "created_at");

CREATE TABLE "inventory_cells" (
  "inventory_id" UUID NOT NULL,
  "cell_id" UUID NOT NULL,
  "warehouse_id" UUID NOT NULL,
  "status" "InventoryCellStatus" NOT NULL DEFAULT 'PENDING',
  "active" BOOLEAN NOT NULL DEFAULT true,
  "counter_id" UUID,
  "claimed_at" TIMESTAMPTZ(6),
  "lease_expires_at" TIMESTAMPTZ(6),
  "chosen_attempt_id" UUID,
  CONSTRAINT "inventory_cells_pkey" PRIMARY KEY ("inventory_id", "cell_id"),
  CONSTRAINT "inventory_cells_inventory_id_fkey" FOREIGN KEY ("inventory_id") REFERENCES "inventories"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "inventory_cells_cell_fkey" FOREIGN KEY ("cell_id", "warehouse_id") REFERENCES "cells"("id", "warehouse_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "inventory_cells_counter_id_fkey" FOREIGN KEY ("counter_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "claim_is_complete" CHECK ((counter_id IS NULL) = (claimed_at IS NULL) AND (counter_id IS NULL) = (lease_expires_at IS NULL)),
  CONSTRAINT "counted_has_attempt" CHECK (status <> 'COUNTED' OR chosen_attempt_id IS NOT NULL)
);
CREATE UNIQUE INDEX "one_active_inventory_per_cell" ON "inventory_cells"("cell_id") WHERE active;

CREATE TABLE "count_attempts" (
  "id" UUID NOT NULL,
  "inventory_id" UUID NOT NULL,
  "cell_id" UUID NOT NULL,
  "counter_id" UUID NOT NULL,
  "submitted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT "count_attempts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "count_attempts_cell_fkey" FOREIGN KEY ("inventory_id", "cell_id") REFERENCES "inventory_cells"("inventory_id", "cell_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "count_attempts_counter_id_fkey" FOREIGN KEY ("counter_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "count_attempts_inventory_id_cell_id_counter_id_key" ON "count_attempts"("inventory_id", "cell_id", "counter_id");

ALTER TABLE "inventory_cells" ADD CONSTRAINT "inventory_cells_chosen_attempt_id_fkey"
  FOREIGN KEY ("chosen_attempt_id") REFERENCES "count_attempts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "count_lines" (
  "id" UUID NOT NULL,
  "attempt_id" UUID NOT NULL,
  "product_id" UUID NOT NULL,
  "unit" "Unit" NOT NULL,
  "lot_id" UUID,
  "lot_number" TEXT,
  "counted" DECIMAL(14,3) NOT NULL,
  "book_at_submit" DECIMAL(14,3) NOT NULL,
  CONSTRAINT "count_lines_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "count_lines_attempt_id_fkey" FOREIGN KEY ("attempt_id") REFERENCES "count_attempts"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "count_lines_product_fkey" FOREIGN KEY ("product_id", "unit") REFERENCES "products"("id", "unit") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "count_lines_lot_fkey" FOREIGN KEY ("lot_id", "product_id") REFERENCES "lots"("id", "product_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "count_not_negative" CHECK (counted >= 0 AND book_at_submit >= 0),
  CONSTRAINT "count_pieces_are_whole" CHECK (unit = 'KG' OR (counted = trunc(counted) AND book_at_submit = trunc(book_at_submit)))
);
CREATE INDEX "count_lines_attempt_id_idx" ON "count_lines"("attempt_id");

CREATE TABLE "cell_count_holds" (
  "cell_id" UUID NOT NULL,
  "inventory_id" UUID NOT NULL,
  "placed_by" UUID NOT NULL,
  "expires_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "cell_count_holds_pkey" PRIMARY KEY ("cell_id"),
  CONSTRAINT "cell_count_holds_cell_id_fkey" FOREIGN KEY ("cell_id") REFERENCES "cells"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "cell_count_holds_placed_by_fkey" FOREIGN KEY ("placed_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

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
  IF EXISTS (SELECT 1 FROM cell_count_holds h WHERE h.cell_id = NEW.cell_id AND h.expires_at > clock_timestamp()) THEN
    RAISE EXCEPTION 'cell % is under a count hold', NEW.cell_id USING ERRCODE = 'check_violation';
  END IF;
  IF blocked AND NEW.kind <> 'ADJUSTMENT' AND NOT (NEW.kind IN ('CELL_MOVE', 'TRANSFER_SHIP') AND NEW.qty < 0) THEN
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
