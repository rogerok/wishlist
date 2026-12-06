import type { SqlError } from 'effect/sql/SqlError';

import { describe, expect, layer } from '@effect/vitest';
import { Effect, Predicate } from 'effect';
import { SqlClient } from 'effect/sql/SqlClient';

import { TestDatabaseLive } from '#infra/db/test-database.layer.js';

const rejectionOf = (error: SqlError) => {
  const cause: unknown = Predicate.hasProperty(error.reason, 'cause')
    ? error.reason.cause
    : undefined;
  const read = (key: string) =>
    Predicate.hasProperty(cause, key) ? cause[key] : undefined;

  return {
    code: read('code'),
    constraint: read('constraint'),
    column: read('column'),
  };
};

const insertOwner = (email: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient;
    const [user] = yield* sql<{ id: string }>`
      INSERT INTO "public"."users" ("email", "display_name")
      VALUES (${email}, 'Owner')
      RETURNING "id"
    `;

    return user?.id ?? (yield* Effect.die('INSERT did not return the user'));
  });

const insertWishlist = (ownerId: string, title: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient;
    const [wishlist] = yield* sql<{ id: string }>`
      INSERT INTO "public"."wishlists" ("owner_id", "title")
      VALUES (${ownerId}, ${title})
      RETURNING "id"
    `;

    return (
      wishlist?.id ?? (yield* Effect.die('INSERT did not return the wishlist'))
    );
  });

const selectItemsOf = (wishlistId: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient;

    return yield* sql`
      SELECT * FROM "public"."wishlist_items"
      WHERE "wishlist_id" = ${wishlistId}
      ORDER BY "title"
    `;
  });

const deleteOwner = (ownerId: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient;
    yield* sql`DELETE FROM "public"."users" WHERE "id" = ${ownerId}`;
  });

layer(TestDatabaseLive, { timeout: '60 seconds' })(
  'Wishlist Items migration',
  (it) => {
    it.effect(
      'fills defaults for a direct insert with title and priority',
      () =>
        Effect.gen(function* () {
          const sql = yield* SqlClient;
          const ownerId = yield* insertOwner('item-minimal@example.test');
          const wishlistId = yield* insertWishlist(ownerId, 'Books');

          const [item] = yield* sql<{
            comment: string | null;
            createdAt: Date | null;
            id: string | null;
            priceAmount: string | null;
            priceCurrency: string | null;
            priority: number;
            sourceUrl: string | null;
            updatedAt: Date | null;
          }>`
          INSERT INTO "public"."wishlist_items" ("wishlist_id", "title", "priority")
          VALUES (${wishlistId}, 'Book', 2)
          RETURNING "id", "source_url" AS "sourceUrl", "price_amount" AS "priceAmount",
            "price_currency" AS "priceCurrency", "priority", "comment",
            "created_at" AS "createdAt", "updated_at" AS "updatedAt"
        `;

          expect(item).toMatchObject({
            comment: null,
            priceAmount: null,
            priceCurrency: null,
            priority: 2,
            sourceUrl: null,
          });
          expect(item?.id).toEqual(expect.any(String));
          expect(item?.createdAt).toBeInstanceOf(Date);
          expect(item?.updatedAt).toBeInstanceOf(Date);

          yield* deleteOwner(ownerId);
        }),
    );

    // design, решение 4: Schema опирается на то, что pg отдаёт numeric строкой.
    it.effect('returns the price amount as a string with two decimals', () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient;
        const ownerId = yield* insertOwner('item-numeric@example.test');
        const wishlistId = yield* insertWishlist(ownerId, 'Books');

        const [item] = yield* sql<{ priceAmount: unknown }>`
          INSERT INTO "public"."wishlist_items"
            ("wishlist_id", "title", "priority", "price_amount", "price_currency")
          VALUES (${wishlistId}, 'Lamp', 3, '19.9', 'RUB')
          RETURNING "price_amount" AS "priceAmount"
        `;

        expect(item?.priceAmount).toBe('19.90');

        yield* deleteOwner(ownerId);
      }),
    );

    it.effect('accepts the boundaries of every limited field', () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient;
        const ownerId = yield* insertOwner('item-boundaries@example.test');
        const wishlistId = yield* insertWishlist(ownerId, 'Books');

        yield* sql`
          INSERT INTO "public"."wishlist_items" ${sql.insert([
            {
              wishlistId,
              title: 'a'.repeat(255),
              priority: 1,
              comment: 'c'.repeat(1000),
              sourceUrl: `https://${'u'.repeat(2040)}`,
              priceAmount: '0.01',
              priceCurrency: 'EUR',
            },
            {
              wishlistId,
              title: 'b',
              priority: 3,
              comment: null,
              sourceUrl: null,
              priceAmount: '1000000',
              priceCurrency: 'USD',
            },
          ])}
        `;

        expect(yield* selectItemsOf(wishlistId)).toHaveLength(2);

        yield* deleteOwner(ownerId);
      }),
    );

    describe('rejects a row that breaks the contract', () => {
      const missingWishlistId = '00000000-0000-4000-8000-0000000000ff';

      // Каждая строка нарушает ровно одно правило; остальные поля допустимы.
      const violations = [
        {
          name: 'a blank title',
          row: { title: '   ' },
          rejection: {
            code: '23514',
            constraint: 'wishlist_items_title_not_blank_check',
          },
        },
        {
          name: 'a null title',
          row: { title: null },
          rejection: { code: '23502', column: 'title' },
        },
        {
          name: 'a title longer than 255',
          row: { title: 'a'.repeat(256) },
          rejection: { code: '22001' },
        },
        {
          name: 'a blank comment',
          row: { comment: '  ' },
          rejection: {
            code: '23514',
            constraint: 'wishlist_items_comment_not_blank_check',
          },
        },
        {
          name: 'a comment longer than 1000',
          row: { comment: 'a'.repeat(1001) },
          rejection: { code: '22001' },
        },
        {
          name: 'a source url without https',
          row: { sourceUrl: 'http://shop.example' },
          rejection: {
            code: '23514',
            constraint: 'wishlist_items_source_url_https_check',
          },
        },
        {
          name: 'a source url longer than 2048',
          row: { sourceUrl: `https://${'u'.repeat(2041)}` },
          rejection: { code: '22001' },
        },
        {
          name: 'a priority below 1',
          row: { priority: 0 },
          rejection: {
            code: '23514',
            constraint: 'wishlist_items_priority_range_check',
          },
        },
        {
          name: 'a priority above 3',
          row: { priority: 4 },
          rejection: {
            code: '23514',
            constraint: 'wishlist_items_priority_range_check',
          },
        },
        {
          name: 'a null priority',
          row: { priority: null },
          rejection: { code: '23502', column: 'priority' },
        },
        {
          name: 'an amount without a currency',
          row: { priceAmount: '10' },
          rejection: {
            code: '23514',
            constraint: 'wishlist_items_price_pair_check',
          },
        },
        {
          name: 'a currency without an amount',
          row: { priceCurrency: 'RUB' },
          rejection: {
            code: '23514',
            constraint: 'wishlist_items_price_pair_check',
          },
        },
        {
          name: 'a zero amount',
          row: { priceAmount: '0', priceCurrency: 'RUB' },
          rejection: {
            code: '23514',
            constraint: 'wishlist_items_price_amount_range_check',
          },
        },
        {
          name: 'a negative amount',
          row: { priceAmount: '-1', priceCurrency: 'RUB' },
          rejection: {
            code: '23514',
            constraint: 'wishlist_items_price_amount_range_check',
          },
        },
        {
          name: 'an amount above 1 000 000',
          row: { priceAmount: '1000000.01', priceCurrency: 'RUB' },
          rejection: {
            code: '23514',
            constraint: 'wishlist_items_price_amount_range_check',
          },
        },
        // Исключение из «ровно одного правила»: 10000000 больше и максимума
        // range_check, но numeric(9,2) отказывает при приведении, раньше CHECK.
        {
          name: 'an amount wider than numeric(9,2)',
          row: { priceAmount: '10000000', priceCurrency: 'RUB' },
          rejection: { code: '22003' },
        },
        {
          name: 'an unknown currency',
          row: { priceAmount: '10', priceCurrency: 'GBP' },
          rejection: {
            code: '23514',
            constraint: 'wishlist_items_price_currency_check',
          },
        },
        {
          name: 'a null wishlist',
          row: { wishlistId: null },
          rejection: { code: '23502', column: 'wishlist_id' },
        },
        {
          name: 'a wishlist that does not exist',
          row: { wishlistId: missingWishlistId },
          rejection: {
            code: '23503',
            constraint: 'wishlist_items_wishlist_id_fkey',
          },
        },
      ] as const;

      it.effect.each(violations)('$name', ({ name, row, rejection }) =>
        Effect.gen(function* () {
          const sql = yield* SqlClient;
          const ownerId = yield* insertOwner(
            `item-violation-${name.replaceAll(' ', '-')}@example.test`,
          );
          const wishlistId = yield* insertWishlist(ownerId, 'Books');

          const error = yield* Effect.flip(
            sql`
              INSERT INTO "public"."wishlist_items" ${sql.insert({
                wishlistId,
                title: 'Book',
                priority: 2,
                ...row,
              })}
            `,
          );

          expect(rejectionOf(error)).toMatchObject(rejection);
          expect(yield* selectItemsOf(wishlistId)).toHaveLength(0);

          yield* deleteOwner(ownerId);
        }),
      );
    });

    it.effect(
      'deletes items of a deleted wishlist and keeps other wishlists intact',
      () =>
        Effect.gen(function* () {
          const sql = yield* SqlClient;
          const ownerId = yield* insertOwner('item-cascade@example.test');
          const deletedId = yield* insertWishlist(ownerId, 'Deleted');
          const keptId = yield* insertWishlist(ownerId, 'Kept');
          yield* sql`
            INSERT INTO "public"."wishlist_items" ("wishlist_id", "title", "priority")
            VALUES (${deletedId}, 'First', 2), (${deletedId}, 'Second', 2),
              (${keptId}, 'Kept', 2)
          `;
          const keptBefore = yield* selectItemsOf(keptId);

          yield* sql`DELETE FROM "public"."wishlists" WHERE "id" = ${deletedId}`;

          expect(yield* selectItemsOf(deletedId)).toHaveLength(0);
          expect(yield* selectItemsOf(keptId)).toEqual(keptBefore);

          yield* deleteOwner(ownerId);
          expect(yield* selectItemsOf(keptId)).toHaveLength(0);
        }),
    );

    it.effect(
      'indexes items by wishlist in the order of the priority sort',
      () =>
        Effect.gen(function* () {
          const sql = yield* SqlClient;

          const indexes = yield* sql<{ indexdef: string; indexname: string }>`
          SELECT "indexname", "indexdef"
          FROM "pg_indexes"
          WHERE "schemaname" = 'public' AND "tablename" = 'wishlist_items'
          ORDER BY "indexname"
        `;

          expect(indexes).toEqual([
            {
              indexname: 'wishlist_items_pkey',
              indexdef:
                'CREATE UNIQUE INDEX wishlist_items_pkey ON public.wishlist_items USING btree (id)',
            },
            {
              indexname:
                'wishlist_items_wishlist_id_priority_created_at_id_idx',
              indexdef:
                'CREATE INDEX wishlist_items_wishlist_id_priority_created_at_id_idx ON public.wishlist_items USING btree (wishlist_id, priority DESC, created_at DESC, id DESC)',
            },
          ]);
        }),
    );
  },
);
