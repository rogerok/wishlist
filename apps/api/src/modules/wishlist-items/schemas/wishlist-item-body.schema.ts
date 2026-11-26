import { Schema } from 'effect';
import { HttpApiSchema } from 'effect/http-api';

import { WishlistItemResponseSchema } from '#modules/wishlist-items/schemas/wishlist-item-response.schema.js';
import {
  WishlistItemCommentInputSchema,
  WishlistItemPriceSchema,
  WishlistItemPrioritySchema,
  WishlistItemSourceUrlInputSchema,
  WishlistItemTitleInputSchema,
} from '#modules/wishlist-items/schemas/wishlist-item.schema.js';

// Одно тело для POST и PUT: ADR-0007, каждое поле присылается всегда.
export const WishlistItemBodySchema = Schema.Struct({
  title: WishlistItemTitleInputSchema,
  sourceUrl: WishlistItemSourceUrlInputSchema,
  price: WishlistItemPriceSchema,
  priority: WishlistItemPrioritySchema,
  comment: WishlistItemCommentInputSchema,
});

export type WishlistItemBody = Schema.Schema.Type<
  typeof WishlistItemBodySchema
>;

export const CreateWishlistItemResponseSchema = WishlistItemResponseSchema.pipe(
  HttpApiSchema.status(201),
);

export const UpdateWishlistItemResponseSchema = WishlistItemResponseSchema;
