import { describe, expect, it } from '@effect/vitest';
import { Result, Schema } from 'effect';
import * as FastCheck from 'fast-check';

import {
  WishlistItemCommentInputSchema,
  WishlistItemFromRowSchema,
  WishlistItemIdSchema,
  WishlistItemPriceAmountSchema,
  WishlistItemPriceSchema,
  WishlistItemPriorityFromSmallintSchema,
  WishlistItemPrioritySchema,
  WishlistItemSourceUrlInputSchema,
  WishlistItemTitleInputSchema,
} from '#modules/wishlist-items/schemas/wishlist-item.schema.js';
import { WishlistIdSchema } from '#modules/wishlists/schemas/wishlist.schema.js';

const decode = <S extends { readonly DecodingServices: never } & Schema.Top>(
  schema: S,
  value: unknown,
) => Schema.decodeUnknownResult(schema)(value);

// Убирает нули в конце дробной части, но оставляет не меньше keptDigits знаков.
const shortenFraction = (fraction: string, keptDigits: number) => {
  let digits = fraction;
  while (digits.length > keptDigits && digits.endsWith('0')) {
    digits = digits.slice(0, -1);
  }
  return digits;
};

describe('WishlistItemTitleInputSchema', () => {
  it.each([
    { name: '1 символ', value: '  a  ', expected: 'a' },
    {
      name: '255 символов',
      value: `  ${'a'.repeat(255)}  `,
      expected: 'a'.repeat(255),
    },
  ])('Границы title Item после trim: $name', ({ value, expected }) => {
    expect(decode(WishlistItemTitleInputSchema, value)).toBeResultSuccess(
      expected,
    );
  });
});

describe('WishlistItemCommentInputSchema', () => {
  it.each([null, '', '   '])('Пустой comment: %j', (value) => {
    expect(decode(WishlistItemCommentInputSchema, value)).toBeResultSuccess(
      null,
    );
  });

  it.each([
    { name: '1 символ', value: '  a  ', expected: 'a' },
    {
      name: '1000 символов',
      value: `  ${'a'.repeat(1000)}  `,
      expected: 'a'.repeat(1000),
    },
  ])('Непустой comment: $name', ({ value, expected }) => {
    expect(decode(WishlistItemCommentInputSchema, value)).toBeResultSuccess(
      expected,
    );
  });
});

describe('WishlistItemSourceUrlInputSchema', () => {
  it.each([null, '', '   '])('Пустой sourceUrl: %j', (value) => {
    expect(decode(WishlistItemSourceUrlInputSchema, value)).toBeResultSuccess(
      null,
    );
  });

  // TODO(you): isHttpsUrl.
  it.each([
    {
      name: 'URL с query в пробелах',
      value: '  https://shop.example/item?id=1  ',
      expected: 'https://shop.example/item?id=1',
    },
    {
      name: 'ровно 2048 символов',
      value: `https://${'u'.repeat(2040)}`,
      expected: `https://${'u'.repeat(2040)}`,
    },
  ])('Допустимый sourceUrl: $name', ({ value, expected }) => {
    expect(decode(WishlistItemSourceUrlInputSchema, value)).toBeResultSuccess(
      expected,
    );
  });
});

describe('WishlistItemPrioritySchema', () => {
  it.each(['low', 'medium', 'high'] as const)(
    'Допустимые priority: %s',
    (value) => {
      expect(decode(WishlistItemPrioritySchema, value)).toBeResultSuccess(
        value,
      );
    },
  );
});

// TODO(you): WishlistItemPriorityFromSmallintSchema.
describe('WishlistItemPriorityFromSmallintSchema', () => {
  const pairs = [
    { smallint: 1, priority: 'low' },
    { smallint: 2, priority: 'medium' },
    { smallint: 3, priority: 'high' },
  ] as const;

  it.each(pairs)('decode $smallint → $priority', ({ smallint, priority }) => {
    expect(
      decode(WishlistItemPriorityFromSmallintSchema, smallint),
    ).toBeResultSuccess(priority);
  });

  it.each(pairs)('encode $priority → $smallint', ({ smallint, priority }) => {
    expect(
      Schema.encodeUnknownResult(WishlistItemPriorityFromSmallintSchema)(
        priority,
      ),
    ).toBeResultSuccess(smallint);
  });

  it.each([0, 4])('decode отклоняет %d', (value) => {
    expect(
      Result.isFailure(decode(WishlistItemPriorityFromSmallintSchema, value)),
    ).toBe(true);
  });
});

// TODO(you): WishlistItemPriceAmountSchema.
describe('WishlistItemPriceSchema', () => {
  it('Пустая цена', () => {
    expect(decode(WishlistItemPriceSchema, null)).toBeResultSuccess(null);
  });

  it.each(['0.01', '0.5', '5', '19.9', '1000000', '1000000.00'])(
    'Границы суммы: %s',
    (amount) => {
      expect(
        decode(WishlistItemPriceSchema, { amount, currency: 'RUB' }),
      ).toBeResultSuccess({ amount, currency: 'RUB' });
    },
  );

  it.each(['RUB', 'EUR', 'USD'] as const)('Валюты: %s', (currency) => {
    expect(
      decode(WishlistItemPriceSchema, { amount: '10', currency }),
    ).toBeResultSuccess({ amount: '10', currency });
  });

  it.each([
    { amount: '19.9', expected: '19.90' },
    { amount: '5', expected: '5.00' },
    { amount: '1999.50', expected: '1999.50' },
  ])('encode $amount → $expected', ({ amount, expected }) => {
    expect(
      Schema.encodeUnknownResult(WishlistItemPriceAmountSchema)(amount),
    ).toBeResultSuccess(expected);
  });

  // Сумма в копейках от 1 (0.01) до 100 000 000 (1 000 000.00), записанная
  // с 0, 1 или 2 знаками после точки, если столько знаков хватает без потерь.
  const amountArbitrary = FastCheck.tuple(
    FastCheck.integer({ min: 1, max: 100_000_000 }),
    FastCheck.constantFrom(0, 1, 2),
  ).map(([cents, keptDigits]) => {
    const whole = Math.floor(cents / 100);
    const fraction = String(cents % 100).padStart(2, '0');
    const digits = shortenFraction(fraction, keptDigits);

    return {
      written: digits === '' ? `${whole}` : `${whole}.${digits}`,
      expected: `${whole}.${fraction}`,
    };
  });

  it('decode, затем encode дают ту же сумму с 2 знаками', () => {
    FastCheck.assert(
      FastCheck.property(amountArbitrary, ({ written, expected }) => {
        const decoded = decode(WishlistItemPriceAmountSchema, written);
        const encoded = Result.flatMap(decoded, (amount) =>
          Schema.encodeUnknownResult(WishlistItemPriceAmountSchema)(amount),
        );

        expect(encoded).toBeResultSuccess(expected);
      }),
    );
  });
});

// TODO(you): WishlistItemFromRowSchema. Нужны также priority и сумма.
describe('WishlistItemFromRowSchema', () => {
  const createdAt = new Date('2026-11-24T10:00:00.000Z');
  const updatedAt = new Date('2026-11-24T11:00:00.000Z');

  const row = {
    id: '00000000-0000-4000-8000-0000000000a1',
    wishlistId: '00000000-0000-4000-8000-0000000000b1',
    title: 'Lamp',
    sourceUrl: null,
    priceAmount: '19.90',
    priceCurrency: 'RUB',
    priority: 3,
    comment: null,
    createdAt,
    updatedAt,
  } as const;

  const item = {
    id: WishlistItemIdSchema.make(row.id),
    wishlistId: WishlistIdSchema.make(row.wishlistId),
    title: 'Lamp',
    sourceUrl: null,
    price: { amount: '19.90', currency: 'RUB' },
    priority: 'high',
    comment: null,
    createdAt,
    updatedAt,
  } as const;

  it('decode собирает price из пары колонок', () => {
    expect(decode(WishlistItemFromRowSchema, row)).toBeResultSuccess(item);
  });

  it('decode даёт price: null для пары NULL', () => {
    expect(
      decode(WishlistItemFromRowSchema, {
        ...row,
        priceAmount: null,
        priceCurrency: null,
      }),
    ).toBeResultSuccess({ ...item, price: null });
  });

  it.each([
    { name: 'сумма без валюты', pair: { priceCurrency: null } },
    { name: 'валюта без суммы', pair: { priceAmount: null } },
  ])('decode отклоняет $name', ({ pair }) => {
    expect(
      Result.isFailure(decode(WishlistItemFromRowSchema, { ...row, ...pair })),
    ).toBe(true);
  });

  it('encode раскладывает price обратно в пару колонок', () => {
    const decoded = decode(WishlistItemFromRowSchema, row);
    const encoded = Result.flatMap(decoded, (value) =>
      Schema.encodeUnknownResult(WishlistItemFromRowSchema)(value),
    );

    expect(encoded).toBeResultSuccess(row);
  });

  it('encode даёт пару NULL для price: null', () => {
    const decoded = decode(WishlistItemFromRowSchema, {
      ...row,
      priceAmount: null,
      priceCurrency: null,
    });
    const encoded = Result.flatMap(decoded, (value) =>
      Schema.encodeUnknownResult(WishlistItemFromRowSchema)(value),
    );

    expect(encoded).toBeResultSuccess({
      ...row,
      priceAmount: null,
      priceCurrency: null,
    });
  });
});
