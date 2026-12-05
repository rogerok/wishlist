import { NodeHttpServer } from '@effect/platform-node';
import { describe, expect, layer } from '@effect/vitest';
import {
  Clock,
  ConfigProvider,
  Context,
  Effect,
  Layer,
  Redacted,
  Schema,
} from 'effect';
import { HttpRouter } from 'effect/http';
import { HttpApi, HttpApiBuilder } from 'effect/http-api';
import { SqlClient } from 'effect/sql/SqlClient';
import { vi } from 'vitest';

import type { UserId } from '#modules/users/schemas/user.schema.js';

import { DBLive } from '#infra/db/db.service.js';
import { TestDatabaseLive } from '#infra/db/test-database.layer.js';
import {
  DefectBoundaryMiddleware,
  DefectBoundaryMiddlewareLive,
} from '#infra/errors/defect-boundary.js';
import {
  RequestValidationMiddleware,
  RequestValidationMiddlewareLive,
} from '#infra/errors/request-validation.js';
import { AuthModuleLive } from '#modules/auth/auth.module.js';
import { SessionAuthenticationLive } from '#modules/auth/handlers/auth.handlers.js';
import { cookieSessionKey } from '#modules/auth/handlers/constants.js';
import { PasswordSchema } from '#modules/auth/schemas/password/password.schema.js';
import { SignupInputSchema } from '#modules/auth/schemas/signup/signup.schema.js';
import { AuthService } from '#modules/auth/service/auth.service.js';
import { UserEmailSchema } from '#modules/users/schemas/user.schema.js';
import { wishlistItemsGroup } from '#modules/wishlist-items/api/wishlist-items.api.js';
import { WishlistItemsHandlersLive } from '#modules/wishlist-items/handlers/wishlist-items.handlers.js';
import { WishlistItemsService } from '#modules/wishlist-items/service/wishlist-items.service.js';
import { WishlistItemsModuleLive } from '#modules/wishlist-items/wishlist-items.module.js';

const databaseLayer = DBLive.pipe(Layer.provideMerge(TestDatabaseLive));
const servicesLayer = Layer.mergeAll(
  AuthModuleLive,
  WishlistItemsModuleLive,
).pipe(Layer.provideMerge(databaseLayer));

const testApi = HttpApi.make('app')
  .add(wishlistItemsGroup)
  .middleware(RequestValidationMiddleware)
  .middleware(DefectBoundaryMiddleware);

interface TestApp {
  readonly dispose: () => Promise<void>;
  readonly handler: (request: Request) => Promise<Response>;
}

const acquireApp = Effect.gen(function* () {
  const fiberContext = yield* Effect.context<
    AuthService | WishlistItemsService
  >();
  const clock = yield* Clock.Clock;
  const services = Context.pick(
    AuthService,
    WishlistItemsService,
  )(fiberContext).pipe(Context.add(Clock.Clock, clock));
  const config = ConfigProvider.fromUnknown({ MODE: 'test' }).pipe(
    ConfigProvider.layer,
  );
  const routes = HttpApiBuilder.layer(testApi).pipe(
    Layer.provide([
      WishlistItemsHandlersLive.pipe(
        Layer.provide([
          DefectBoundaryMiddlewareLive,
          RequestValidationMiddlewareLive,
          SessionAuthenticationLive,
          config,
        ]),
        Layer.provide(Layer.succeedContext(services)),
      ),
      NodeHttpServer.layerHttpServices,
    ]),
  );

  return yield* Effect.acquireRelease(
    Effect.sync((): TestApp =>
      HttpRouter.toWebHandler(routes, { disableLogger: true }),
    ),
    (app) => Effect.promise(() => app.dispose()),
  );
});

interface TestUser {
  readonly cookie: string;
  readonly id: UserId;
}

const password = PasswordSchema.make('Password1!');

// Удаление User каскадом удаляет его Session, Wishlist и Items.
const acquireUser = (email: string) =>
  Effect.acquireRelease(
    Effect.gen(function* () {
      const auth = yield* AuthService;
      const { credential, user } = yield* auth.signup(
        SignupInputSchema.make({
          email: UserEmailSchema.make(email),
          password,
          displayName: 'Test User',
        }),
      );

      return {
        cookie: `${cookieSessionKey}=${Redacted.value(credential)}`,
        id: user.id,
      } satisfies TestUser;
    }),
    ({ id }) =>
      SqlClient.pipe(
        Effect.flatMap(
          (sql) => sql`DELETE FROM "public"."users" WHERE "id" = ${id}`,
        ),
        Effect.orDie,
      ),
  );

// Wishlist и Item для чтения пишет SQL: тест чтения не зависит от POST.
const insertWishlist = (ownerId: string, visibility: 'private' | 'public') =>
  Effect.gen(function* () {
    const sql = yield* SqlClient;
    const [row] = yield* sql<{ id: string }>`
      INSERT INTO "public"."wishlists" ("owner_id", "title", "visibility")
      VALUES (${ownerId}, 'Gifts', ${visibility})
      RETURNING "id"
    `;

    return row?.id ?? (yield* Effect.die('INSERT did not return the id'));
  }).pipe(Effect.orDie);

const insertFullItem = (wishlistId: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient;
    const [row] = yield* sql<{ id: string }>`
      INSERT INTO "public"."wishlist_items"
        ("wishlist_id", "title", "source_url", "price_amount", "price_currency", "priority", "comment")
      VALUES (${wishlistId}, 'Lamp', 'https://shop.example/lamp', 19.9, 'EUR', 3, 'white')
      RETURNING "id"
    `;

    return row?.id ?? (yield* Effect.die('INSERT did not return the id'));
  }).pipe(Effect.orDie);

// priority числом из колонки: 1 у low, 3 у high. createdAt задаёт тест, чтобы порядок не зависел от часов.
const insertSortedItem = (
  wishlistId: string,
  priority: 1 | 2 | 3,
  createdAt: string,
) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient;
    const [row] = yield* sql<{ id: string }>`
      INSERT INTO "public"."wishlist_items"
        ("wishlist_id", "title", "priority", "created_at")
      VALUES (${wishlistId}, 'Lamp', ${priority}, ${createdAt})
      RETURNING "id"
    `;

    return row?.id ?? (yield* Effect.die('INSERT did not return the id'));
  }).pipe(Effect.orDie);

const ListIdsSchema = Schema.Struct({
  items: Schema.Array(Schema.Struct({ id: Schema.String })),
  nextCursor: Schema.NullOr(Schema.String),
});

// Из страницы списка тесту нужны только id по порядку и курсор.
const listIds = (response: Response) =>
  Effect.gen(function* () {
    const { items, nextCursor } = yield* Schema.decodeUnknownEffect(
      ListIdsSchema,
    )(yield* readJson(response)).pipe(Effect.orDie);

    return { ids: items.map(({ id }) => id), nextCursor };
  });

interface ItemRow {
  readonly comment: string | null;
  readonly createdAt: Date;
  readonly id: string;
  readonly priceAmount: string | null;
  readonly priceCurrency: string | null;
  readonly priority: number;
  readonly sourceUrl: string | null;
  readonly title: string;
  readonly updatedAt: Date;
  readonly wishlistId: string;
}

const selectItems = SqlClient.pipe(
  Effect.flatMap(
    (sql) => sql<ItemRow>`
      SELECT "id", "wishlist_id", "title", "source_url", "price_amount", "price_currency",
        "priority", "comment", "created_at", "updated_at"
      FROM "public"."wishlist_items"
      ORDER BY "created_at", "id"
    `,
  ),
  Effect.orDie,
);

const selectOnlyItem = Effect.gen(function* () {
  const rows = yield* selectItems;
  expect(rows).toHaveLength(1);

  return rows[0] ?? (yield* Effect.die('wishlist_items is empty'));
});

const send = (app: TestApp, request: Request) =>
  Effect.promise(() => app.handler(request));

const readJson = (response: Response) =>
  Effect.promise((): Promise<unknown> => response.json());

const itemsPath = (wishlistId: string) => `/api/wishlists/${wishlistId}/items`;

const postItem = (
  app: TestApp,
  cookie: string,
  wishlistId: string,
  body: unknown,
) =>
  send(
    app,
    new Request(`http://localhost${itemsPath(wishlistId)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify(body),
    }),
  );

const getPath = (app: TestApp, cookie: string, path: string) =>
  send(app, new Request(`http://localhost${path}`, { headers: { cookie } }));

const titleOnlyBody = {
  title: '  Book  ',
  sourceUrl: null,
  price: null,
  priority: 'medium',
  comment: null,
};

const expectProblem = (response: Response, status: number) => {
  expect(response.status).toBe(status);
  expect(response.headers.get('content-type')).toContain(
    'application/problem+json',
  );
};

layer(servicesLayer, { timeout: '60 seconds', excludeTestServices: true })(
  'WishlistItems HTTP',
  (it) => {
    describe('create', () => {
      it.effect('Item только с title', () =>
        Effect.gen(function* () {
          const app = yield* acquireApp;
          const owner = yield* acquireUser('a@example.test');
          const wishlistId = yield* insertWishlist(owner.id, 'private');

          const response = yield* postItem(
            app,
            owner.cookie,
            wishlistId,
            titleOnlyBody,
          );

          expect(response.status).toBe(201);
          expect(yield* selectOnlyItem).toMatchObject({
            wishlistId,
            title: 'Book',
            sourceUrl: null,
            priceAmount: null,
            priceCurrency: null,
            priority: 2,
            comment: null,
          });
        }).pipe(Effect.scoped),
      );

      it.effect('Item со всеми полями', () =>
        Effect.gen(function* () {
          const app = yield* acquireApp;
          const owner = yield* acquireUser('a@example.test');
          const wishlistId = yield* insertWishlist(owner.id, 'private');

          const response = yield* postItem(app, owner.cookie, wishlistId, {
            title: 'Lamp',
            sourceUrl: 'https://shop.example/lamp',
            price: { amount: '1999.5', currency: 'RUB' },
            priority: 'high',
            comment: '  white  ',
          });

          expect(response.status).toBe(201);
          expect(yield* selectOnlyItem).toMatchObject({
            wishlistId,
            title: 'Lamp',
            sourceUrl: 'https://shop.example/lamp',
            priceAmount: '1999.50',
            priceCurrency: 'RUB',
            priority: 3,
            comment: 'white',
          });
        }).pipe(Effect.scoped),
      );

      it.effect('Ответ create соответствует записи', () =>
        Effect.gen(function* () {
          const app = yield* acquireApp;
          const owner = yield* acquireUser('a@example.test');
          const wishlistId = yield* insertWishlist(owner.id, 'private');

          const response = yield* postItem(app, owner.cookie, wishlistId, {
            title: 'Lamp',
            sourceUrl: null,
            price: { amount: '10', currency: 'USD' },
            priority: 'low',
            comment: null,
          });

          expect(response.status).toBe(201);
          const row = yield* selectOnlyItem;
          expect(yield* readJson(response)).toStrictEqual({
            id: row.id,
            wishlistId,
            title: 'Lamp',
            sourceUrl: null,
            price: { amount: '10.00', currency: 'USD' },
            priority: 'low',
            comment: null,
            createdAt: row.createdAt.toISOString(),
            updatedAt: row.updatedAt.toISOString(),
          });
        }).pipe(Effect.scoped),
      );

      it.effect.each([
        { amount: '19.9', expected: '19.90' },
        { amount: '5', expected: '5.00' },
      ])('Сумма дополняется нулями: $amount', ({ amount, expected }) =>
        Effect.gen(function* () {
          const app = yield* acquireApp;
          const owner = yield* acquireUser('a@example.test');
          const wishlistId = yield* insertWishlist(owner.id, 'private');

          const response = yield* postItem(app, owner.cookie, wishlistId, {
            ...titleOnlyBody,
            price: { amount, currency: 'EUR' },
          });

          expect(response.status).toBe(201);
          expect(yield* readJson(response)).toMatchObject({
            price: { amount: expected, currency: 'EUR' },
          });
        }).pipe(Effect.scoped),
      );
    });

    describe('read', () => {
      it.effect('Владелец читает Items своего Private Wishlist', () =>
        Effect.gen(function* () {
          const app = yield* acquireApp;
          const owner = yield* acquireUser('a@example.test');
          const wishlistId = yield* insertWishlist(owner.id, 'private');
          const itemId = yield* insertFullItem(wishlistId);

          const list = yield* getPath(app, owner.cookie, itemsPath(wishlistId));
          const one = yield* getPath(
            app,
            owner.cookie,
            `${itemsPath(wishlistId)}/${itemId}`,
          );

          expect(list.status).toBe(200);
          expect(yield* readJson(list)).toMatchObject({
            items: [{ id: itemId }],
            nextCursor: null,
          });
          expect(one.status).toBe(200);
          expect(yield* readJson(one)).toMatchObject({ id: itemId });
        }).pipe(Effect.scoped),
      );

      it.effect('Посетитель читает Items чужого Public Wishlist', () =>
        Effect.gen(function* () {
          const app = yield* acquireApp;
          const owner = yield* acquireUser('a@example.test');
          const visitor = yield* acquireUser('b@example.test');
          const wishlistId = yield* insertWishlist(owner.id, 'public');
          const itemId = yield* insertFullItem(wishlistId);
          const path = `${itemsPath(wishlistId)}/${itemId}`;
          const ownerView = yield* readJson(
            yield* getPath(app, owner.cookie, path),
          );

          const list = yield* getPath(
            app,
            visitor.cookie,
            itemsPath(wishlistId),
          );
          const one = yield* getPath(app, visitor.cookie, path);

          expect(list.status).toBe(200);
          expect(yield* readJson(list)).toStrictEqual({
            items: [ownerView],
            nextCursor: null,
          });
          expect(one.status).toBe(200);
          expect(yield* readJson(one)).toStrictEqual(ownerView);
          expect(ownerView).toMatchObject({
            price: { amount: '19.90', currency: 'EUR' },
            priority: 'high',
          });
        }).pipe(Effect.scoped),
      );

      // Чтение не ходит в сеть: `sourceUrl` только хранится (design, решение 3).
      it.effect('Посетитель читает Item с sourceUrl', () =>
        Effect.gen(function* () {
          const app = yield* acquireApp;
          const owner = yield* acquireUser('a@example.test');
          const visitor = yield* acquireUser('b@example.test');
          const wishlistId = yield* insertWishlist(owner.id, 'public');
          const itemId = yield* insertFullItem(wishlistId);
          const fetchSpy = yield* Effect.acquireRelease(
            Effect.sync(() => vi.spyOn(globalThis, 'fetch')),
            (spy) => Effect.sync(() => spy.mockRestore()),
          );

          const list = yield* getPath(
            app,
            visitor.cookie,
            itemsPath(wishlistId),
          );
          const one = yield* getPath(
            app,
            visitor.cookie,
            `${itemsPath(wishlistId)}/${itemId}`,
          );

          expect(list.status).toBe(200);
          expect(one.status).toBe(200);
          expect(fetchSpy).not.toHaveBeenCalled();
        }).pipe(Effect.scoped),
      );
    });

    describe('list', () => {
      it.effect('Items соседних Wishlist не попадают в список', () =>
        Effect.gen(function* () {
          const app = yield* acquireApp;
          const owner = yield* acquireUser('a@example.test');
          const other = yield* acquireUser('b@example.test');
          const wishlistW = yield* insertWishlist(owner.id, 'private');
          const wishlistV = yield* insertWishlist(owner.id, 'private');
          const wishlistU = yield* insertWishlist(other.id, 'public');
          const first = yield* insertFullItem(wishlistW);
          const second = yield* insertFullItem(wishlistW);
          yield* insertFullItem(wishlistV);
          yield* insertFullItem(wishlistU);

          const response = yield* getPath(
            app,
            owner.cookie,
            itemsPath(wishlistW),
          );

          expect(response.status).toBe(200);
          const { ids } = yield* listIds(response);
          expect(new Set(ids)).toEqual(new Set([first, second]));
        }).pipe(Effect.scoped),
      );

      // Спека: IH, IM, IL созданы в этом порядке, и порядок по одному createdAt был бы обратным.
      it.effect.each(['', '?sort=priority'])('Разные priority: %j', (query) =>
        Effect.gen(function* () {
          const app = yield* acquireApp;
          const owner = yield* acquireUser('a@example.test');
          const wishlistId = yield* insertWishlist(owner.id, 'private');
          const low = yield* insertSortedItem(
            wishlistId,
            1,
            '2026-10-03T10:00:00.000Z',
          );
          const medium = yield* insertSortedItem(
            wishlistId,
            2,
            '2026-10-02T10:00:00.000Z',
          );
          const high = yield* insertSortedItem(
            wishlistId,
            3,
            '2026-10-01T10:00:00.000Z',
          );

          const response = yield* getPath(
            app,
            owner.cookie,
            `${itemsPath(wishlistId)}${query}`,
          );

          expect(response.status).toBe(200);
          expect(yield* listIds(response)).toEqual({
            ids: [high, medium, low],
            nextCursor: null,
          });
        }).pipe(Effect.scoped),
      );

      it.effect('Продолжение списка Items по курсору', () =>
        Effect.gen(function* () {
          const app = yield* acquireApp;
          const owner = yield* acquireUser('a@example.test');
          const wishlistId = yield* insertWishlist(owner.id, 'private');
          const low = yield* insertSortedItem(
            wishlistId,
            1,
            '2026-10-03T10:00:00.000Z',
          );
          const medium = yield* insertSortedItem(
            wishlistId,
            2,
            '2026-10-02T10:00:00.000Z',
          );
          const high = yield* insertSortedItem(
            wishlistId,
            3,
            '2026-10-01T10:00:00.000Z',
          );
          const path = `${itemsPath(wishlistId)}?limit=2`;

          const first = yield* listIds(yield* getPath(app, owner.cookie, path));
          expect(first.ids).toEqual([high, medium]);
          expect(first.nextCursor).toEqual(expect.any(String));

          const second = yield* listIds(
            yield* getPath(
              app,
              owner.cookie,
              `${path}&cursor=${first.nextCursor}`,
            ),
          );
          expect(second).toEqual({ ids: [low], nextCursor: null });
        }).pipe(Effect.scoped),
      );

      it.effect('Неизвестная сортировка списка Items', () =>
        Effect.gen(function* () {
          const app = yield* acquireApp;
          const owner = yield* acquireUser('a@example.test');
          const wishlistId = yield* insertWishlist(owner.id, 'private');

          const response = yield* getPath(
            app,
            owner.cookie,
            `${itemsPath(wishlistId)}?sort=priceAsc`,
          );

          expectProblem(response, 400);
          expect(yield* readJson(response)).toMatchObject({
            code: 'REQUEST_VALIDATION_FAILED',
            instance: itemsPath(wishlistId),
          });
        }).pipe(Effect.scoped),
      );
    });

    // Тесты `itemMissToHttp` в `wishlist-items.http-errors.ts`. Полная матрица отказов в задаче 6.4.
    describe('Перевод ошибок', () => {
      it.effect('POST в чужой Public Wishlist', () =>
        Effect.gen(function* () {
          const app = yield* acquireApp;
          const owner = yield* acquireUser('a@example.test');
          const visitor = yield* acquireUser('b@example.test');
          const wishlistId = yield* insertWishlist(owner.id, 'public');

          const response = yield* postItem(app, visitor.cookie, wishlistId, {
            ...titleOnlyBody,
            title: 'Book',
          });

          expectProblem(response, 403);
          expect(yield* readJson(response)).toStrictEqual({
            code: 'WISHLIST_FORBIDDEN',
            detail: 'You cannot modify this wishlist',
            status: 403,
            title: 'Wishlist forbidden',
            type: '/errors/wishlist-forbidden',
            id: wishlistId,
            instance: itemsPath(wishlistId),
          });
          expect(yield* selectItems).toHaveLength(0);
        }).pipe(Effect.scoped),
      );

      it.effect('GET Item чужого Private Wishlist', () =>
        Effect.gen(function* () {
          const app = yield* acquireApp;
          const owner = yield* acquireUser('a@example.test');
          const visitor = yield* acquireUser('b@example.test');
          const wishlistId = yield* insertWishlist(owner.id, 'private');
          const itemId = yield* insertFullItem(wishlistId);
          const path = `${itemsPath(wishlistId)}/${itemId}`;

          const response = yield* getPath(app, visitor.cookie, `${path}?x=1`);

          expectProblem(response, 404);
          expect(yield* readJson(response)).toStrictEqual({
            code: 'WISHLIST_NOT_FOUND',
            detail: 'The requested wishlist does not exist',
            status: 404,
            title: 'Wishlist not found',
            type: '/errors/wishlist-not-found',
            id: wishlistId,
            instance: path,
          });
        }).pipe(Effect.scoped),
      );

      it.effect('Посетитель читает отсутствующий Item', () =>
        Effect.gen(function* () {
          const app = yield* acquireApp;
          const owner = yield* acquireUser('a@example.test');
          const visitor = yield* acquireUser('b@example.test');
          const wishlistId = yield* insertWishlist(owner.id, 'public');
          const missingId = '00000000-0000-4000-8000-000000000abc';
          const path = `${itemsPath(wishlistId)}/${missingId}`;

          const response = yield* getPath(app, visitor.cookie, path);

          expectProblem(response, 404);
          expect(yield* readJson(response)).toStrictEqual({
            code: 'WISHLIST_ITEM_NOT_FOUND',
            detail: 'The requested wishlist item does not exist',
            status: 404,
            title: 'Wishlist item not found',
            type: '/errors/wishlist-item-not-found',
            id: missingId,
            instance: path,
          });
        }).pipe(Effect.scoped),
      );
    });
  },
);
