CREATE TABLE "checkpoint_marks" (
  "warehouse_id" UUID NOT NULL REFERENCES "warehouses"("id") ON DELETE CASCADE,
  "month_start" TIMESTAMPTZ(6) NOT NULL,
  "built_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  PRIMARY KEY ("warehouse_id", "month_start")
);

CREATE TABLE "balance_checkpoints" (
  "warehouse_id" UUID NOT NULL,
  "month_start" TIMESTAMPTZ(6) NOT NULL,
  "product_id" UUID NOT NULL,
  "lot_id" UUID NOT NULL,
  "transit" BOOLEAN NOT NULL,
  "qty" DECIMAL(16,3) NOT NULL,
  "amount" DECIMAL(22,5) NOT NULL,
  PRIMARY KEY ("warehouse_id", "month_start", "product_id", "lot_id", "transit"),
  FOREIGN KEY ("warehouse_id", "month_start") REFERENCES "checkpoint_marks"("warehouse_id", "month_start") ON DELETE CASCADE
);

CREATE TABLE "turnover_monthly" (
  "warehouse_id" UUID NOT NULL,
  "month_end" TIMESTAMPTZ(6) NOT NULL,
  "product_id" UUID NOT NULL,
  "category" "MovementCategory" NOT NULL,
  "qty" DECIMAL(16,3) NOT NULL,
  "amount" DECIMAL(22,5) NOT NULL,
  PRIMARY KEY ("warehouse_id", "month_end", "product_id", "category"),
  FOREIGN KEY ("warehouse_id", "month_end") REFERENCES "checkpoint_marks"("warehouse_id", "month_start") ON DELETE CASCADE
);

CREATE INDEX "stock_movements_reporting" ON "stock_movements" ("warehouse_id", "occurred_at") INCLUDE ("product_id", "lot_id", "cell_id", "category", "qty", "amount");
