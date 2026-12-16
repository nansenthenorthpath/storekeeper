CREATE TABLE "outbox" (
  "id" BIGSERIAL PRIMARY KEY,
  "type" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  "published_at" TIMESTAMPTZ(6)
);
CREATE INDEX "outbox_unpublished" ON "outbox" ("id") WHERE "published_at" IS NULL;

CREATE TABLE "notifications" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "kind" TEXT NOT NULL,
  "warehouse_id" UUID NOT NULL REFERENCES "warehouses"("id") ON DELETE CASCADE,
  "product_id" UUID NOT NULL REFERENCES "products"("id") ON DELETE CASCADE,
  "outbox_id" BIGINT NOT NULL,
  "read_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  UNIQUE ("user_id", "outbox_id")
);
CREATE INDEX "notifications_by_user" ON "notifications" ("user_id", "created_at" DESC);

CREATE TABLE "email_log" (
  "kind" TEXT NOT NULL,
  "warehouse_id" UUID NOT NULL REFERENCES "warehouses"("id") ON DELETE CASCADE,
  "local_date" DATE NOT NULL,
  "sent_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  PRIMARY KEY ("kind", "warehouse_id", "local_date")
);

CREATE TABLE "lot_expiry_announcements" (
  "warehouse_id" UUID NOT NULL REFERENCES "warehouses"("id") ON DELETE CASCADE,
  "lot_id" UUID NOT NULL REFERENCES "lots"("id") ON DELETE CASCADE,
  PRIMARY KEY ("warehouse_id", "lot_id")
);

CREATE FUNCTION stock_below_min_event() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  INSERT INTO outbox (type, payload)
  VALUES ('stock.below_min', jsonb_build_object('warehouseId', NEW.warehouse_id, 'productId', NEW.product_id));
  RETURN NULL;
END $$;

CREATE TRIGGER stock_below_min_event AFTER UPDATE OF below_min ON warehouse_product_stock
  FOR EACH ROW WHEN (NEW.below_min AND NOT OLD.below_min) EXECUTE FUNCTION stock_below_min_event();
