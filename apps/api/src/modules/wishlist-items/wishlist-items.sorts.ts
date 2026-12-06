import type { Selectable } from 'kysely';

import type {
  DB as Database,
  WishlistItems,
} from '#infra/db/generated/database.js';
import type { KeysetSort } from '#infra/pagination/keyset.js';

import { keyPart, NO_PARAMS } from '#infra/pagination/keyset.js';

type WishlistItemRow = Selectable<WishlistItems>;

// Список Items читает `wishlist_items` через JOIN с `wishlists`, поэтому в запросе две таблицы.
export type WishlistItemSort<Cursor> = KeysetSort<
  Database,
  'wishlistItems' | 'wishlists',
  WishlistItemRow,
  Cursor
>;

// `priority` здесь число из колонки: 3 у high, 1 у low.
export type PriorityCursor = {
  createdAt: Date;
  id: string;
  priority: number;
  sort: 'priority';
};

// Пресет `priority` (design, решение 6): ключ `(priority DESC, created_at DESC, id DESC)`.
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

export const wishlistItemsSort = {
  priority: prioritySort,
};
