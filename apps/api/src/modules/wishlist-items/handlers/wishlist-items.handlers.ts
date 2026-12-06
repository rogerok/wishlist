import { Effect } from 'effect';
import { HttpApiBuilder } from 'effect/http-api';

import { AppApi } from '#infra/api/api.js';
import { makeTechnicalFailureHandler } from '#infra/errors/technical-failure.js';
import { CurrentSession } from '#modules/auth/api/session-authentication.js';
import { wishlistItemsGroupIdentifier } from '#modules/wishlist-items/api/wishlist-items.api.constants.js';
import { itemMissToHttp } from '#modules/wishlist-items/handlers/wishlist-items.http-errors.js';
import { WishlistItemsOperations } from '#modules/wishlist-items/schemas/wishlist-item-operations.schema.js';
import { WishlistItemsService } from '#modules/wishlist-items/service/wishlist-items.service.js';

const makeTechnicalErrorHandler = makeTechnicalFailureHandler({
  module: wishlistItemsGroupIdentifier,
  operations: WishlistItemsOperations,
});

export const WishlistItemsHandlersLive = HttpApiBuilder.group(
  AppApi,
  wishlistItemsGroupIdentifier,
  (handlers) =>
    Effect.gen(function* () {
      const service = yield* WishlistItemsService;

      return handlers
        .handle(WishlistItemsOperations.create, ({ params, payload }) =>
          Effect.gen(function* () {
            const { user } = yield* CurrentSession;

            return yield* service
              .create(user.id, params.wishlistId, payload)
              .pipe(
                Effect.catchTags({
                  WishlistNotFoundError: itemMissToHttp.WishlistNotFoundError,
                  WishlistForbiddenError: itemMissToHttp.WishlistForbiddenError,
                  OperationFailed: makeTechnicalErrorHandler({
                    operation: WishlistItemsOperations.create,
                    meta: { targetWishlistId: params.wishlistId },
                  }),
                }),
              );
          }),
        )
        .handle(WishlistItemsOperations.getReadable, ({ params }) =>
          Effect.gen(function* () {
            const { user } = yield* CurrentSession;

            return yield* service
              .getReadable(user.id, params.wishlistId, params.itemId)
              .pipe(
                Effect.catchTags({
                  WishlistNotFoundError: itemMissToHttp.WishlistNotFoundError,
                  WishlistItemNotFoundError:
                    itemMissToHttp.WishlistItemNotFoundError,
                  OperationFailed: makeTechnicalErrorHandler({
                    operation: WishlistItemsOperations.getReadable,
                    meta: {
                      targetWishlistId: params.wishlistId,
                      targetItemId: params.itemId,
                    },
                  }),
                }),
              );
          }),
        )
        .handle(WishlistItemsOperations.listReadable, ({ params, query }) =>
          Effect.gen(function* () {
            const { user } = yield* CurrentSession;

            return yield* service
              .listReadable(user.id, params.wishlistId, query)
              .pipe(
                Effect.catchTags({
                  WishlistNotFoundError: itemMissToHttp.WishlistNotFoundError,
                  OperationFailed: makeTechnicalErrorHandler({
                    operation: WishlistItemsOperations.listReadable,
                    meta: { targetWishlistId: params.wishlistId },
                  }),
                }),
              );
          }),
        )
        .handle(WishlistItemsOperations.update, ({ params, payload }) =>
          Effect.gen(function* () {
            const { user } = yield* CurrentSession;

            return yield* service
              .update(user.id, params.wishlistId, params.itemId, payload)
              .pipe(
                Effect.catchTags({
                  ...itemMissToHttp,
                  OperationFailed: makeTechnicalErrorHandler({
                    operation: WishlistItemsOperations.update,
                    meta: {
                      targetWishlistId: params.wishlistId,
                      targetItemId: params.itemId,
                    },
                  }),
                }),
              );
          }),
        )
        .handle(WishlistItemsOperations.delete, ({ params }) =>
          Effect.gen(function* () {
            const { user } = yield* CurrentSession;

            return yield* service
              .delete(user.id, params.wishlistId, params.itemId)
              .pipe(
                Effect.catchTags({
                  ...itemMissToHttp,
                  OperationFailed: makeTechnicalErrorHandler({
                    operation: WishlistItemsOperations.delete,
                    meta: {
                      targetWishlistId: params.wishlistId,
                      targetItemId: params.itemId,
                    },
                  }),
                }),
              );
          }),
        );
    }),
);
