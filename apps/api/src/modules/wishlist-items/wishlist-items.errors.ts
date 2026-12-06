import { Data } from 'effect';

import type { WishlistItemId } from '#modules/wishlist-items/schemas/wishlist-item.schema.js';

// Wishlist доступен, но Item с этим id в нём нет.
export class WishlistItemNotFoundError extends Data.TaggedError(
  'WishlistItemNotFoundError',
)<{ readonly id: WishlistItemId }> {}
