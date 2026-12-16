import { PrismaClient } from '@prisma/client';
import { hash } from 'argon2';
import { randomUUID } from 'node:crypto';

const WAREHOUSES = [
  { name: 'Kyiv — Central', city: 'Kyiv', address: 'Kyiv, 1 Promyslova St', timeZone: 'Europe/Kyiv', slug: 'kyiv' },
  { name: 'Warsaw — West', city: 'Warsaw', address: 'Warszawa, ul. Magazynowa 7', timeZone: 'Europe/Warsaw', slug: 'warsaw' },
  { name: 'New York — Port', city: 'New York', address: 'New York, 12 Dock St', timeZone: 'America/New_York', slug: 'newyork' },
];
const ZONES = ['A', 'B', 'C', 'D'];
const WORDS = ['Coffee', 'Tea', 'Sugar', 'Flour', 'Oil', 'Rice', 'Buckwheat', 'Salt', 'Pasta', 'Cheese', 'Butter', 'Honey', 'Nuts', 'Chocolate', 'Cookies', 'Juice', 'Water', 'Yogurt', 'Kefir', 'Sausage'];
const SIZES = ['250 g', '500 g', '1 kg', '2 kg', '0.5 L', '1 L', 'pack of 10', 'box of 12'];

export const DEMO_PASSWORDS = { admin: 'Admin123!', manager: 'Manager123!', storekeeper: 'Keeper123!' };

async function main(): Promise<void> {
  const url = process.env.MIGRATION_DATABASE_URL;
  if (!url) throw new Error('MIGRATION_DATABASE_URL is required');
  const db = new PrismaClient({ datasourceUrl: url });
  try {
    if (await db.user.findUnique({ where: { email: 'admin@storekeeper.local' } })) {
      console.log('Seed data already present, skipping');
      return;
    }
    const [adminHash, managerHash, keeperHash] = await Promise.all([
      hash(DEMO_PASSWORDS.admin),
      hash(DEMO_PASSWORDS.manager),
      hash(DEMO_PASSWORDS.storekeeper),
    ]);

    const warehouses = [];
    for (const w of WAREHOUSES) {
      const warehouse = await db.warehouse.create({ data: { name: w.name, address: w.address, timeZone: w.timeZone } });
      await db.cell.create({ data: { warehouseId: warehouse.id, code: 'TRANSIT', zone: 'TRANSIT', kind: 'TRANSIT' } });
      await db.cell.createMany({
        data: Array.from({ length: 200 }, (_, i) => ({
          warehouseId: warehouse.id,
          code: `${ZONES[i % 4]}-${String(Math.floor(i / 20) + 1).padStart(2, '0')}-${String((i % 20) + 1).padStart(2, '0')}`,
          zone: ZONES[i % 4]!,
        })),
      });
      warehouses.push({ ...warehouse, slug: w.slug, city: w.city });
    }

    await db.user.create({ data: { email: 'admin@storekeeper.local', name: 'Administrator', role: 'ADMIN', passwordHash: adminHash } });
    await db.user.create({ data: { email: 'manager@storekeeper.local', name: 'Olena Koval', role: 'MANAGER', passwordHash: managerHash } });
    for (const w of warehouses) {
      for (const n of [1, 2]) {
        await db.user.create({
          data: {
            email: `keeper${n}.${w.slug}@storekeeper.local`,
            name: `Storekeeper ${n} (${w.city})`,
            role: 'STOREKEEPER',
            passwordHash: keeperHash,
            assignments: { create: { warehouseId: w.id } },
          },
        });
      }
    }

    await db.supplier.createMany({
      data: Array.from({ length: 10 }, (_, i) => ({ code: `SUP-${String(i + 1).padStart(3, '0')}`, name: `Supplier ${i + 1}` })),
    });

    const products = Array.from({ length: 2000 }, (_, i) => {
      const isKg = i % 5 === 0;
      return {
        id: randomUUID(),
        sku: `SKU-${String(i + 1).padStart(5, '0')}`,
        name: `${WORDS[i % WORDS.length]} ${isKg ? 'loose' : SIZES[i % SIZES.length]} #${i + 1}`,
        unit: isKg ? ('KG' as const) : ('PCS' as const),
        isBatch: i % 3 === 0,
      };
    });
    await db.product.createMany({ data: products });
    await db.barcode.createMany({ data: products.map((p, i) => ({ code: `482${String(1000000000 + i)}`, productId: p.id })) });

    for (const w of warehouses) {
      const cells = await db.cell.findMany({ where: { warehouseId: w.id, kind: 'STORAGE' }, orderBy: { code: 'asc' } });
      const keeper = await db.user.findFirstOrThrow({ where: { assignments: { some: { warehouseId: w.id } } } });
      const doc = await db.document.create({
        data: { type: 'RECEIPT', warehouseId: w.id, year: 2026, number: 1, date: new Date(), authorId: keeper.id, comment: 'Opening stock' },
      });
      await db.documentCounter.create({ data: { type: 'RECEIPT', warehouseId: w.id, year: 2026, last: 1 } });
      const stocked = products.slice(0, 150);
      for (const [index, p] of stocked.entries()) {
        const cell = cells[index % cells.length]!;
        const qty = p.unit === 'KG' ? (10 + (index % 7) * 2.5).toFixed(3) : String(20 + (index % 9) * 5);
        const price = (15 + (index % 40) * 3.25).toFixed(2);
        const expiresOn = p.isBatch ? new Date(Date.UTC(2027, index % 12, 1 + (index % 27))) : null;
        const lot = await db.lot.create({
          data: { productId: p.id, number: p.isBatch ? `LOT-${index + 1}` : `RCP-2026-000001/${index + 1}`, expiresOn, unitCost: price, isImplicit: !p.isBatch },
        });
        const line = await db.documentLine.create({
          data: { documentId: doc.id, position: index, productId: p.id, unit: p.unit, cellId: cell.id, lotId: lot.id, qty, price },
        });
        await db.lineAllocation.create({ data: { lineId: line.id, cellId: cell.id, lotId: lot.id, qty, auto: false } });
        await db.stockMovement.create({
          data: {
            documentId: doc.id, kind: 'RECEIPT', category: 'RECEIPT', warehouseId: w.id, cellId: cell.id,
            productId: p.id, unit: p.unit, lotId: lot.id, qty, amount: (Number(qty) * Number(price)).toFixed(5),
          },
        });
      }
      await db.document.update({ where: { id: doc.id }, data: { status: 'POSTED', postedAt: new Date() } });
      await db.warehouseProductStock.updateMany({ where: { warehouseId: w.id, productId: { in: stocked.slice(0, 30).map((p) => p.id) } }, data: { minQty: '25' } });
    }
    console.log('Seed complete: 3 warehouses, 600 cells, 2000 products, 9 users, opening stock for 150 products per warehouse');
  } finally {
    await db.$disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
