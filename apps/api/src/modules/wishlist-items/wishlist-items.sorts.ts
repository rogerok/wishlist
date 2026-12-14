import { Schema } from 'effect';
import { type Expression, type Selectable, sql } from 'kysely';

import type {
  DB as Database,
  WishlistItems,
} from '#infra/db/generated/database.js';
import type { KeysetSort } from '#infra/pagination/keyset.js';
import type { WishlistItemQuerySchema } from '#modules/wishlist-items/schemas/wishlist-items-list-query.schema.js';

import { keyPart, NO_PARAMS } from '#infra/pagination/keyset.js';
import {
  WishlistItemCurrencySchema,
  type WishlistItemPrice,
} from '#modules/wishlist-items/schemas/wishlist-item.schema.js';

type WishlistItemRow = Selectable<WishlistItems>;

export type WishlistItemSort<Cursor> = KeysetSort<
  Database,
  'wishlistItems' | 'wishlists',
  WishlistItemRow,
  Cursor
>;

export type PriorityCursor = {
  createdAt: Date;
  id: string;
  priority: number;
  sort: 'priority';
};

const prioritySort: WishlistItemSort<PriorityCursor> = {
  direction: 'desc',
  key: [
    keyPart({
      column: (eb) => eb.ref('wishlistItems.priority'),
      sqlType: 'smallint',
      value: (cursor) => cursor.priority,
    }),
    keyPart({
      column: (eb) => eb.ref('wishlistItems.createdAt'),
      sqlType: 'timestamptz',
      value: (cursor) => cursor.createdAt,
    }),
    keyPart({
      column: (eb) => eb.ref('wishlistItems.id'),
      sqlType: 'uuid',
      value: (cursor) => cursor.id,
    }),
  ],
  cursorOf: (row) => ({
    createdAt: row.createdAt,
    id: row.id,
    priority: row.priority,
    sort: 'priority',
  }),
  params: NO_PARAMS,
};

export type PriceCursor<Sort extends 'priceAsc' | 'priceDesc'> = {
  createdAt: Date;
  id: string;
  price: WishlistItemPrice;
  sort: Sort;
};

export type WishlistItemCursor =
  PriceCursor<'priceAsc'> | PriceCursor<'priceDesc'> | PriorityCursor;

export type WishlistItemPageSort = typeof WishlistItemQuerySchema.Type;

const isCurrency = Schema.is(WishlistItemCurrencySchema);

const priceOf = (row: WishlistItemRow): WishlistItemPrice =>
  row.priceAmount !== null && isCurrency(row.priceCurrency)
    ? { amount: row.priceAmount, currency: row.priceCurrency }
    : null;

const currencyGroup =
  (direction: 'asc' | 'desc') => (currency: Expression<string | null>) => {
    const currencies = WishlistItemCurrencySchema.literals; // ['RUB', 'EUR', 'USD']
    const groupOf = (index: number) =>
      direction === 'asc' ? index : currencies.length - index;
    const branches = currencies.map(
      (code, index) =>
        sql`WHEN ${currency} = ${sql.lit(code)} THEN ${sql.lit(groupOf(index))}`,
    );

    const space = sql` `;

    return sql<number>`CASE ${sql.join(branches, space)} ELSE ${sql.lit(groupOf(currencies.length))} END`;
  };

const priceAscSort: WishlistItemSort<PriceCursor<'priceAsc'>> = {
  direction: 'asc',
  key: [
    keyPart({
      column: (eb) => eb.ref('wishlistItems.priceCurrency'),
      sqlType: 'text',
      value: (cursor) => cursor.price?.currency ?? null,
      rule: currencyGroup('asc'),
    }),
    keyPart({
      column: (eb) => eb.ref('wishlistItems.priceAmount'),
      sqlType: 'numeric',
      value: (cursor) => cursor.price?.amount ?? null,
      rule: (amount) => sql<string>`COALESCE(${amount}, 0)`,
    }),
    keyPart({
      column: (eb) => eb.ref('wishlistItems.createdAt'),
      sqlType: 'timestamptz',
      value: (cursor) => cursor.createdAt,
    }),
    keyPart({
      column: (eb) => eb.ref('wishlistItems.id'),
      sqlType: 'uuid',
      value: (cursor) => cursor.id,
    }),
  ],
  cursorOf: (row) => ({
    createdAt: row.createdAt,
    id: row.id,
    price: priceOf(row),
    sort: 'priceAsc',
  }),
  params: NO_PARAMS,
};

const priceDescSort: WishlistItemSort<PriceCursor<'priceDesc'>> = {
  direction: 'desc',
  key: [
    keyPart({
      column: (eb) => eb.ref('wishlistItems.priceCurrency'),
      sqlType: 'text',
      value: (cursor) => cursor.price?.currency ?? null,
      rule: currencyGroup('desc'),
    }),
    keyPart({
      column: (eb) => eb.ref('wishlistItems.priceAmount'),
      sqlType: 'numeric',
      value: (cursor) => cursor.price?.amount ?? null,
      rule: (amount) => sql<string>`COALESCE(${amount}, 0)`,
    }),
    keyPart({
      column: (eb) => eb.ref('wishlistItems.createdAt'),
      sqlType: 'timestamptz',
      value: (cursor) => cursor.createdAt,
    }),
    keyPart({
      column: (eb) => eb.ref('wishlistItems.id'),
      sqlType: 'uuid',
      value: (cursor) => cursor.id,
    }),
  ],
  cursorOf: (row) => ({
    createdAt: row.createdAt,
    id: row.id,
    price: priceOf(row),
    sort: 'priceDesc',
  }),
  params: NO_PARAMS,
};

export const wishlistItemsSort = {
  priority: prioritySort,
  priceAsc: priceAscSort,
  priceDesc: priceDescSort,
};
