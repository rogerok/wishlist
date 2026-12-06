import { Layer } from 'effect';

import { PgClientLive } from '#infra/db/config.js';
import { DBLive } from '#infra/db/db.service.js';
import { AuthModuleLive } from '#modules/auth/auth.module.js';
import { HealthModuleLive } from '#modules/health/health.module.js';
import { UsersModuleLive } from '#modules/users/users.module.js';
import { WishlistItemsModuleLive } from '#modules/wishlist-items/wishlist-items.module.js';
import { WishlistsModuleLive } from '#modules/wishlists/wishlists.module.js';

const ModulesLive = Layer.mergeAll(
  HealthModuleLive,
  UsersModuleLive,
  AuthModuleLive,
  WishlistsModuleLive,
  WishlistItemsModuleLive,
);

export const AppServicesLive = ModulesLive.pipe(
  Layer.provide(DBLive),
  Layer.provide(PgClientLive),
);
