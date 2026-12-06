import { Effect, Schema } from 'effect';

import { makeCursorCodec } from '#infra/pagination/cursor.js';
import {
  LimitQueryParam,
  withCursorMatchingSort,
} from '#infra/pagination/query.js';
import { PgInstantFromString } from '#infra/schemas/dates.schema.js';
import { Uuid4Schema } from '#infra/schemas/uuid4.schema.js';
import { WishlistItemPrioritySmallintSchema } from '#modules/wishlist-items/schemas/wishlist-item.schema.js';

const PrioritySortSchema = Schema.Literal('priority');

const WishlistItemCursorSchema = Schema.Struct({
  sort: PrioritySortSchema,
  priority: WishlistItemPrioritySmallintSchema,
  createdAt: PgInstantFromString,
  id: Uuid4Schema,
});

export const WishlistItemCursorCodec = makeCursorCodec(
  WishlistItemCursorSchema,
);

// Пресет один, но `sort` остаётся в query: `sort=priceAsc` получает 400 по `api-pagination`.
const WishlistItemQueryFieldsSchema = Schema.Struct({
  sort: PrioritySortSchema.pipe(
    Schema.withDecodingDefaultKey(Effect.succeed('priority')),
  ),
  limit: LimitQueryParam,
  cursor: Schema.optionalKey(WishlistItemCursorCodec),
});

export const WishlistItemQuerySchema = withCursorMatchingSort(
  WishlistItemQueryFieldsSchema,
);
