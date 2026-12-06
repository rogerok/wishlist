import { describe, expect, layer } from '@effect/vitest';
import {
  Arbitrary,
  Array,
  Effect,
  Layer,
  Option,
  Order,
  Schema,
  Stream,
} from 'effect';
import { SqlClient } from 'effect/sql/SqlClient';

import type { UserId } from '#modules/users/schemas/user.schema.js';
import type { PriorityCursor } from '#modules/wishlist-items/wishlist-items.sorts.js';
import type { WishlistId } from '#modules/wishlists/schemas/wishlist.schema.js';

import { DBLive } from '#infra/db/db.service.js';
import { TestDatabaseLive } from '#infra/db/test-database.layer.js';
import { UserIdSchema } from '#modules/users/schemas/user.schema.js';
import {
  WishlistItemRepository,
  WishlistItemRepositoryLive,
} from '#modules/wishlist-items/repository/wishlist-items.repository.js';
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

// Все страницы одним потоком. `Stream.paginate` вызывает функцию с курсором предыдущей страницы: первый вызов
// получает `undefined`, следующие получают `nextCursor`. Поток кончается, когда `nextCursor` равен `null`.
// Элемент потока — целая страница, чтобы свойство видело её размер.
const listAll = (
  viewer: { ownerId: UserId; wishlistId: WishlistId },
  limit: number,
) =>
  Effect.gen(function* () {
    const repository = yield* WishlistItemRepository;

    const pages = Stream.paginate(
      undefined as PriorityCursor | undefined,
      (cursor) =>
        repository
          .listReadable(
            viewer.ownerId,
            viewer.wishlistId,
            cursor === undefined ? { limit } : { limit, cursor },
          )
          .pipe(
            Effect.map(
              ({ items, nextCursor }) =>
                [[items], Option.fromNullishOr(nextCursor)] as const,
            ),
          ),
    );

    return yield* Stream.runCollect(pages);
  });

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

            const pages = yield* listAll(viewer, limit);

            expect(pages.flat().map(({ id }) => id)).toEqual(
              Array.sort(rows, itemOrder).map(({ id }) => id),
            );
            // Полные страницы до последней: короткая страница в середине или
            // лишняя пустая в конце дала бы другое число страниц.
            expect(pages.map((page) => page.length)).toEqual(
              Array.makeBy(Math.max(1, Math.ceil(rows.length / limit)), (i) =>
                Math.min(limit, rows.length - i * limit),
              ),
            );
          }).pipe(Effect.scoped),
        { arbitrary: { runs: 50, seed: 42 } },
      );
    });
  },
);
