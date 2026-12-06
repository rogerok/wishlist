import { Effect, Schema } from 'effect';

import { makeCursorCodec } from '#infra/pagination/cursor.js';
import {
  LimitQueryParam,
  withCursorMatchingSort,
} from '#infra/pagination/query.js';
import { PgInstantFromString } from '#infra/schemas/dates.schema.js';
import { Uuid4Schema } from '#infra/schemas/uuid4.schema.js';
import {
  WishlistItemPriceSchema,
  WishlistItemPrioritySmallintSchema,
} from '#modules/wishlist-items/schemas/wishlist-item.schema.js';

const PrioritySortSchema = Schema.Literal('priority');
const PriceAscSortSchema = Schema.Literal('priceAsc');
const PriceDescSortSchema = Schema.Literal('priceDesc');

const makePriceCursorSchema = <Sort extends Schema.Top>(sort: Sort) =>
  Schema.Struct({
    sort,
    price: WishlistItemPriceSchema,
    createdAt: PgInstantFromString,
    id: Uuid4Schema,
  });

// `price` разбирает та же схема, что и тело Item: сумма "abc" из подделанного курсора получает 400 здесь, а не 500 от
// `cast($n as numeric)` (design, решение 3). У каждого варианта свой `Literal` в `sort`: по нему Union сразу выбирает
// вариант и сообщает только его ошибки. С `Literals(['priceAsc', 'priceDesc'])` вариант цены проверялся бы и для
// курсора `priority`.
const WishlistItemCursorSchema = Schema.Union([
  Schema.Struct({
    sort: PrioritySortSchema,
    priority: WishlistItemPrioritySmallintSchema,
    createdAt: PgInstantFromString,
    id: Uuid4Schema,
  }),
  makePriceCursorSchema(PriceAscSortSchema),
  makePriceCursorSchema(PriceDescSortSchema),
]);

export const WishlistItemCursorCodec = makeCursorCodec(
  WishlistItemCursorSchema,
);

const WishlistItemQueryFieldsSchema = Schema.Struct({
  sort: Schema.Union([
    PrioritySortSchema,
    PriceAscSortSchema,
    PriceDescSortSchema,
  ]).pipe(Schema.withDecodingDefaultKey(Effect.succeed('priority'))),
  limit: LimitQueryParam,
  cursor: Schema.optionalKey(WishlistItemCursorCodec),
});

export const WishlistItemQuerySchema = withCursorMatchingSort(
  WishlistItemQueryFieldsSchema,
);
