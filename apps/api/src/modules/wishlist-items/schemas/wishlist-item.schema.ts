import { Effect, Schema, SchemaIssue, SchemaTransformation } from 'effect';
import { match } from 'ts-pattern';

import {
  makeOptionalTextSchemas,
  makeTrimmedTextSchemas,
} from '#infra/schemas/strings.schema.js';
import { makeLiteralUnionSchema } from '#infra/schemas/utils.js';
import { makeIdBrandedSchema } from '#infra/schemas/uuid4.schema.js';
import { WishlistIdSchema } from '#modules/wishlists/schemas/wishlist.schema.js';

export const WishlistItemIdSchema = makeIdBrandedSchema('WishlistItemId');
export type WishlistItemId = Schema.Schema.Type<typeof WishlistItemIdSchema>;

const title = makeTrimmedTextSchemas({ min: 1, max: 255 });
export const WishlistItemTitleSchema = title.stored;
export const WishlistItemTitleInputSchema = title.input;

const comment = makeOptionalTextSchemas({ min: 1, max: 1000 });
export const WishlistItemCommentSchema = comment.stored;
export const WishlistItemCommentInputSchema = comment.input;

export const isHttpsUrl = Schema.makeFilter<string>((input) => {
  const expectErr = 'Expected an https URL';
  const protocol = 'https';

  if (!input.startsWith(`${protocol}://`)) {
    return expectErr;
  }

  const url = URL.parse(input);

  if (url === null) {
    return 'Expected input to be an url';
  }

  if (url.username || url.password) {
    return `Expected an ${protocol} URL without credentials`;
  }

  return url.protocol === `${protocol}:` || expectErr;
});

const padToTwoDecimals = (amount: string) => {
  const dotIndex = amount.indexOf('.');

  return dotIndex === -1 ? `${amount}.00` : amount.padEnd(dotIndex + 3, '0');
};

const MAX_AMOUNT_WHOLE = '1000000';
const isPriceAmountInRange = Schema.makeFilter<string>((amount) => {
  const [whole = '', fraction = ''] = amount.split('.');
  const isPositive = /[1-9]/.test(amount);
  const isAtMostMax =
    whole.length < MAX_AMOUNT_WHOLE.length ||
    (whole === MAX_AMOUNT_WHOLE && /^0*$/.test(fraction));

  return (
    (isPositive && isAtMostMax) || 'Expected an amount from 0.01 to 1000000'
  );
});

export const WishlistItemPriceAmountSchema = Schema.String.check(
  Schema.isPattern(/^(0|[1-9]\d{0,6})(\.\d{1,2})?$/),
  isPriceAmountInRange,
).pipe(
  Schema.decodeTo(
    Schema.String,
    SchemaTransformation.transform({
      decode: (amount) => amount,
      encode: padToTwoDecimals,
    }),
  ),
);

const sourceUrl = makeOptionalTextSchemas({ min: 1, max: 2048 }, isHttpsUrl);
export const WishlistItemSourceUrlSchema = sourceUrl.stored;
export const WishlistItemSourceUrlInputSchema = sourceUrl.input;

export const WishlistItemPrioritySchema = makeLiteralUnionSchema([
  'low',
  'medium',
  'high',
]);
export const WishlistItemPriorityValues = WishlistItemPrioritySchema.values;

export type WishlistItemPriority = Schema.Schema.Type<
  typeof WishlistItemPrioritySchema
>;

const smallintByPriority = {
  low: 1,
  medium: 2,
  high: 3,
} as const satisfies Record<WishlistItemPriority, number>;

// Priority числом из колонки smallint: в этом виде его хранит курсор списка.
export const WishlistItemPrioritySmallintSchema = Schema.Int.check(
  Schema.isBetween({
    minimum: smallintByPriority.low,
    maximum: smallintByPriority.high,
  }),
);

export const WishlistItemPriorityFromSmallintSchema = Schema.Int.pipe(
  Schema.decodeTo(
    WishlistItemPrioritySchema,
    SchemaTransformation.transformEffect({
      decode: (val) =>
        match(val)
          .returnType<Effect.Effect<WishlistItemPriority, SchemaIssue.Issue>>()
          .with(smallintByPriority.low, () =>
            Effect.succeed(WishlistItemPriorityValues.low),
          )
          .with(smallintByPriority.medium, () =>
            Effect.succeed(WishlistItemPriorityValues.medium),
          )
          .with(smallintByPriority.high, () =>
            Effect.succeed(WishlistItemPriorityValues.high),
          )
          .otherwise(() =>
            Effect.fail(
              new SchemaIssue.InvalidValue({
                message: `Expected priority ${smallintByPriority.low}, ${smallintByPriority.medium}, ${smallintByPriority.high}`,
              }),
            ),
          ),
      encode: (priority) => Effect.succeed(smallintByPriority[priority]),
    }),
  ),
);

export const WishlistItemCurrencySchema = makeLiteralUnionSchema([
  'RUB',
  'EUR',
  'USD',
]);

export const WishlistItemPriceSchema = Schema.NullOr(
  Schema.Struct({
    amount: WishlistItemPriceAmountSchema,
    currency: WishlistItemCurrencySchema,
  }),
);
export type WishlistItemPrice = Schema.Schema.Type<
  typeof WishlistItemPriceSchema
>;
export const priceToColumns = (price: WishlistItemPrice) => ({
  priceAmount: price?.amount ?? null,
  priceCurrency: price?.currency ?? null,
});

export const wishlistItemFields = {
  id: WishlistItemIdSchema,
  wishlistId: WishlistIdSchema,
  title: WishlistItemTitleSchema,
  sourceUrl: WishlistItemSourceUrlSchema,
  price: WishlistItemPriceSchema,
  priority: WishlistItemPrioritySchema,
  comment: WishlistItemCommentSchema,
} as const;

export const WishlistItemSchema = Schema.Struct({
  ...wishlistItemFields,
  createdAt: Schema.Date,
  updatedAt: Schema.Date,
});
export type WishlistItem = Schema.Schema.Type<typeof WishlistItemSchema>;

export const WishlistItemRowSchema = Schema.Struct({
  id: Schema.String,
  wishlistId: Schema.String,
  title: Schema.String,
  sourceUrl: Schema.NullOr(Schema.String),
  priceAmount: Schema.NullOr(Schema.String),
  priceCurrency: Schema.NullOr(WishlistItemCurrencySchema),
  priority: WishlistItemPriorityFromSmallintSchema,
  comment: Schema.NullOr(Schema.String),
  createdAt: Schema.Date,
  updatedAt: Schema.Date,
});

export const WishlistItemFromRowSchema = WishlistItemRowSchema.pipe(
  Schema.decodeTo(
    WishlistItemSchema,
    SchemaTransformation.transformEffect({
      decode: (
        row,
      ): Effect.Effect<
        typeof WishlistItemSchema.Encoded,
        SchemaIssue.Issue
      > => {
        const { priceAmount, priceCurrency, ...rest } = row;

        if (priceAmount !== null && priceCurrency !== null) {
          return Effect.succeed({
            ...rest,
            price: { amount: priceAmount, currency: priceCurrency },
          });
        }

        if (priceAmount === null && priceCurrency === null) {
          return Effect.succeed({ ...rest, price: null });
        }

        return Effect.fail(
          new SchemaIssue.InvalidValue(
            {
              message:
                'Expected price_amount and price_currency both set or both null',
            },
            row,
          ),
        );
      },
      encode: ({ price, ...rest }) =>
        Effect.succeed({
          ...rest,
          ...priceToColumns(price),
        }),
    }),
  ),
);
