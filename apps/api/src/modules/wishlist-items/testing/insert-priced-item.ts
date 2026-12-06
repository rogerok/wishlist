import { Effect } from 'effect';
import { SqlClient } from 'effect/sql/SqlClient';

import type { WishlistItemPrice } from '#modules/wishlist-items/schemas/wishlist-item.schema.js';
import type { WishlistId } from '#modules/wishlists/schemas/wishlist.schema.js';

export type PricedItem = {
  createdAt: Date;
  id: string;
  price: WishlistItemPrice;
};

/**
 * Пишет Item прямым SQL: repository не даёт задать id и createdAt, а тестам сортировки они нужны. priority у всех
 * строк одна, поэтому порядок задаёт только пресет цены.
 */
export const insertPricedItem = (
  wishlistId: WishlistId,
  { createdAt, id, price }: PricedItem,
) =>
  SqlClient.pipe(
    Effect.flatMap(
      (sql) => sql`
        INSERT INTO "public"."wishlist_items"
          ("id", "wishlist_id", "title", "priority", "price_amount", "price_currency", "created_at")
        VALUES (${id}, ${wishlistId}, 'Lamp', 2, ${price?.amount ?? null}, ${price?.currency ?? null}, ${createdAt.toISOString()})
      `,
    ),
    Effect.orDie,
  );
