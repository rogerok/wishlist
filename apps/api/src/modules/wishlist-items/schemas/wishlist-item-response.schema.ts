import { Schema } from 'effect';

import { wishlistItemFields } from '#modules/wishlist-items/schemas/wishlist-item.schema.js';

export const WishlistItemResponseSchema = Schema.Struct({
  ...wishlistItemFields,
  createdAt: Schema.DateFromString,
  updatedAt: Schema.DateFromString,
});
