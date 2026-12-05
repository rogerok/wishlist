import { Data, Schema } from 'effect';

import type { WishlistItemId } from '#modules/wishlist-items/schemas/wishlist-item.schema.js';
import type { WishlistId } from '#modules/wishlists/schemas/wishlist.schema.js';

import { domainProblem } from '#infra/errors/http-problem.js';
import {
  makeForbiddenBody,
  makeNotFoundBody,
} from '#infra/errors/problem-bodies.js';
import { WishlistItemIdSchema } from '#modules/wishlist-items/schemas/wishlist-item.schema.js';
import {
  wishlistForbiddenTexts,
  wishlistNotFoundTexts,
} from '#modules/wishlists/api/wishlists.api.errors.js';
import { WishlistIdSchema } from '#modules/wishlists/schemas/wishlist.schema.js';

// Ошибки маршрутов Items несут instance: путь запроса, который handler берёт из
// getRequestPathname. Доменная ошибка знает один id, а путь Item содержит два.
type WithInstance<Id> = { readonly id: Id; readonly instance: string };

export class WishlistItemNotFoundHttpError extends Data.TaggedError(
  'WishlistItemNotFoundHttpError',
)<WithInstance<WishlistItemId>> {}

export class WishlistNotFoundHttpError extends Data.TaggedError(
  'WishlistNotFoundHttpError',
)<WithInstance<WishlistId>> {}

export class WishlistForbiddenHttpError extends Data.TaggedError(
  'WishlistForbiddenHttpError',
)<WithInstance<WishlistId>> {}

export const WishlistItemNotFoundBody = makeNotFoundBody(
  {
    code: 'WISHLIST_ITEM_NOT_FOUND',
    detail: 'The requested wishlist item does not exist',
    title: 'Wishlist item not found',
    type: '/errors/wishlist-item-not-found',
  },
  { id: WishlistItemIdSchema, instance: Schema.String },
);

export const WishlistItemNotFoundProblem = domainProblem({
  body: WishlistItemNotFoundBody,
  error: WishlistItemNotFoundHttpError,
  status: 404,
  decode: ({ id, instance }) =>
    new WishlistItemNotFoundHttpError({ id, instance }),
  encode: ({ id, instance }) => WishlistItemNotFoundBody.make({ id, instance }),
});

export const WishlistNotFoundOnItemsBody = makeNotFoundBody(
  wishlistNotFoundTexts,
  { id: WishlistIdSchema, instance: Schema.String },
);

export const WishlistNotFoundOnItemsProblem = domainProblem({
  body: WishlistNotFoundOnItemsBody,
  error: WishlistNotFoundHttpError,
  status: 404,
  decode: ({ id, instance }) => new WishlistNotFoundHttpError({ id, instance }),
  encode: ({ id, instance }) =>
    WishlistNotFoundOnItemsBody.make({ id, instance }),
});

export const WishlistForbiddenOnItemsBody = makeForbiddenBody(
  wishlistForbiddenTexts,
  { id: WishlistIdSchema, instance: Schema.String },
);

export const WishlistForbiddenOnItemsProblem = domainProblem({
  body: WishlistForbiddenOnItemsBody,
  error: WishlistForbiddenHttpError,
  status: 403,
  decode: ({ id, instance }) =>
    new WishlistForbiddenHttpError({ id, instance }),
  encode: ({ id, instance }) =>
    WishlistForbiddenOnItemsBody.make({ id, instance }),
});
