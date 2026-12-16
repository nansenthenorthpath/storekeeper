CREATE TYPE "ImportStatus" AS ENUM ('UPLOADED', 'PARSING', 'READY', 'FAILED');
CREATE TYPE "ImportRowStatus" AS ENUM ('MATCHED', 'UNMATCHED', 'INVALID');

CREATE TABLE "import_jobs" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "warehouse_id" UUID NOT NULL REFERENCES "warehouses"("id") ON DELETE CASCADE,
  "author_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "filename" TEXT NOT NULL,
  "file" BYTEA NOT NULL,
  "status" "ImportStatus" NOT NULL DEFAULT 'UPLOADED',
  "total_rows" INTEGER NOT NULL DEFAULT 0,
  "processed_rows" INTEGER NOT NULL DEFAULT 0,
  "error" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now()
);

CREATE TABLE "import_rows" (
  "import_id" UUID NOT NULL REFERENCES "import_jobs"("id") ON DELETE CASCADE,
  "row_number" INTEGER NOT NULL,
  "sku" TEXT NOT NULL,
  "barcode" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "qty" TEXT NOT NULL,
  "price" TEXT NOT NULL,
  "lot_number" TEXT NOT NULL,
  "expires_on" TEXT NOT NULL,
  "status" "ImportRowStatus" NOT NULL,
  "reason" TEXT,
  "product_id" UUID REFERENCES "products"("id") ON DELETE RESTRICT,
  PRIMARY KEY ("import_id", "row_number")
);
CREATE INDEX "import_rows_by_status" ON "import_rows" ("import_id", "status", "row_number");

ALTER TABLE "documents" ADD COLUMN "import_id" UUID UNIQUE REFERENCES "import_jobs"("id") ON DELETE SET NULL;
