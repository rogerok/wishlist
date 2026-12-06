import { describe, expect, layer } from '@effect/vitest';
import { Effect, Layer } from 'effect';
import { SqlClient } from 'effect/sql/SqlClient';

import type { WishlistItemBody } from '#modules/wishlist-items/schemas/wishlist-item-body.schema.js';
import type { WishlistId } from '#modules/wishlists/schemas/wishlist.schema.js';

import { DBLive } from '#infra/db/db.service.js';
import { TestDatabaseLive } from '#infra/db/test-database.layer.js';
import { UserIdSchema } from '#modules/users/schemas/user.schema.js';
import { WishlistItemRepositoryLive } from '#modules/wishlist-items/repository/wishlist-items.repository.js';
import { WishlistItemIdSchema } from '#modules/wishlist-items/schemas/wishlist-item.schema.js';
import {
  WishlistItemsService,
  WishlistItemsServiceLive,
} from '#modules/wishlist-items/service/wishlist-items.service.js';
import { WishlistItemNotFoundError } from '#modules/wishlist-items/wishlist-items.errors.js';
import { WishlistRepositoryLive } from '#modules/wishlists/repository/wishlists.repository.js';
import { WishlistIdSchema } from '#modules/wishlists/schemas/wishlist.schema.js';
import {
  WishlistForbiddenError,
  WishlistNotFoundError,
} from '#modules/wishlists/wishlists.errors.js';

// Service берёт два repository: Items для записи и чтения, Wishlist для разбора промаха.
const serviceLayer = WishlistItemsServiceLive.pipe(
  Layer.provide(
    Layer.mergeAll(WishlistItemRepositoryLive, WishlistRepositoryLive),
  ),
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

// Wishlist и Item создаются прямым SQL: тест метода service не зависит от другого метода.
const insertWishlist = (ownerId: string, visibility: 'private' | 'public') =>
  Effect.gen(function* () {
    const sql = yield* SqlClient;
    const [row] = yield* sql<{ id: string }>`
      INSERT INTO "public"."wishlists" ("owner_id", "title", "visibility")
      VALUES (${ownerId}, 'Gifts', ${visibility})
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
      INSERT INTO "public"."wishlist_items" ("wishlist_id", "title", "priority")
      VALUES (${wishlistId}, 'Lamp', 2)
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

const missingItemId = WishlistItemIdSchema.make(
  '00000000-0000-4000-8000-000000000abc',
);
const missingWishlistId = WishlistIdSchema.make(
  '00000000-0000-4000-8000-000000000def',
);

layer(serviceLayer, { timeout: '60 seconds' })('WishlistItemsService', (it) => {
  describe('create', () => {
    it.effect('Item в своём Wishlist', () =>
      Effect.gen(function* () {
        const service = yield* WishlistItemsService;
        const ownerId = yield* acquireUser('create-own@example.test');
        const wishlistId = yield* insertWishlist(ownerId, 'private');

        const item = yield* service.create(ownerId, wishlistId, body());

        expect(item).toMatchObject({ wishlistId, title: 'Lamp' });
      }).pipe(Effect.scoped),
    );

    it.effect('POST в чужой Public Wishlist', () =>
      Effect.gen(function* () {
        const service = yield* WishlistItemsService;
        const ownerId = yield* acquireUser('create-owner@example.test');
        const strangerId = yield* acquireUser('create-b@example.test');
        const wishlistId = yield* insertWishlist(ownerId, 'public');

        const error = yield* Effect.flip(
          service.create(strangerId, wishlistId, body()),
        );

        expect(error).toEqual(new WishlistForbiddenError({ id: wishlistId }));
        expect(yield* countItems(wishlistId)).toBe(0);
      }).pipe(Effect.scoped),
    );

    it.effect('POST в чужой Private Wishlist', () =>
      Effect.gen(function* () {
        const service = yield* WishlistItemsService;
        const ownerId = yield* acquireUser('create-owner@example.test');
        const strangerId = yield* acquireUser('create-b@example.test');
        const wishlistId = yield* insertWishlist(ownerId, 'private');

        const error = yield* Effect.flip(
          service.create(strangerId, wishlistId, body()),
        );

        expect(error).toEqual(new WishlistNotFoundError({ id: wishlistId }));
      }).pipe(Effect.scoped),
    );
  });

  describe('getReadable', () => {
    it.effect('Посетитель читает Item чужого Public Wishlist', () =>
      Effect.gen(function* () {
        const service = yield* WishlistItemsService;
        const ownerId = yield* acquireUser('read-owner@example.test');
        const strangerId = yield* acquireUser('read-b@example.test');
        const wishlistId = yield* insertWishlist(ownerId, 'public');
        const itemId = yield* insertItem(wishlistId);

        const item = yield* service.getReadable(strangerId, wishlistId, itemId);

        expect(item.id).toBe(itemId);
      }).pipe(Effect.scoped),
    );

    // Чужой Public Wishlist виден, поэтому посетитель получает 404 Item, а не 403.
    it.effect('Посетитель читает отсутствующий Item', () =>
      Effect.gen(function* () {
        const service = yield* WishlistItemsService;
        const ownerId = yield* acquireUser('read-owner@example.test');
        const strangerId = yield* acquireUser('read-b@example.test');
        const wishlistId = yield* insertWishlist(ownerId, 'public');

        const error = yield* Effect.flip(
          service.getReadable(strangerId, wishlistId, missingItemId),
        );

        expect(error).toEqual(
          new WishlistItemNotFoundError({ id: missingItemId }),
        );
      }).pipe(Effect.scoped),
    );

    it.effect('Item чужого Private Wishlist', () =>
      Effect.gen(function* () {
        const service = yield* WishlistItemsService;
        const ownerId = yield* acquireUser('read-owner@example.test');
        const strangerId = yield* acquireUser('read-b@example.test');
        const wishlistId = yield* insertWishlist(ownerId, 'private');
        const itemId = yield* insertItem(wishlistId);

        const error = yield* Effect.flip(
          service.getReadable(strangerId, wishlistId, itemId),
        );

        expect(error).toEqual(new WishlistNotFoundError({ id: wishlistId }));
      }).pipe(Effect.scoped),
    );
  });

  describe('listReadable', () => {
    it.effect('Владелец читает Items своего Private Wishlist', () =>
      Effect.gen(function* () {
        const service = yield* WishlistItemsService;
        const ownerId = yield* acquireUser('list-owner@example.test');
        const wishlistId = yield* insertWishlist(ownerId, 'private');
        const itemId = yield* insertItem(wishlistId);

        const page = yield* service.listReadable(ownerId, wishlistId, {
          sort: 'priority',
          limit: 20,
        });

        expect(page.items.map(({ id }) => id)).toEqual([itemId]);
        expect(page.nextCursor).toBeNull();
      }).pipe(Effect.scoped),
    );

    it.effect('Посетитель читает Items чужого Public Wishlist', () =>
      Effect.gen(function* () {
        const service = yield* WishlistItemsService;
        const ownerId = yield* acquireUser('list-owner@example.test');
        const strangerId = yield* acquireUser('list-b@example.test');
        const wishlistId = yield* insertWishlist(ownerId, 'public');
        const itemId = yield* insertItem(wishlistId);

        const page = yield* service.listReadable(strangerId, wishlistId, {
          sort: 'priority',
          limit: 20,
        });

        expect(page.items.map(({ id }) => id)).toEqual([itemId]);
      }).pipe(Effect.scoped),
    );

    // Пустая страница здесь значит «Items нет», а не «Wishlist скрыт».
    it.effect('Свой Wishlist без Items', () =>
      Effect.gen(function* () {
        const service = yield* WishlistItemsService;
        const ownerId = yield* acquireUser('list-owner@example.test');
        const wishlistId = yield* insertWishlist(ownerId, 'private');

        const page = yield* service.listReadable(ownerId, wishlistId, {
          sort: 'priority',
          limit: 20,
        });

        expect(page).toStrictEqual({ items: [], nextCursor: null });
      }).pipe(Effect.scoped),
    );

    it.effect('Список скрытого Wishlist', () =>
      Effect.gen(function* () {
        const service = yield* WishlistItemsService;
        const ownerId = yield* acquireUser('list-owner@example.test');
        const strangerId = yield* acquireUser('list-b@example.test');
        const wishlistId = yield* insertWishlist(ownerId, 'private');
        yield* insertItem(wishlistId);

        const error = yield* Effect.flip(
          service.listReadable(strangerId, wishlistId, {
            sort: 'priority',
            limit: 20,
          }),
        );

        expect(error).toEqual(new WishlistNotFoundError({ id: wishlistId }));
      }).pipe(Effect.scoped),
    );
  });

  describe('update', () => {
    it.effect('Владелец меняет Item', () =>
      Effect.gen(function* () {
        const service = yield* WishlistItemsService;
        const ownerId = yield* acquireUser('update-owner@example.test');
        const wishlistId = yield* insertWishlist(ownerId, 'private');
        const itemId = yield* insertItem(wishlistId);

        const item = yield* service.update(
          ownerId,
          wishlistId,
          itemId,
          body({ title: 'Book', priority: 'high' }),
        );

        expect(item).toMatchObject({
          id: itemId,
          title: 'Book',
          priority: 'high',
        });
      }).pipe(Effect.scoped),
    );

    // Три исхода `resolveItemMiss` в порядке design, решение 2.
    it.effect('PUT Item чужого Private Wishlist', () =>
      Effect.gen(function* () {
        const service = yield* WishlistItemsService;
        const ownerId = yield* acquireUser('update-owner@example.test');
        const strangerId = yield* acquireUser('update-b@example.test');
        const wishlistId = yield* insertWishlist(ownerId, 'private');
        const itemId = yield* insertItem(wishlistId);

        const error = yield* Effect.flip(
          service.update(strangerId, wishlistId, itemId, body()),
        );

        expect(error).toEqual(new WishlistNotFoundError({ id: wishlistId }));
      }).pipe(Effect.scoped),
    );

    it.effect('PUT Item чужого Public Wishlist', () =>
      Effect.gen(function* () {
        const service = yield* WishlistItemsService;
        const ownerId = yield* acquireUser('update-owner@example.test');
        const strangerId = yield* acquireUser('update-b@example.test');
        const wishlistId = yield* insertWishlist(ownerId, 'public');
        const itemId = yield* insertItem(wishlistId);

        const error = yield* Effect.flip(
          service.update(strangerId, wishlistId, itemId, body()),
        );

        expect(error).toEqual(new WishlistForbiddenError({ id: wishlistId }));
      }).pipe(Effect.scoped),
    );

    it.effect('PUT отсутствующего Item своего Wishlist', () =>
      Effect.gen(function* () {
        const service = yield* WishlistItemsService;
        const ownerId = yield* acquireUser('update-owner@example.test');
        const wishlistId = yield* insertWishlist(ownerId, 'private');

        const error = yield* Effect.flip(
          service.update(ownerId, wishlistId, missingItemId, body()),
        );

        expect(error).toEqual(
          new WishlistItemNotFoundError({ id: missingItemId }),
        );
      }).pipe(Effect.scoped),
    );

    it.effect('PUT в отсутствующий Wishlist', () =>
      Effect.gen(function* () {
        const service = yield* WishlistItemsService;
        const ownerId = yield* acquireUser('update-owner@example.test');

        const error = yield* Effect.flip(
          service.update(ownerId, missingWishlistId, missingItemId, body()),
        );

        expect(error).toEqual(
          new WishlistNotFoundError({ id: missingWishlistId }),
        );
      }).pipe(Effect.scoped),
    );
  });

  describe('delete', () => {
    it.effect('Владелец удаляет Item', () =>
      Effect.gen(function* () {
        const service = yield* WishlistItemsService;
        const ownerId = yield* acquireUser('delete-owner@example.test');
        const wishlistId = yield* insertWishlist(ownerId, 'private');
        const itemId = yield* insertItem(wishlistId);

        yield* service.delete(ownerId, wishlistId, itemId);

        expect(yield* countItems(wishlistId)).toBe(0);
      }).pipe(Effect.scoped),
    );

    // Владение проверяется раньше существования Item: B получает 403, а не 404 Item.
    it.effect('Запись в чужой Public Wishlist с отсутствующим Item', () =>
      Effect.gen(function* () {
        const service = yield* WishlistItemsService;
        const ownerId = yield* acquireUser('delete-owner@example.test');
        const strangerId = yield* acquireUser('delete-b@example.test');
        const wishlistId = yield* insertWishlist(ownerId, 'public');

        const error = yield* Effect.flip(
          service.delete(strangerId, wishlistId, missingItemId),
        );

        expect(error).toEqual(new WishlistForbiddenError({ id: wishlistId }));
      }).pipe(Effect.scoped),
    );

    it.effect('Повторный DELETE Item владельца', () =>
      Effect.gen(function* () {
        const service = yield* WishlistItemsService;
        const ownerId = yield* acquireUser('delete-owner@example.test');
        const wishlistId = yield* insertWishlist(ownerId, 'private');
        const itemId = yield* insertItem(wishlistId);
        yield* service.delete(ownerId, wishlistId, itemId);

        const error = yield* Effect.flip(
          service.delete(ownerId, wishlistId, itemId),
        );

        expect(error).toEqual(new WishlistItemNotFoundError({ id: itemId }));
      }).pipe(Effect.scoped),
    );

    it.effect('Item другого Wishlist', () =>
      Effect.gen(function* () {
        const service = yield* WishlistItemsService;
        const ownerId = yield* acquireUser('delete-owner@example.test');
        const wishlistW = yield* insertWishlist(ownerId, 'private');
        const wishlistV = yield* insertWishlist(ownerId, 'private');
        const itemOfV = yield* insertItem(wishlistV);

        const error = yield* Effect.flip(
          service.delete(ownerId, wishlistW, itemOfV),
        );

        expect(error).toEqual(new WishlistItemNotFoundError({ id: itemOfV }));
        expect(yield* countItems(wishlistV)).toBe(1);
      }).pipe(Effect.scoped),
    );
  });
});
