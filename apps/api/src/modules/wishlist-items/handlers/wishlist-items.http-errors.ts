import { Effect } from 'effect';
import { HttpServerRequest } from 'effect/http';

import type { WishlistItemNotFoundError } from '#modules/wishlist-items/wishlist-items.errors.js';
import type {
  WishlistForbiddenError,
  WishlistNotFoundError,
} from '#modules/wishlists/wishlists.errors.js';

import { getRequestPathname } from '#infra/errors/http-problem.js';
import {
  WishlistForbiddenHttpError,
  WishlistItemNotFoundHttpError,
  WishlistNotFoundHttpError,
} from '#modules/wishlist-items/api/wishlist-items.api.errors.js';

type FailWithRequest<E> = Effect.Effect<
  never,
  E,
  HttpServerRequest.HttpServerRequest
>;

// Перевод доменной ошибки в HTTP-ошибку маршрута Items: те же поля и `instance`, путь запроса без query. Ключ равен
// `_tag` доменной ошибки. Handler передаёт в `Effect.catchTags` только ключи из канала ошибок своего метода service:
// у `getReadable` нет 403, и лишний ключ `catchTags` отвергнет на `check-types`.
export const itemMissToHttp = {
  WishlistNotFoundError: (
    error: WishlistNotFoundError,
  ): FailWithRequest<WishlistNotFoundHttpError> =>
    Effect.gen(function* () {
      const request = yield* HttpServerRequest.HttpServerRequest;
      return yield* new WishlistNotFoundHttpError({
        id: error.id,
        instance: getRequestPathname(request),
      });
    }),
  WishlistForbiddenError: (
    error: WishlistForbiddenError,
  ): FailWithRequest<WishlistForbiddenHttpError> =>
    Effect.gen(function* () {
      const request = yield* HttpServerRequest.HttpServerRequest;
      return yield* new WishlistForbiddenHttpError({
        id: error.id,
        instance: getRequestPathname(request),
      });
    }),
  WishlistItemNotFoundError: (
    error: WishlistItemNotFoundError,
  ): FailWithRequest<WishlistItemNotFoundHttpError> =>
    Effect.gen(function* () {
      const request = yield* HttpServerRequest.HttpServerRequest;
      return yield* new WishlistItemNotFoundHttpError({
        id: error.id,
        instance: getRequestPathname(request),
      });
    }),
};
