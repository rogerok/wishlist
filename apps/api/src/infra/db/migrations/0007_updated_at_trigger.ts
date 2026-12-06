import { Effect } from 'effect';
import { SqlClient } from 'effect/sql/SqlClient';

// Таблицы с колонкой updated_at на момент этой миграции. Список не
// расширяется: новая таблица с updated_at создаёт триггер set_updated_at в
// своей миграции, а тест updated-at.migration.test.ts упадёт, если забыть.
const tables = [
  'users',
  'password_credentials',
  'wishlists',
  'wishlist_items',
] as const;

export default Effect.gen(function* () {
  const sql = yield* SqlClient;

  // NEW: строка в том виде, в каком UPDATE собирается её записать.
  // Функция меняет в ней updated_at, и PostgreSQL записывает уже изменённую строку.
  yield* sql`
    CREATE FUNCTION "public"."set_updated_at"() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      NEW."updated_at" = now();
      RETURN NEW;
    END
    $$
  `;

  for (const table of tables) {
    yield* sql`
      CREATE TRIGGER ${sql(`${table}_set_updated_at`)}
      BEFORE UPDATE ON "public".${sql(table)}
      FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"()
    `;
  }
});
