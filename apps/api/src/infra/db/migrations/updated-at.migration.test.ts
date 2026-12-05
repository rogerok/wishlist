import { describe, expect, layer } from '@effect/vitest';
import { Effect } from 'effect';
import { SqlClient } from 'effect/sql/SqlClient';

import { TestDatabaseLive } from '#infra/db/test-database.layer.js';

const past = new Date('2020-01-01T00:00:00.000Z');

const insertPastUser = (email: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient;
    const [user] = yield* sql<{ id: string }>`
      INSERT INTO "public"."users" ("email", "display_name", "created_at", "updated_at")
      VALUES (${email}, 'Owner', ${past}, ${past})
      RETURNING "id"
    `;

    return user?.id ?? (yield* Effect.die('INSERT did not return the user'));
  });

const readTimestamps = (id: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient;
    const [row] = yield* sql<{ createdAt: Date; updatedAt: Date }>`
      SELECT "created_at", "updated_at" FROM "public"."users" WHERE "id" = ${id}
    `;

    return row ?? (yield* Effect.die('User row is missing'));
  });

layer(TestDatabaseLive, { timeout: '60 seconds' })(
  'updated_at trigger migration',
  (it) => {
    describe('set_updated_at', () => {
      it.effect('moves updated_at on UPDATE that does not mention it', () =>
        Effect.gen(function* () {
          const sql = yield* SqlClient;
          const id = yield* insertPastUser('trigger-touch@example.test');

          yield* sql`
            UPDATE "public"."users" SET "display_name" = 'Renamed'
            WHERE "id" = ${id}
          `;

          const { createdAt, updatedAt } = yield* readTimestamps(id);
          expect(createdAt).toStrictEqual(past);
          expect(updatedAt.getTime()).toBeGreaterThan(past.getTime());
        }),
      );

      it.effect('overrides updated_at that UPDATE sets by hand', () =>
        Effect.gen(function* () {
          const sql = yield* SqlClient;
          const id = yield* insertPastUser('trigger-override@example.test');

          yield* sql`
            UPDATE "public"."users" SET "updated_at" = ${past}
            WHERE "id" = ${id}
          `;

          const { updatedAt } = yield* readTimestamps(id);
          expect(updatedAt.getTime()).toBeGreaterThan(past.getTime());
        }),
      );
    });

    // Новая таблица с updated_at без триггера роняет этот тест.
    it.effect('attaches the trigger to every table with updated_at', () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient;

        const withColumn = yield* sql<{ tableName: string }>`
          SELECT "table_name" FROM "information_schema"."columns"
          WHERE "table_schema" = 'public' AND "column_name" = 'updated_at'
          ORDER BY "table_name"
        `;
        const withTrigger = yield* sql<{ tableName: string }>`
          SELECT "c"."relname" AS "table_name"
          FROM "pg_trigger" "t"
          JOIN "pg_class" "c" ON "c"."oid" = "t"."tgrelid"
          JOIN "pg_proc" "p" ON "p"."oid" = "t"."tgfoid"
          WHERE "p"."proname" = 'set_updated_at' AND NOT "t"."tgisinternal"
          ORDER BY "c"."relname"
        `;

        expect(withColumn.map((row) => row.tableName)).toStrictEqual([
          'password_credentials',
          'users',
          'wishlist_items',
          'wishlists',
        ]);
        expect(withTrigger).toStrictEqual(withColumn);
      }),
    );
  },
);
