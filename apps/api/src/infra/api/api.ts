import { HttpApi } from 'effect/http-api';

import { requestParseOptions } from '#infra/api/request-parse-options.js';
import { DefectBoundaryMiddleware } from '#infra/errors/defect-boundary.js';
import { RequestValidationMiddleware } from '#infra/errors/request-validation.js';
import { authGroup } from '#modules/auth/api/auth.api.js';
import { healthGroup } from '#modules/health/api/health.api.js';
import { usersGroup } from '#modules/users/api/users.api.js';
import { wishlistItemsGroup } from '#modules/wishlist-items/api/wishlist-items.api.js';
import { wishlistsGroup } from '#modules/wishlists/api/wishlists.api.js';

export const AppApi = HttpApi.make('app')
  .annotate(HttpApi.PayloadParseOptions, requestParseOptions)
  .annotate(HttpApi.QueryParseOptions, requestParseOptions)
  .add(healthGroup)
  .add(usersGroup)
  .add(authGroup)
  .add(wishlistsGroup)
  .add(wishlistItemsGroup)
  .middleware(RequestValidationMiddleware)
  .middleware(DefectBoundaryMiddleware);
