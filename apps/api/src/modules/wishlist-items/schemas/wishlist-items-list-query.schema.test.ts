import { Schema } from 'effect';

import type { WishlistItemPrice } from '#modules/wishlist-items/schemas/wishlist-item.schema.js';

import {
  WishlistItemCursorCodec,
  WishlistItemQuerySchema,
} from '#modules/wishlist-items/schemas/wishlist-items-list-query.schema.js';

const decode = Schema.decodeUnknownResult(WishlistItemCursorCodec);

const cursorOf = (priority: number) =>
  Buffer.from(
    JSON.stringify({
      sort: 'priority',
      priority,
      createdAt: '2026-10-01T10:00:00.123Z',
      id: '3f8c2a4e-1b7d-4c9a-8e2f-5a6b7c8d9e0f',
    }),
  ).toString('base64url');

// Границы priority в курсоре берутся из smallintByPriority: 1 у low, 3 у high.
describe('WishlistItemCursorCodec', () => {
  it.each([1, 2, 3])('принимает priority %i из колонки', (priority) => {
    expect(decode(cursorOf(priority))).toBeResultSuccess({
      sort: 'priority',
      priority,
      createdAt: new Date('2026-10-01T10:00:00.123Z'),
      id: '3f8c2a4e-1b7d-4c9a-8e2f-5a6b7c8d9e0f',
    });
  });

  it.each([0, 4, 2.5])('отклоняет priority %d вне колонки', (priority) => {
    expect(decode(cursorOf(priority))).toBeResultSchemaFailure([
      expect.anything(),
    ]);
  });
});

const ITEM_ID = '3f8c2a4e-1b7d-4c9a-8e2f-5a6b7c8d9e0f';

const priceCursorOf = (sort: 'priceAsc' | 'priceDesc', price: unknown) =>
  Buffer.from(
    JSON.stringify({
      sort,
      price,
      createdAt: '2026-10-01T10:00:00.123Z',
      id: ITEM_ID,
    }),
  ).toString('base64url');

// Курсор цены принимает `price: null` и допустимый Item Price и отклоняет остальное.
describe('WishlistItemCursorCodec, курсор цены', () => {
  const validPrices: ReadonlyArray<WishlistItemPrice> = [
    null,
    { amount: '1500.00', currency: 'RUB' },
    { amount: '1000000.00', currency: 'USD' },
  ];

  it.each(validPrices)('принимает price %o', (price) => {
    expect(decode(priceCursorOf('priceDesc', price))).toBeResultSuccess({
      sort: 'priceDesc',
      price,
      createdAt: new Date('2026-10-01T10:00:00.123Z'),
      id: ITEM_ID,
    });
  });

  // Сценарий «Подделанная цена в курсоре»: каждое значение `price` недопустимо как Item Price.
  it.each([
    { amount: 'abc', currency: 'RUB' },
    { amount: '0', currency: 'RUB' },
    { amount: '1000000.01', currency: 'RUB' },
    { amount: '1.999', currency: 'RUB' },
    { amount: '10.00', currency: 'GBP' },
    { amount: '10.00' },
  ])('отклоняет price %o', (price) => {
    expect(decode(priceCursorOf('priceAsc', price))).toBeResultSchemaFailure([
      expect.anything(),
    ]);
  });
});

const decodeQuery = Schema.decodeUnknownResult(WishlistItemQuerySchema);

describe('WishlistItemQuerySchema', () => {
  it('принимает sort=priceAsc с курсором своей сортировки', () => {
    expect(
      decodeQuery({
        sort: 'priceAsc',
        cursor: priceCursorOf('priceAsc', null),
      }),
    ).toBeResultSuccess({
      sort: 'priceAsc',
      limit: 20,
      cursor: {
        sort: 'priceAsc',
        price: null,
        createdAt: new Date('2026-10-01T10:00:00.123Z'),
        id: ITEM_ID,
      },
    });
  });

  it('принимает sort=priceDesc с курсором своей сортировки', () => {
    expect(
      decodeQuery({
        sort: 'priceDesc',
        cursor: priceCursorOf('priceDesc', null),
      }),
    ).toBeResultSuccess({
      sort: 'priceDesc',
      limit: 20,
      cursor: {
        sort: 'priceDesc',
        price: null,
        createdAt: new Date('2026-10-01T10:00:00.123Z'),
        id: ITEM_ID,
      },
    });
  });

  // Сценарий «Неизвестная сортировка списка Items».
  it('отклоняет sort=title', () => {
    expect(decodeQuery({ sort: 'title' })).toBeResultSchemaFailure([
      expect.objectContaining({ path: ['sort'] }),
    ]);
  });

  // Сценарий «Курсор priority с сортировкой по цене».
  it('отклоняет курсор priority при sort=priceAsc', () => {
    expect(
      decodeQuery({ sort: 'priceAsc', cursor: cursorOf(2) }),
    ).toBeResultSchemaFailure([expect.objectContaining({ path: ['cursor'] })]);
  });

  it('отклоняет курсор priceAsc при sort=priceDesc', () => {
    expect(
      decodeQuery({
        sort: 'priceDesc',
        cursor: priceCursorOf('priceAsc', null),
      }),
    ).toBeResultSchemaFailure([expect.objectContaining({ path: ['cursor'] })]);
  });
});
