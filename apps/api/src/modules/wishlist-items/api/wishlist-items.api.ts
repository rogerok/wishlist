import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from 'effect/http-api';

import { technicalHttpErrors } from '#infra/errors/technical-http-errors.js';
import { makePageSchema } from '#infra/pagination/page.js';
import { SessionAuthentication } from '#modules/auth/api/session-authentication.js';
import {
  wishlistItemsByIdPath,
  wishlistItemsCollectionPath,
  wishlistItemsGroupIdentifier,
} from '#modules/wishlist-items/api/wishlist-items.api.constants.js';
import {
  WishlistForbiddenOnItemsProblem,
  WishlistItemNotFoundProblem,
  WishlistNotFoundOnItemsProblem,
} from '#modules/wishlist-items/api/wishlist-items.api.errors.js';
import {
  CreateWishlistItemResponseSchema,
  UpdateWishlistItemResponseSchema,
  WishlistItemBodySchema,
} from '#modules/wishlist-items/schemas/wishlist-item-body.schema.js';
import { WishlistItemsOperations } from '#modules/wishlist-items/schemas/wishlist-item-operations.schema.js';
import { WishlistItemResponseSchema } from '#modules/wishlist-items/schemas/wishlist-item-response.schema.js';
import { WishlistItemIdSchema } from '#modules/wishlist-items/schemas/wishlist-item.schema.js';
import {
  WishlistItemCursorCodec,
  WishlistItemQuerySchema,
} from '#modules/wishlist-items/schemas/wishlist-items-list-query.schema.js';
import { WishlistIdSchema } from '#modules/wishlists/schemas/wishlist.schema.js';

const collectionParams = { wishlistId: WishlistIdSchema };
const byIdParams = {
  wishlistId: WishlistIdSchema,
  itemId: WishlistItemIdSchema,
};

// Эндпоинты объявляют только HTTP-ошибки Items. Доменная ошибка, которую handler не перевёл, не совпадёт ни с одной
// из них, и `check-types` упадёт (design, решение 8).
export const wishlistItemsGroup = HttpApiGroup.make(
  wishlistItemsGroupIdentifier,
)
  .add(
    HttpApiEndpoint.post(
      WishlistItemsOperations.create,
      wishlistItemsCollectionPath,
      {
        params: collectionParams,
        payload: WishlistItemBodySchema,
        success: CreateWishlistItemResponseSchema,
        error: [
          ...technicalHttpErrors,
          WishlistNotFoundOnItemsProblem,
          WishlistForbiddenOnItemsProblem,
        ],
      },
    ),
    HttpApiEndpoint.get(
      WishlistItemsOperations.getReadable,
      wishlistItemsByIdPath,
      {
        params: byIdParams,
        success: WishlistItemResponseSchema,
        error: [
          ...technicalHttpErrors,
          WishlistNotFoundOnItemsProblem,
          WishlistItemNotFoundProblem,
        ],
      },
    ),
    HttpApiEndpoint.get(
      WishlistItemsOperations.listReadable,
      wishlistItemsCollectionPath,
      {
        params: collectionParams,
        query: WishlistItemQuerySchema,
        success: makePageSchema(
          WishlistItemResponseSchema,
          WishlistItemCursorCodec,
        ),
        error: [...technicalHttpErrors, WishlistNotFoundOnItemsProblem],
      },
    ),
    HttpApiEndpoint.put(WishlistItemsOperations.update, wishlistItemsByIdPath, {
      params: byIdParams,
      payload: WishlistItemBodySchema,
      success: UpdateWishlistItemResponseSchema,
      error: [
        ...technicalHttpErrors,
        WishlistNotFoundOnItemsProblem,
        WishlistForbiddenOnItemsProblem,
        WishlistItemNotFoundProblem,
      ],
    }),
    HttpApiEndpoint.delete(
      WishlistItemsOperations.delete,
      wishlistItemsByIdPath,
      {
        params: byIdParams,
        success: HttpApiSchema.NoContent,
        error: [
          ...technicalHttpErrors,
          WishlistNotFoundOnItemsProblem,
          WishlistForbiddenOnItemsProblem,
          WishlistItemNotFoundProblem,
        ],
      },
    ),
  )
  .middleware(SessionAuthentication);
