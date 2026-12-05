import { Context, Effect, Layer, Option } from 'effect';

import type { OperationFailed } from '#infra/errors/operation-failed.js';
import type { PageCursor } from '#infra/pagination/keyset.js';
import type { UserId } from '#modules/users/schemas/user.schema.js';
import type { WishlistItemBody } from '#modules/wishlist-items/schemas/wishlist-item-body.schema.js';
import type {
  WishlistItem,
  WishlistItemId,
} from '#modules/wishlist-items/schemas/wishlist-item.schema.js';
import type { PriorityCursor } from '#modules/wishlist-items/wishlist-items.sorts.js';
import type { WishlistId } from '#modules/wishlists/schemas/wishlist.schema.js';
import type { WithCursor } from '#modules/wishlists/wishlists.sorts.js';

import { WishlistItemRepository } from '#modules/wishlist-items/repository/wishlist-items.repository.js';
import { WishlistItemNotFoundError } from '#modules/wishlist-items/wishlist-items.errors.js';
import { WishlistRepository } from '#modules/wishlists/repository/wishlists.repository.js';
import {
  WishlistForbiddenError,
  WishlistNotFoundError,
} from '#modules/wishlists/wishlists.errors.js';

// Промах записи по Item: какой из трёх отказов получит клиент (design, решение 2).
type ItemWriteMiss =
  WishlistForbiddenError | WishlistItemNotFoundError | WishlistNotFoundError;

export interface WishlistItemsServiceShape {
  readonly create: (
    viewerId: UserId,
    wishlistId: WishlistId,
    input: WishlistItemBody,
  ) => Effect.Effect<
    WishlistItem,
    OperationFailed | WishlistForbiddenError | WishlistNotFoundError
  >;
  readonly update: (
    viewerId: UserId,
    wishlistId: WishlistId,
    itemId: WishlistItemId,
    input: WishlistItemBody,
  ) => Effect.Effect<WishlistItem, ItemWriteMiss | OperationFailed>;
  readonly delete: (
    viewerId: UserId,
    wishlistId: WishlistId,
    itemId: WishlistItemId,
  ) => Effect.Effect<void, ItemWriteMiss | OperationFailed>;
  readonly getReadable: (
    viewerId: UserId,
    wishlistId: WishlistId,
    itemId: WishlistItemId,
  ) => Effect.Effect<
    WishlistItem,
    | OperationFailed
    | WishlistForbiddenError
    | WishlistItemNotFoundError
    | WishlistNotFoundError
  >;
  readonly listReadable: (
    viewerId: UserId,
    wishlistId: WishlistId,
    page: PageCursor<PriorityCursor>,
  ) => Effect.Effect<
    WithCursor<WishlistItem, PriorityCursor | null>,
    OperationFailed | WishlistNotFoundError
  >;
}

export class WishlistItemsService extends Context.Service<
  WishlistItemsService,
  WishlistItemsServiceShape
>()('app/WishlistItemsService') {}

export const WishlistItemsServiceLive = Layer.effect(
  WishlistItemsService,
  Effect.gen(function* () {
    const items = yield* WishlistItemRepository;
    const wishlists = yield* WishlistRepository;

    const resolveItemMiss = (
      viewerId: UserId,
      wishlistId: WishlistId,
      itemId: WishlistItemId,
    ): Effect.Effect<never, ItemWriteMiss | OperationFailed> =>
      Effect.gen(function* () {
        const readable = yield* wishlists.getReadableById(viewerId, wishlistId);

        if (Option.isNone(readable)) {
          return yield* new WishlistNotFoundError({ id: wishlistId });
        }

        if (readable.value.ownerId === viewerId) {
          return yield* new WishlistItemNotFoundError({ id: itemId });
        }

        return yield* new WishlistForbiddenError({ id: wishlistId });
      });

    const create: WishlistItemsServiceShape['create'] = (
      viewerId,
      wishlistId,
      input,
    ) =>
      Effect.gen(function* () {
        const created = yield* items.create(viewerId, wishlistId, input);
        if (Option.isSome(created)) {
          return created.value;
        }

        const readable = yield* wishlists.getReadableById(viewerId, wishlistId);

        return yield* Option.isSome(readable)
          ? Effect.fail(new WishlistForbiddenError({ id: wishlistId }))
          : Effect.fail(new WishlistNotFoundError({ id: wishlistId }));
      });

    const getReadable: WishlistItemsServiceShape['getReadable'] = (
      viewerId,
      wishlistId,
      itemId,
    ) =>
      Effect.gen(function* () {
        const item = yield* items.getReadable(viewerId, wishlistId, itemId);
        if (Option.isSome(item)) {
          return item.value;
        }

        // Чтение не различает владельца: виден Wishlist, значит нет Item (design, решение 3).
        const readable = yield* wishlists.getReadableById(viewerId, wishlistId);

        return yield* Option.isSome(readable)
          ? Effect.fail(new WishlistItemNotFoundError({ id: itemId }))
          : Effect.fail(new WishlistNotFoundError({ id: wishlistId }));
      });

    // Пустая страница не отличает «Wishlist скрыт» от «Items нет», поэтому видимость проверяет первый запрос
    // (design, решение 3).
    const listReadable: WishlistItemsServiceShape['listReadable'] = (
      viewerId,
      wishlistId,
      page,
    ) =>
      Effect.gen(function* () {
        const readable = yield* wishlists.getReadableById(viewerId, wishlistId);
        if (Option.isNone(readable)) {
          return yield* new WishlistNotFoundError({ id: wishlistId });
        }

        return yield* items.listReadable(viewerId, wishlistId, page);
      });

    const update: WishlistItemsServiceShape['update'] = (
      viewerId,
      wishlistId,
      itemId,
      input,
    ) =>
      Effect.gen(function* () {
        const updated = yield* items.update(
          viewerId,
          wishlistId,
          itemId,
          input,
        );
        if (Option.isSome(updated)) {
          return updated.value;
        }

        return yield* resolveItemMiss(viewerId, wishlistId, itemId);
      });

    const deleteItem: WishlistItemsServiceShape['delete'] = (
      viewerId,
      wishlistId,
      itemId,
    ) =>
      Effect.gen(function* () {
        const deleted = yield* items.deleteOwn(viewerId, wishlistId, itemId);
        if (!deleted) {
          return yield* resolveItemMiss(viewerId, wishlistId, itemId);
        }
      });

    return {
      create,
      getReadable,
      listReadable,
      update,
      delete: deleteItem,
    };
  }),
);
