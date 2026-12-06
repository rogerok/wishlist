import { Effect } from 'effect';
import { SqlClient } from 'effect/sql/SqlClient';

export default Effect.gen(function* () {
  const sql = yield* SqlClient;

  yield* sql`
    CREATE TABLE "public"."wishlist_items" (
      "created_at" timestamptz(3) NOT NULL DEFAULT now(),
      "updated_at" timestamptz(3) NOT NULL DEFAULT now(),
      "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      "wishlist_id" uuid NOT NULL REFERENCES "public"."wishlists" ("id") ON DELETE CASCADE,
      "title" varchar(255) NOT NULL CONSTRAINT "wishlist_items_title_not_blank_check" CHECK (btrim("title") <> ''),
      "source_url" varchar(2048) CONSTRAINT "wishlist_items_source_url_https_check" CHECK ("source_url" LIKE 'https://%'),
      "price_amount" numeric(9, 2) CONSTRAINT "wishlist_items_price_amount_range_check" CHECK ("price_amount" > 0 AND "price_amount" <= 1000000),
      "price_currency" varchar(3) CONSTRAINT "wishlist_items_price_currency_check" CHECK("price_currency" IN ('RUB', 'EUR', 'USD')),
      "priority" smallint NOT NULL CONSTRAINT "wishlist_items_priority_range_check" CHECK ("priority" BETWEEN 1 AND 3),
      "comment" varchar(1000) CONSTRAINT "wishlist_items_comment_not_blank_check" CHECK (btrim("comment") <> ''),
      CONSTRAINT "wishlist_items_price_pair_check" CHECK (("price_amount" IS NULL) = ("price_currency" IS NULL))
      )
    `;

  yield* sql`
    CREATE INDEX "wishlist_items_wishlist_id_priority_created_at_id_idx" ON "public"."wishlist_items" ("wishlist_id", "priority" DESC, "created_at" DESC, "id" DESC)
    `;
});
