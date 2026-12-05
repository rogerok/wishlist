import { describe, expect, layer } from '@effect/vitest';
import { Effect, Layer, Option } from 'effect';
import { SqlClient } from 'effect/sql/SqlClient';

import type { WishlistItemBody } from '#modules/wishlist-items/schemas/wishlist-item-body.schema.js';
import type { WishlistItemId } from '#modules/wishlist-items/schemas/wishlist-item.schema.js';
import type { WishlistId } from '#modules/wishlists/schemas/wishlist.schema.js';

import { DBLive } from '#infra/db/db.service.js';
import { TestDatabaseLive } from '#infra/db/test-database.layer.js';
import { UserIdSchema } from '#modules/users/schemas/user.schema.js';
import {
  WishlistItemRepository,
  WishlistItemRepositoryLive,
} from '#modules/wishlist-items/repository/wishlist-items.repository.js';
import { WishlistItemIdSchema } from '#modules/wishlist-items/schemas/wishlist-item.schema.js';
import { WishlistIdSchema } from '#modules/wishlists/schemas/wishlist.schema.js';

const repositoryLayer = WishlistItemRepositoryLive.pipe(
  Layer.provideMerge(DBLive.pipe(Layer.provideMerge(TestDatabaseLive))),
);

const body = (overrides: Partial<WishlistItemBody> = {}): WishlistItemBody => ({
  title: 'Lamp',
  sourceUrl: null,
  price: null,
  priority: 'medium',
  comment: null,
  ...overrides,
});

// Удаление User каскадом удаляет его Wishlist и их Items.
const acquireUser = (email: string) =>
  Effect.acquireRelease(
    Effect.gen(function* () {
      const sql = yield* SqlClient;
      const [user] = yield* sql<{ id: string }>`
        INSERT INTO "public"."users" ("email", "display_name")
        VALUES (${email}, 'Owner')
        RETURNING "id"
      `;

      return UserIdSchema.make(
        user?.id ?? (yield* Effect.die('INSERT did not return the user')),
      );
    }),
    (id) =>
      SqlClient.pipe(
        Effect.flatMap(
          (sql) => sql`DELETE FROM "public"."users" WHERE "id" = ${id}`,
        ),
        Effect.orDie,
      ),
  );

const past = new Date('2020-01-01T00:00:00.000Z');

// Wishlist и Item создаются прямым SQL: тест одного метода не зависит от другого.
const insertWishlist = (ownerId: string, visibility: 'private' | 'public') =>
  Effect.gen(function* () {
    const sql = yield* SqlClient;
    const [row] = yield* sql<{ id: string }>`
      INSERT INTO "public"."wishlists"
        ("owner_id", "title", "visibility", "created_at", "updated_at")
      VALUES (${ownerId}, 'Gifts', ${visibility}, ${past}, ${past})
      RETURNING "id"
    `;

    return WishlistIdSchema.make(
      row?.id ?? (yield* Effect.die('INSERT did not return the wishlist')),
    );
  });

const insertItem = (wishlistId: WishlistId) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient;
    const [row] = yield* sql<{ id: string }>`
      INSERT INTO "public"."wishlist_items"
        ("wishlist_id", "title", "priority", "created_at", "updated_at")
      VALUES (${wishlistId}, 'Lamp', 2, ${past}, ${past})
      RETURNING "id"
    `;

    return WishlistItemIdSchema.make(
      row?.id ?? (yield* Effect.die('INSERT did not return the item')),
    );
  });

const countItems = (wishlistId: WishlistId) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient;
    const [row] = yield* sql<{ count: string }>`
      SELECT count(*) AS "count" FROM "public"."wishlist_items"
      WHERE "wishlist_id" = ${wishlistId}
    `;

    return Number(row?.count);
  });

const missingId = '00000000-0000-4000-8000-000000000abc';

const readItem = (itemId: WishlistItemId) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient;
    const [row] = yield* sql<{
      createdAt: Date;
      title: string;
      updatedAt: Date;
      wishlistId: string;
    }>`
      SELECT "wishlist_id", "title", "created_at", "updated_at"
      FROM "public"."wishlist_items" WHERE "id" = ${itemId}
    `;

    return Option.fromUndefinedOr(row);
  });

const readWishlistUpdatedAt = (wishlistId: WishlistId) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient;
    const [row] = yield* sql<{ updatedAt: Date }>`
      SELECT "updated_at" FROM "public"."wishlists" WHERE "id" = ${wishlistId}
    `;

    return row?.updatedAt;
  });

layer(repositoryLayer, { timeout: '60 seconds' })(
  'WishlistItemRepository',
  (it) => {
    describe('create', () => {
      it.effect('returns the Item saved in the own Wishlist', () =>
        Effect.gen(function* () {
          const repository = yield* WishlistItemRepository;
          const ownerId = yield* acquireUser('create-own@example.test');
          const wishlistId = yield* insertWishlist(ownerId, 'private');

          const item = yield* repository.create(
            ownerId,
            wishlistId,
            body({
              sourceUrl: 'https://shop.example/lamp',
              price: { amount: '19.9', currency: 'EUR' },
              priority: 'high',
              comment: 'Blue',
            }),
          );

          expect(Option.getOrThrow(item)).toMatchObject({
            wishlistId,
            title: 'Lamp',
            sourceUrl: 'https://shop.example/lamp',
            price: { amount: '19.90', currency: 'EUR' },
            priority: 'high',
            comment: 'Blue',
          });
          expect(yield* countItems(wishlistId)).toBe(1);
        }).pipe(Effect.scoped),
      );

      it.effect(
        'returns None and writes nothing for a foreign Public Wishlist',
        () =>
          Effect.gen(function* () {
            const repository = yield* WishlistItemRepository;
            const ownerId = yield* acquireUser('create-owner@example.test');
            const strangerId = yield* acquireUser(
              'create-stranger@example.test',
            );
            const wishlistId = yield* insertWishlist(ownerId, 'public');

            const item = yield* repository.create(
              strangerId,
              wishlistId,
              body(),
            );

            expect(item).toStrictEqual(Option.none());
            expect(yield* countItems(wishlistId)).toBe(0);
          }).pipe(Effect.scoped),
      );

      it.effect('returns None for a missing Wishlist', () =>
        Effect.gen(function* () {
          const repository = yield* WishlistItemRepository;
          const ownerId = yield* acquireUser('create-missing@example.test');

          const item = yield* repository.create(
            ownerId,
            WishlistIdSchema.make(missingId),
            body(),
          );

          expect(item).toStrictEqual(Option.none());
        }).pipe(Effect.scoped),
      );
    });

    describe('getReadable', () => {
      it.effect('returns the Item of the own Private Wishlist', () =>
        Effect.gen(function* () {
          const repository = yield* WishlistItemRepository;
          const ownerId = yield* acquireUser('read-own@example.test');
          const wishlistId = yield* insertWishlist(ownerId, 'private');
          const itemId = yield* insertItem(wishlistId);

          const item = yield* repository.getReadable(
            ownerId,
            wishlistId,
            itemId,
          );

          expect(Option.getOrThrow(item)).toMatchObject({
            id: itemId,
            wishlistId,
            priority: 'medium',
            price: null,
          });
        }).pipe(Effect.scoped),
      );

      it.effect('returns the Item of a foreign Public Wishlist', () =>
        Effect.gen(function* () {
          const repository = yield* WishlistItemRepository;
          const ownerId = yield* acquireUser('read-public-owner@example.test');
          const strangerId = yield* acquireUser(
            'read-public-stranger@example.test',
          );
          const wishlistId = yield* insertWishlist(ownerId, 'public');
          const itemId = yield* insertItem(wishlistId);

          const item = yield* repository.getReadable(
            strangerId,
            wishlistId,
            itemId,
          );

          expect(Option.getOrThrow(item)).toMatchObject({
            id: itemId,
            wishlistId,
          });
        }).pipe(Effect.scoped),
      );

      it.effect('returns None for the Item of a foreign Private Wishlist', () =>
        Effect.gen(function* () {
          const repository = yield* WishlistItemRepository;
          const ownerId = yield* acquireUser('read-private-owner@example.test');
          const strangerId = yield* acquireUser(
            'read-private-stranger@example.test',
          );
          const wishlistId = yield* insertWishlist(ownerId, 'private');
          const itemId = yield* insertItem(wishlistId);

          const item = yield* repository.getReadable(
            strangerId,
            wishlistId,
            itemId,
          );

          expect(item).toStrictEqual(Option.none());
        }).pipe(Effect.scoped),
      );

      it.effect('returns None for an Item of another Wishlist', () =>
        Effect.gen(function* () {
          const repository = yield* WishlistItemRepository;
          const ownerId = yield* acquireUser('read-other@example.test');
          const wishlistW = yield* insertWishlist(ownerId, 'private');
          const wishlistV = yield* insertWishlist(ownerId, 'private');
          const itemOfV = yield* insertItem(wishlistV);

          const item = yield* repository.getReadable(
            ownerId,
            wishlistW,
            itemOfV,
          );

          expect(item).toStrictEqual(Option.none());
        }).pipe(Effect.scoped),
      );
    });

    describe('update', () => {
      const changes = body({
        title: 'Desk lamp',
        sourceUrl: 'https://shop.example/desk-lamp',
        price: { amount: '5', currency: 'USD' },
        priority: 'low',
        comment: 'Warm light',
      });

      it.effect('returns the Item with every field replaced', () =>
        Effect.gen(function* () {
          const repository = yield* WishlistItemRepository;
          const ownerId = yield* acquireUser('update-own@example.test');
          const wishlistId = yield* insertWishlist(ownerId, 'private');
          const itemId = yield* insertItem(wishlistId);

          const item = yield* repository.update(
            ownerId,
            wishlistId,
            itemId,
            changes,
          );

          expect(Option.getOrThrow(item)).toMatchObject({
            id: itemId,
            wishlistId,
            title: 'Desk lamp',
            sourceUrl: 'https://shop.example/desk-lamp',
            price: { amount: '5.00', currency: 'USD' },
            priority: 'low',
            comment: 'Warm light',
          });
        }).pipe(Effect.scoped),
      );

      it.effect('moves updatedAt of the Item and keeps createdAt', () =>
        Effect.gen(function* () {
          const repository = yield* WishlistItemRepository;
          const ownerId = yield* acquireUser('update-time@example.test');
          const wishlistId = yield* insertWishlist(ownerId, 'private');
          const itemId = yield* insertItem(wishlistId);

          const item = Option.getOrThrow(
            yield* repository.update(ownerId, wishlistId, itemId, changes),
          );

          expect(item.createdAt).toStrictEqual(past);
          expect(item.updatedAt.getTime()).toBeGreaterThan(past.getTime());
        }).pipe(Effect.scoped),
      );

      it.effect('keeps updatedAt of the parent Wishlist', () =>
        Effect.gen(function* () {
          const repository = yield* WishlistItemRepository;
          const ownerId = yield* acquireUser('update-parent@example.test');
          const wishlistId = yield* insertWishlist(ownerId, 'private');
          const itemId = yield* insertItem(wishlistId);

          yield* repository.update(ownerId, wishlistId, itemId, changes);

          expect(yield* readWishlistUpdatedAt(wishlistId)).toStrictEqual(past);
        }).pipe(Effect.scoped),
      );

      it.effect(
        'returns None and changes nothing for a foreign Public Wishlist',
        () =>
          Effect.gen(function* () {
            const repository = yield* WishlistItemRepository;
            const ownerId = yield* acquireUser('update-owner@example.test');
            const strangerId = yield* acquireUser(
              'update-stranger@example.test',
            );
            // У B есть свой Wishlist: EXISTS обязан проверять именно W.
            yield* insertWishlist(strangerId, 'private');
            const wishlistId = yield* insertWishlist(ownerId, 'public');
            const itemId = yield* insertItem(wishlistId);

            const item = yield* repository.update(
              strangerId,
              wishlistId,
              itemId,
              changes,
            );

            expect(item).toStrictEqual(Option.none());
            expect(Option.getOrThrow(yield* readItem(itemId)).title).toBe(
              'Lamp',
            );
          }).pipe(Effect.scoped),
      );

      it.effect(
        'returns None and changes nothing for an Item of another Wishlist',
        () =>
          Effect.gen(function* () {
            const repository = yield* WishlistItemRepository;
            const ownerId = yield* acquireUser('update-other@example.test');
            const wishlistW = yield* insertWishlist(ownerId, 'private');
            const wishlistV = yield* insertWishlist(ownerId, 'private');
            const itemOfV = yield* insertItem(wishlistV);

            const item = yield* repository.update(
              ownerId,
              wishlistW,
              itemOfV,
              changes,
            );

            expect(item).toStrictEqual(Option.none());
            expect(Option.getOrThrow(yield* readItem(itemOfV))).toMatchObject({
              wishlistId: wishlistV,
              title: 'Lamp',
            });
          }).pipe(Effect.scoped),
      );
    });

    describe('deleteOwn', () => {
      it.effect('deletes the Item and returns true, then false on repeat', () =>
        Effect.gen(function* () {
          const repository = yield* WishlistItemRepository;
          const ownerId = yield* acquireUser('delete-own@example.test');
          const wishlistId = yield* insertWishlist(ownerId, 'private');
          const itemId = yield* insertItem(wishlistId);

          const first = yield* repository.deleteOwn(
            ownerId,
            wishlistId,
            itemId,
          );
          const second = yield* repository.deleteOwn(
            ownerId,
            wishlistId,
            itemId,
          );

          expect(first).toBe(true);
          expect(second).toBe(false);
          expect(yield* readItem(itemId)).toStrictEqual(Option.none());
        }).pipe(Effect.scoped),
      );

      it.effect(
        'returns false and keeps the Item of a foreign Public Wishlist',
        () =>
          Effect.gen(function* () {
            const repository = yield* WishlistItemRepository;
            const ownerId = yield* acquireUser('delete-owner@example.test');
            const strangerId = yield* acquireUser(
              'delete-stranger@example.test',
            );
            // У B есть свой Wishlist: EXISTS обязан проверять именно W.
            yield* insertWishlist(strangerId, 'private');
            const wishlistId = yield* insertWishlist(ownerId, 'public');
            const itemId = yield* insertItem(wishlistId);

            const deleted = yield* repository.deleteOwn(
              strangerId,
              wishlistId,
              itemId,
            );

            expect(deleted).toBe(false);
            expect(Option.isSome(yield* readItem(itemId))).toBe(true);
          }).pipe(Effect.scoped),
      );

      it.effect('returns false and keeps an Item of another Wishlist', () =>
        Effect.gen(function* () {
          const repository = yield* WishlistItemRepository;
          const ownerId = yield* acquireUser('delete-other@example.test');
          const wishlistW = yield* insertWishlist(ownerId, 'private');
          const wishlistV = yield* insertWishlist(ownerId, 'private');
          const itemOfV = yield* insertItem(wishlistV);

          const deleted = yield* repository.deleteOwn(
            ownerId,
            wishlistW,
            itemOfV,
          );

          expect(deleted).toBe(false);
          expect(Option.isSome(yield* readItem(itemOfV))).toBe(true);
        }).pipe(Effect.scoped),
      );
    });
  },
);
