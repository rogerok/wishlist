import { Layer } from 'effect';

import { WishlistItemRepositoryLive } from '#modules/wishlist-items/repository/wishlist-items.repository.js';
import { WishlistItemsServiceLive } from '#modules/wishlist-items/service/wishlist-items.service.js';
import { WishlistRepositoryLive } from '#modules/wishlists/repository/wishlists.repository.js';

// Service берёт два repository: Items для записи и чтения, Wishlist для разбора промаха.
export const WishlistItemsModuleLive = WishlistItemsServiceLive.pipe(
  Layer.provide(
    Layer.mergeAll(WishlistItemRepositoryLive, WishlistRepositoryLive),
  ),
);
