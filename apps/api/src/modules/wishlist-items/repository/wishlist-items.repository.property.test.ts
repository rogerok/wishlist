import { describe, expect, layer } from '@effect/vitest';
import { Arbitrary, Array, Effect, Layer, Order, Schema } from 'effect';
import { SqlClient } from 'effect/sql/SqlClient';

import type { WishlistItemPrice } from '#modules/wishlist-items/schemas/wishlist-item.schema.js';
import type { WishlistId } from '#modules/wishlists/schemas/wishlist.schema.js';

import { DBLive } from '#infra/db/db.service.js';
import { TestDatabaseLive } from '#infra/db/test-database.layer.js';
import { UserIdSchema } from '#modules/users/schemas/user.schema.js';
import { WishlistItemRepositoryLive } from '#modules/wishlist-items/repository/wishlist-items.repository.js';
import { listAllPages } from '#modules/wishlist-items/testing/list-all-pages.js';
import { WishlistIdSchema } from '#modules/wishlists/schemas/wishlist.schema.js';

const repositoryLayer = WishlistItemRepositoryLive.pipe(
  Layer.provideMerge(DBLive.pipe(Layer.provideMerge(TestDatabaseLive))),
);

// Удаление User каскадом удаляет его Wishlist и их Items: следующий прогон видит пустую таблицу.
const acquireOwnWishlist = Effect.acquireRelease(
  Effect.gen(function* () {
    const sql = yield* SqlClient;
    const [user] = yield* sql<{ id: string }>`
      INSERT INTO "public"."users" ("email", "display_name")
      VALUES ('items-traversal@example.test', 'Owner')
      RETURNING "id"
    `;
    const ownerId = UserIdSchema.make(
      user?.id ?? (yield* Effect.die('INSERT did not return the user')),
    );
    const [wishlist] = yield* sql<{ id: string }>`
      INSERT INTO "public"."wishlists" ("owner_id", "title")
      VALUES (${ownerId}, 'Gifts')
      RETURNING "id"
    `;
    const wishlistId = WishlistIdSchema.make(
      wishlist?.id ?? (yield* Effect.die('INSERT did not return the wishlist')),
    );

    return { ownerId, wishlistId };
  }),
  ({ ownerId }) =>
    SqlClient.pipe(
      Effect.flatMap(
        (sql) => sql`DELETE FROM "public"."users" WHERE "id" = ${ownerId}`,
      ),
      Effect.orDie,
    ),
);

type Row = {
  createdAt: Date;
  id: string;
  priority: number;
};

// Repository не даёт задать id и createdAt, поэтому строки для сортировки пишет SQL.
const insertItem = (wishlistId: WishlistId, { createdAt, id, priority }: Row) =>
  SqlClient.pipe(
    Effect.flatMap(
      (sql) => sql`
        INSERT INTO "public"."wishlist_items"
          ("id", "wishlist_id", "title", "priority", "created_at")
        VALUES (${id}, ${wishlistId}, 'Lamp', ${priority}, ${createdAt.toISOString()})
      `,
    ),
    Effect.orDie,
  );

// Порядок из спеки «Сортировка priority», записанный без SQL: `(priority, createdAt, id)` по убыванию.
const itemOrder = Order.flip(
  Order.combineAll([
    Order.mapInput(Order.Number, (row: Row) => row.priority),
    Order.mapInput(Order.Date, (row: Row) => row.createdAt),
    Order.mapInput(Order.String, (row: Row) => row.id),
  ]),
);

// Три priority и три момента на 30 строк дают много равных пар на границах страниц.
const sortValuesArb = Arbitrary.schema(
  Schema.Struct({
    priority: Schema.Literals([1, 2, 3]),
    createdAt: Schema.Literals([
      '2026-10-19T10:00:01.000Z',
      '2026-10-19T10:00:02.000Z',
      '2026-10-19T10:00:03.000Z',
    ]),
  }),
);

// id из индекса: два id в одном наборе не совпадут, и INSERT не упадёт на первичном ключе.
const idOf = (index: number) =>
  `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;

const rowsArb = Arbitrary.array(sortValuesArb, { maxLength: 30 }).pipe(
  Arbitrary.map((values) =>
    values.map(({ createdAt, priority }, index): Row => ({
      createdAt: new Date(createdAt),
      id: idOf(index),
      priority,
    })),
  ),
);

const limitArb = Arbitrary.schema(
  Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 5 })),
);

type PricedRow = {
  createdAt: Date;
  id: string;
  price: WishlistItemPrice;
};

// priority у всех строк одна: порядок задаёт только пресет цены.
const insertPricedItem = (
  wishlistId: WishlistId,
  { createdAt, id, price }: PricedRow,
) =>
  SqlClient.pipe(
    Effect.flatMap(
      (sql) => sql`
        INSERT INTO "public"."wishlist_items"
          ("id", "wishlist_id", "title", "priority", "price_amount", "price_currency", "created_at")
        VALUES (${id}, ${wishlistId}, 'Lamp', 2, ${price?.amount ?? null}, ${price?.currency ?? null}, ${createdAt.toISOString()})
      `,
    ),
    Effect.orDie,
  );

// Порядок из спеки «Сортировка priceAsc» и «Сортировка priceDesc», записанный без SQL и без номеров групп из
// пресетов: группы RUB, EUR, USD, без цены в обоих направлениях, внутри группы `(сумма, createdAt, id)` в направлении
// пресета. Сумма сравнивается как число: `"10.00"` больше `"2.50"`, хотя строкой меньше.
const currencyOrder = ['RUB', 'EUR', 'USD'] as const;

const groupOrder = Order.mapInput(Order.Number, ({ price }: PricedRow) =>
  price === null ? currencyOrder.length : currencyOrder.indexOf(price.currency),
);

const withinGroupOrder = Order.combineAll([
  Order.mapInput(Order.Number, ({ price }: PricedRow) =>
    price === null ? 0 : Number(price.amount),
  ),
  Order.mapInput(Order.Date, (row: PricedRow) => row.createdAt),
  Order.mapInput(Order.String, (row: PricedRow) => row.id),
]);

const priceOrder = {
  priceAsc: Order.combine(groupOrder, withinGroupOrder),
  priceDesc: Order.combine(groupOrder, Order.flip(withinGroupOrder)),
};

// Мало значений на 30 строк: много равных сумм внутри валюты и равных createdAt на границах страниц.
const priceValuesArb = Arbitrary.schema(
  Schema.Struct({
    price: Schema.NullOr(
      Schema.Struct({
        amount: Schema.Literals(['2.50', '10.00', '100.00']),
        currency: Schema.Literals(['RUB', 'EUR', 'USD']),
      }),
    ),
    createdAt: Schema.Literals([
      '2026-10-19T10:00:01.000Z',
      '2026-10-19T10:00:02.000Z',
    ]),
  }),
);

const pricedRowsArb = Arbitrary.array(priceValuesArb, { maxLength: 30 }).pipe(
  Arbitrary.map((values) =>
    values.map(({ createdAt, price }, index): PricedRow => ({
      createdAt: new Date(createdAt),
      id: idOf(index),
      price,
    })),
  ),
);

const pageSizes = (total: number, limit: number) =>
  Array.makeBy(Math.max(1, Math.ceil(total / limit)), (i) =>
    Math.min(limit, total - i * limit),
  );

layer(repositoryLayer, { timeout: '60 seconds' })(
  'WishlistItemRepository listReadable traversal',
  (it) => {
    describe('priority', () => {
      it.effect.prop(
        'Обход любого набора выдаёт каждый Item один раз в порядке спеки',
        { rows: rowsArb, limit: limitArb },
        ({ rows, limit }) =>
          Effect.gen(function* () {
            const viewer = yield* acquireOwnWishlist;
            yield* Effect.forEach(rows, (row) =>
              insertItem(viewer.wishlistId, row),
            );

            const pages = yield* listAllPages(viewer, 'priority', limit);

            expect(pages.flat().map(({ id }) => id)).toEqual(
              Array.sort(rows, itemOrder).map(({ id }) => id),
            );
            // Полные страницы до последней: короткая страница в середине или
            // лишняя пустая в конце дала бы другое число страниц.
            expect(pages.map((page) => page.length)).toEqual(
              pageSizes(rows.length, limit),
            );
          }).pipe(Effect.scoped),
        { arbitrary: { runs: 50, seed: 42 } },
      );
    });

    describe.each(['priceAsc', 'priceDesc'] as const)('%s', (sort) => {
      it.effect.prop(
        'Обход любого набора выдаёт каждый Item один раз в порядке спеки',
        { rows: pricedRowsArb, limit: limitArb },
        ({ rows, limit }) =>
          Effect.gen(function* () {
            const viewer = yield* acquireOwnWishlist;
            yield* Effect.forEach(rows, (row) =>
              insertPricedItem(viewer.wishlistId, row),
            );

            const pages = yield* listAllPages(viewer, sort, limit);

            expect(pages.flat().map(({ id }) => id)).toEqual(
              Array.sort(rows, priceOrder[sort]).map(({ id }) => id),
            );
            expect(pages.map((page) => page.length)).toEqual(
              pageSizes(rows.length, limit),
            );
          }).pipe(Effect.scoped),
        { arbitrary: { runs: 50, seed: 42 } },
      );
    });
  },
);
