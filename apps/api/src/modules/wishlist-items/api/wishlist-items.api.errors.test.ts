import { describe, expect, it } from '@effect/vitest';
import { Schema } from 'effect';

import {
  WishlistForbiddenHttpError,
  WishlistForbiddenOnItemsProblem,
  WishlistItemNotFoundHttpError,
  WishlistItemNotFoundProblem,
  WishlistNotFoundHttpError,
  WishlistNotFoundOnItemsProblem,
} from '#modules/wishlist-items/api/wishlist-items.api.errors.js';
import { WishlistItemIdSchema } from '#modules/wishlist-items/schemas/wishlist-item.schema.js';
import { WishlistIdSchema } from '#modules/wishlists/schemas/wishlist.schema.js';

const wishlistId = WishlistIdSchema.make(
  '00000000-0000-4000-8000-000000000001',
);
const itemId = WishlistItemIdSchema.make(
  '00000000-0000-4000-8000-000000000002',
);
// instance приходит из пути запроса: тело не собирает его из id.
const itemPath = `/api/wishlists/${wishlistId}/items/${itemId}`;
const collectionPath = `/api/wishlists/${wishlistId}/items`;

describe('WishlistItemNotFoundProblem', () => {
  it('encodes the error into the exact 404 body', () => {
    const body = Schema.encodeSync(WishlistItemNotFoundProblem)(
      new WishlistItemNotFoundHttpError({ id: itemId, instance: itemPath }),
    );

    expect(body).toStrictEqual({
      code: 'WISHLIST_ITEM_NOT_FOUND',
      detail: 'The requested wishlist item does not exist',
      status: 404,
      title: 'Wishlist item not found',
      type: '/errors/wishlist-item-not-found',
      id: itemId,
      instance: itemPath,
    });
  });

  it('decodes the body back into the same error', () => {
    const error = new WishlistItemNotFoundHttpError({
      id: itemId,
      instance: itemPath,
    });
    const codec = WishlistItemNotFoundProblem;

    expect(Schema.decodeSync(codec)(Schema.encodeSync(codec)(error))).toEqual(
      error,
    );
  });
});

describe('WishlistNotFoundOnItemsProblem', () => {
  it('encodes the error into the exact 404 body', () => {
    const body = Schema.encodeSync(WishlistNotFoundOnItemsProblem)(
      new WishlistNotFoundHttpError({
        id: wishlistId,
        instance: collectionPath,
      }),
    );

    expect(body).toStrictEqual({
      code: 'WISHLIST_NOT_FOUND',
      detail: 'The requested wishlist does not exist',
      status: 404,
      title: 'Wishlist not found',
      type: '/errors/wishlist-not-found',
      id: wishlistId,
      instance: collectionPath,
    });
  });
});

describe('WishlistForbiddenOnItemsProblem', () => {
  it('encodes the error into the exact 403 body', () => {
    const body = Schema.encodeSync(WishlistForbiddenOnItemsProblem)(
      new WishlistForbiddenHttpError({ id: wishlistId, instance: itemPath }),
    );

    expect(body).toStrictEqual({
      code: 'WISHLIST_FORBIDDEN',
      detail: 'You cannot modify this wishlist',
      status: 403,
      title: 'Wishlist forbidden',
      type: '/errors/wishlist-forbidden',
      id: wishlistId,
      instance: itemPath,
    });
  });
});
