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
import type { WishlistItemsServiceShape } from '#modules/wishlist-items/service/wishlist-items.service.js';

import { DBLive } from '#infra/db/db.service.js';
import { TestDatabaseLive } from '#infra/db/test-database.layer.js';
import {
  DefectBoundaryMiddleware,
  DefectBoundaryMiddlewareLive,
} from '#infra/errors/defect-boundary.js';
import { OperationFailed } from '#infra/errors/operation-failed.js';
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
import { wishlistsGroup } from '#modules/wishlists/api/wishlists.api.js';
import { WishlistsHandlersLive } from '#modules/wishlists/handlers/wishlists.handlers.js';
import { WishlistsService } from '#modules/wishlists/service/wishlists.service.js';
import { WishlistsModuleLive } from '#modules/wishlists/wishlists.module.js';

const databaseLayer = DBLive.pipe(Layer.provideMerge(TestDatabaseLive));
const servicesLayer = Layer.mergeAll(
  AuthModuleLive,
  WishlistItemsModuleLive,
  WishlistsModuleLive,
).pipe(Layer.provideMerge(databaseLayer));

// Группа Wishlist нужна сценарию «Каскадное удаление Wishlist»: он удаляет Wishlist через HTTP.
const testApi = HttpApi.make('app')
  .add(wishlistItemsGroup)
  .add(wishlistsGroup)
  .middleware(RequestValidationMiddleware)
  .middleware(DefectBoundaryMiddleware);

interface TestApp {
  readonly dispose: () => Promise<void>;
  readonly handler: (request: Request) => Promise<Response>;
}

// `items` подменяет WishlistItemsService для технических отказов.
const acquireApp = (items?: WishlistItemsServiceShape) =>
  Effect.gen(function* () {
    const fiberContext = yield* Effect.context<
      AuthService | WishlistItemsService | WishlistsService
    >();
    const clock = yield* Clock.Clock;
    const testContext = Context.pick(
      AuthService,
      WishlistItemsService,
      WishlistsService,
    )(fiberContext).pipe(Context.add(Clock.Clock, clock));
    const services =
      items === undefined
        ? testContext
        : Context.add(testContext, WishlistItemsService, items);
    const config = ConfigProvider.fromUnknown({ MODE: 'test' }).pipe(
      ConfigProvider.layer,
    );
    const routes = HttpApiBuilder.layer(testApi).pipe(
      Layer.provide([
        Layer.mergeAll(WishlistItemsHandlersLive, WishlistsHandlersLive).pipe(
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

const PRICED_CREATED_AT = '2026-10-01T10:00:00.000Z';

// Цену и createdAt задаёт тест; priority у всех одна, чтобы порядок задавал только пресет цены.
const insertPricedItem = (
  wishlistId: string,
  price: { amount: string; currency: 'EUR' | 'RUB' | 'USD' } | null,
) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient;
    const [row] = yield* sql<{ id: string }>`
      INSERT INTO "public"."wishlist_items"
        ("wishlist_id", "title", "priority", "price_amount", "price_currency", "created_at")
      VALUES (${wishlistId}, 'Lamp', 2, ${price?.amount ?? null}, ${price?.currency ?? null}, ${PRICED_CREATED_AT})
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

const expectProblem = (response: Response, status: number) => {
  expect(response.status).toBe(status);
  expect(response.headers.get('content-type')).toContain(
    'application/problem+json',
  );
};

// Любой маршрут Items: тело и cookie необязательны.
const requestPath = (
  app: TestApp,
  method: 'DELETE' | 'GET' | 'POST' | 'PUT',
  path: string,
  cookie?: string,
  body?: unknown,
) =>
  send(
    app,
    new Request(`http://localhost${path}`, {
      method,
      headers: {
        ...(cookie === undefined ? {} : { cookie }),
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  );

const itemPath = (wishlistId: string, itemId: string) =>
  `${itemsPath(wishlistId)}/${itemId}`;

const minimalBody = {
  title: 'Book',
  sourceUrl: null,
  price: null,
  priority: 'medium',
  comment: null,
};

const hackedBody = { ...minimalBody, title: 'Hacked', priority: 'low' };
// Минимальное тело с пробелами вокруг title: ответ показывает trim.
const titleOnlyBody = { ...minimalBody, title: '  Book  ' };

const missingId = '00000000-0000-4000-8000-000000000abc';

const forbiddenBody = (wishlistId: string, instance: string) => ({
  code: 'WISHLIST_FORBIDDEN',
  detail: 'You cannot modify this wishlist',
  status: 403,
  title: 'Wishlist forbidden',
  type: '/errors/wishlist-forbidden',
  id: wishlistId,
  instance,
});

const wishlistNotFoundBody = (wishlistId: string, instance: string) => ({
  code: 'WISHLIST_NOT_FOUND',
  detail: 'The requested wishlist does not exist',
  status: 404,
  title: 'Wishlist not found',
  type: '/errors/wishlist-not-found',
  id: wishlistId,
  instance,
});

const itemNotFoundBody = (itemId: string, instance: string) => ({
  code: 'WISHLIST_ITEM_NOT_FOUND',
  detail: 'The requested wishlist item does not exist',
  status: 404,
  title: 'Wishlist item not found',
  type: '/errors/wishlist-item-not-found',
  id: itemId,
  instance,
});

// Wishlist и Item с заданным временем: сценарии времени сравнивают его до и после записи.
const past = '2026-01-01T00:00:00.000Z';

const insertWishlistAt = (ownerId: string, at: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient;
    const [row] = yield* sql<{ id: string }>`
      INSERT INTO "public"."wishlists" ("owner_id", "title", "created_at", "updated_at")
      VALUES (${ownerId}, 'Gifts', ${at}, ${at})
      RETURNING "id"
    `;

    return row?.id ?? (yield* Effect.die('INSERT did not return the id'));
  }).pipe(Effect.orDie);

const insertItemAt = (wishlistId: string, at: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient;
    const [row] = yield* sql<{ id: string }>`
      INSERT INTO "public"."wishlist_items"
        ("wishlist_id", "title", "priority", "created_at", "updated_at")
      VALUES (${wishlistId}, 'Book', 2, ${at}, ${at})
      RETURNING "id"
    `;

    return row?.id ?? (yield* Effect.die('INSERT did not return the id'));
  }).pipe(Effect.orDie);

const selectWishlists = SqlClient.pipe(
  Effect.flatMap(
    (sql) => sql`
      SELECT "id", "owner_id", "title", "description", "occasion_date", "visibility",
        "created_at", "updated_at"
      FROM "public"."wishlists"
      ORDER BY "created_at", "id"
    `,
  ),
  Effect.orDie,
);

const findItem = (itemId: string) =>
  Effect.gen(function* () {
    const rows = yield* selectItems;
    return rows.find(({ id }) => id === itemId);
  });

const invalidCookies = [
  { name: 'без cookie', cookie: undefined },
  { name: 'с повреждённой cookie', cookie: `${cookieSessionKey}=abc` },
  {
    name: 'с cookie неизвестной Session',
    cookie: `${cookieSessionKey}=${'A'.repeat(43)}`,
  },
] as const;

const expectInvalidSession = (response: Response, instance: string) =>
  Effect.gen(function* () {
    expectProblem(response, 401);
    expect(yield* readJson(response)).toMatchObject({
      code: 'AUTH_INVALID_SESSION',
      instance,
    });
  });

// Матрица спеки «Невалидное поле Item»: меняется одно поле, `undefined` убирает его из JSON.
const withField = (field: keyof typeof minimalBody, value: unknown) => ({
  ...minimalBody,
  [field]: value,
});
const withAmount = (amount: unknown) =>
  withField('price', { amount, currency: 'RUB' });
const withCurrency = (currency: unknown) =>
  withField('price', { amount: '10', currency });

const describeValue = (value: unknown) =>
  value === undefined
    ? 'отсутствие'
    : (JSON.stringify(value) ?? '').slice(0, 40);

const invalidRows = (
  name: string,
  values: ReadonlyArray<unknown>,
  make: (value: unknown) => unknown,
) =>
  values.map((value) => ({
    name: `${name}: ${describeValue(value)}`,
    body: make(value),
  }));

const invalidBodies = [
  ...invalidRows(
    'title',
    [undefined, null, 42, '', '   ', ` ${'a'.repeat(256)} `],
    (value) => withField('title', value),
  ),
  ...invalidRows(
    'sourceUrl',
    [
      undefined,
      42,
      'http://shop.example',
      'HTTPS://shop.example',
      'https:shop.example',
      'ftp://shop.example',
      'javascript:alert(1)',
      'https://',
      'shop.example',
      'https://user:pass@shop.example',
      `https://${'u'.repeat(2041)}`,
    ],
    (value) => withField('sourceUrl', value),
  ),
  ...invalidRows(
    'price',
    [
      undefined,
      42,
      '10',
      {},
      { amount: '10' },
      { currency: 'RUB' },
      { amount: '10', currency: 'RUB', extra: 1 },
    ],
    (value) => withField('price', value),
  ),
  ...invalidRows(
    'price.amount',
    [
      null,
      10,
      '0',
      '0.00',
      '-1',
      '1000000.01',
      '19.999',
      '1e3',
      '007',
      '.5',
      '19.',
      ' 19.99',
      '1 000',
      '19,99',
    ],
    withAmount,
  ),
  ...invalidRows('price.currency', [null, 42, 'rub', 'GBP'], withCurrency),
  ...invalidRows(
    'priority',
    [undefined, null, 42, 'MEDIUM', 'urgent'],
    (value) => withField('priority', value),
  ),
  ...invalidRows('comment', [undefined, 42, ` ${'a'.repeat(1001)} `], (value) =>
    withField('comment', value),
  ),
];

// Подменённый service для технических отказов: лишний вызов роняет тест.
const unexpected = (name: string) => () =>
  Effect.die(new Error(`Unexpected call: ${name}`));

const stubService = (
  overrides: Partial<WishlistItemsServiceShape>,
): WishlistItemsServiceShape => ({
  create: unexpected('create'),
  getReadable: unexpected('getReadable'),
  listReadable: unexpected('listReadable'),
  update: unexpected('update'),
  delete: unexpected('delete'),
  ...overrides,
});

const secret = 'connection refused at 10.0.0.5';

const unavailable = (operation: string) =>
  Effect.fail(
    new OperationFailed({
      reason: 'unavailable',
      source: 'wishlistItemsRepository',
      operation,
      cause: secret,
    }),
  );

layer(servicesLayer, { timeout: '60 seconds', excludeTestServices: true })(
  'WishlistItems HTTP',
  (it) => {
    describe('create', () => {
      it.effect('Item только с title', () =>
        Effect.gen(function* () {
          const app = yield* acquireApp();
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
          const app = yield* acquireApp();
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
          const app = yield* acquireApp();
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
          const app = yield* acquireApp();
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
          const app = yield* acquireApp();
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
          const app = yield* acquireApp();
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
          const app = yield* acquireApp();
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
          const app = yield* acquireApp();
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
          expect(ids).toHaveLength(2);
          expect(ids).toEqual(expect.arrayContaining([first, second]));
        }).pipe(Effect.scoped),
      );

      // Спека: IH, IM, IL созданы в этом порядке, и порядок по одному createdAt был бы обратным.
      it.effect.each(['', '?sort=priority'])('Разные priority: %j', (query) =>
        Effect.gen(function* () {
          const app = yield* acquireApp();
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
          const app = yield* acquireApp();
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
          const app = yield* acquireApp();
          const owner = yield* acquireUser('a@example.test');
          const wishlistId = yield* insertWishlist(owner.id, 'private');

          const response = yield* getPath(
            app,
            owner.cookie,
            `${itemsPath(wishlistId)}?sort=title`,
          );

          expectProblem(response, 400);
          expect(yield* readJson(response)).toMatchObject({
            code: 'REQUEST_VALIDATION_FAILED',
            instance: itemsPath(wishlistId),
          });
        }).pipe(Effect.scoped),
      );

      // Спека «Все группы по возрастанию» и «Все группы по убыванию»: порядок по одной сумме дал бы E, U, R2, R1.
      it.effect.each([
        { sort: 'priceAsc', order: ['r2', 'r1', 'e', 'u', 'n'] },
        { sort: 'priceDesc', order: ['r1', 'r2', 'e', 'u', 'n'] },
      ] as const)('Все группы: $sort', ({ order, sort }) =>
        Effect.gen(function* () {
          const app = yield* acquireApp();
          const owner = yield* acquireUser('a@example.test');
          const wishlistId = yield* insertWishlist(owner.id, 'private');
          const ids = {
            r1: yield* insertPricedItem(wishlistId, {
              amount: '1000.00',
              currency: 'RUB',
            }),
            r2: yield* insertPricedItem(wishlistId, {
              amount: '500.00',
              currency: 'RUB',
            }),
            e: yield* insertPricedItem(wishlistId, {
              amount: '20.00',
              currency: 'EUR',
            }),
            u: yield* insertPricedItem(wishlistId, {
              amount: '30.00',
              currency: 'USD',
            }),
            n: yield* insertPricedItem(wishlistId, null),
          };

          const response = yield* getPath(
            app,
            owner.cookie,
            `${itemsPath(wishlistId)}?sort=${sort}`,
          );

          expect(response.status).toBe(200);
          expect(yield* listIds(response)).toEqual({
            ids: order.map((name) => ids[name]),
            nextCursor: null,
          });
        }).pipe(Effect.scoped),
      );

      // Спека «Подделанная цена в курсоре»: сумма "abc" без проверки Schema дошла бы до cast($n as numeric) и дала 500.
      it.effect.each([
        { amount: 'abc', currency: 'RUB' },
        { amount: '0', currency: 'RUB' },
        { amount: '1000000.01', currency: 'RUB' },
        { amount: '1.999', currency: 'RUB' },
        { amount: '10.00', currency: 'GBP' },
        { amount: '10.00' },
      ])('Подделанная цена в курсоре: %o', (price) =>
        Effect.gen(function* () {
          const app = yield* acquireApp();
          const owner = yield* acquireUser('a@example.test');
          const wishlistId = yield* insertWishlist(owner.id, 'private');
          const cursor = Buffer.from(
            JSON.stringify({
              sort: 'priceAsc',
              price,
              createdAt: PRICED_CREATED_AT,
              id: '3f8c2a4e-1b7d-4c9a-8e2f-5a6b7c8d9e0f',
            }),
          ).toString('base64url');

          const response = yield* getPath(
            app,
            owner.cookie,
            `${itemsPath(wishlistId)}?sort=priceAsc&cursor=${cursor}`,
          );

          expectProblem(response, 400);
          expect(yield* readJson(response)).toMatchObject({
            code: 'REQUEST_VALIDATION_FAILED',
            instance: itemsPath(wishlistId),
            errors: expect.arrayContaining([
              expect.objectContaining({ location: 'query' }),
            ]),
          });
        }).pipe(Effect.scoped),
      );

      // Спека «Курсор priority с сортировкой по цене».
      it.effect('Курсор priority с сортировкой по цене', () =>
        Effect.gen(function* () {
          const app = yield* acquireApp();
          const owner = yield* acquireUser('a@example.test');
          const wishlistId = yield* insertWishlist(owner.id, 'private');
          yield* insertPricedItem(wishlistId, null);
          yield* insertPricedItem(wishlistId, null);
          const first = yield* listIds(
            yield* getPath(
              app,
              owner.cookie,
              `${itemsPath(wishlistId)}?limit=1`,
            ),
          );
          expect(first.nextCursor).toEqual(expect.any(String));

          const response = yield* getPath(
            app,
            owner.cookie,
            `${itemsPath(wishlistId)}?sort=priceAsc&cursor=${first.nextCursor}`,
          );

          expectProblem(response, 400);
          expect(yield* readJson(response)).toMatchObject({
            code: 'REQUEST_VALIDATION_FAILED',
            errors: expect.arrayContaining([
              expect.objectContaining({ location: 'query', path: ['cursor'] }),
            ]),
          });
        }).pipe(Effect.scoped),
      );
    });

    describe('update', () => {
      it.effect('Владелец меняет все поля Item', () =>
        Effect.gen(function* () {
          const app = yield* acquireApp();
          const owner = yield* acquireUser('a@example.test');
          const wishlistId = yield* insertWishlist(owner.id, 'private');
          const itemI = yield* insertItemAt(wishlistId, past);
          const itemJ = yield* insertFullItem(wishlistId);
          const jBefore = yield* findItem(itemJ);

          const response = yield* requestPath(
            app,
            'PUT',
            itemPath(wishlistId, itemI),
            owner.cookie,
            {
              title: '  Lamp  ',
              sourceUrl: 'https://shop.example/lamp',
              price: { amount: '10', currency: 'EUR' },
              priority: 'high',
              comment: 'white',
            },
          );

          expect(response.status).toBe(200);
          const row = yield* findItem(itemI);
          expect(row).toMatchObject({
            id: itemI,
            wishlistId,
            createdAt: new Date(past),
            title: 'Lamp',
            sourceUrl: 'https://shop.example/lamp',
            priceAmount: '10.00',
            priceCurrency: 'EUR',
            priority: 3,
            comment: 'white',
          });
          expect(yield* readJson(response)).toStrictEqual({
            id: itemI,
            wishlistId,
            title: 'Lamp',
            sourceUrl: 'https://shop.example/lamp',
            price: { amount: '10.00', currency: 'EUR' },
            priority: 'high',
            comment: 'white',
            createdAt: past,
            updatedAt: row?.updatedAt.toISOString(),
          });
          expect(yield* findItem(itemJ)).toEqual(jBefore);
        }).pipe(Effect.scoped),
      );

      it.effect('Сброс цены', () =>
        Effect.gen(function* () {
          const app = yield* acquireApp();
          const owner = yield* acquireUser('a@example.test');
          const wishlistId = yield* insertWishlist(owner.id, 'private');
          const itemId = yield* insertFullItem(wishlistId);

          const response = yield* requestPath(
            app,
            'PUT',
            itemPath(wishlistId, itemId),
            owner.cookie,
            { ...minimalBody, title: 'Lamp' },
          );

          expect(response.status).toBe(200);
          expect(yield* readJson(response)).toMatchObject({ price: null });
          expect(yield* findItem(itemId)).toMatchObject({
            priceAmount: null,
            priceCurrency: null,
          });
        }).pipe(Effect.scoped),
      );

      it.effect('updatedAt Item сдвигается, createdAt нет', () =>
        Effect.gen(function* () {
          const app = yield* acquireApp();
          const owner = yield* acquireUser('a@example.test');
          const wishlistId = yield* insertWishlist(owner.id, 'private');
          const itemId = yield* insertItemAt(wishlistId, past);

          const response = yield* requestPath(
            app,
            'PUT',
            itemPath(wishlistId, itemId),
            owner.cookie,
            { ...minimalBody, title: 'Lamp' },
          );

          expect(response.status).toBe(200);
          const row = yield* findItem(itemId);
          expect(row?.createdAt).toEqual(new Date(past));
          expect(row?.updatedAt.getTime()).toBeGreaterThan(
            new Date(past).getTime(),
          );
        }).pipe(Effect.scoped),
      );

      it.effect.each(['POST', 'PUT', 'DELETE'] as const)(
        'updatedAt Wishlist после записи Item: %s',
        (method) =>
          Effect.gen(function* () {
            const app = yield* acquireApp();
            const owner = yield* acquireUser('a@example.test');
            const wishlistId = yield* insertWishlistAt(owner.id, past);
            const itemId = yield* insertItemAt(wishlistId, past);
            const before = yield* selectWishlists;

            const path =
              method === 'POST'
                ? itemsPath(wishlistId)
                : itemPath(wishlistId, itemId);
            const body = method === 'DELETE' ? undefined : minimalBody;

            const response = yield* requestPath(
              app,
              method,
              path,
              owner.cookie,
              body,
            );

            expect(response.ok).toBe(true);
            expect(yield* selectWishlists).toEqual(before);
          }).pipe(Effect.scoped),
      );
    });

    describe('delete', () => {
      it.effect('Владелец удаляет Item', () =>
        Effect.gen(function* () {
          const app = yield* acquireApp();
          const owner = yield* acquireUser('a@example.test');
          const other = yield* acquireUser('b@example.test');
          const wishlistW = yield* insertWishlist(owner.id, 'private');
          const wishlistU = yield* insertWishlist(other.id, 'private');
          const itemI = yield* insertFullItem(wishlistW);
          yield* insertFullItem(wishlistW);
          yield* insertFullItem(wishlistU);
          const before = yield* selectItems;

          const response = yield* requestPath(
            app,
            'DELETE',
            itemPath(wishlistW, itemI),
            owner.cookie,
          );

          expect(response.status).toBe(204);
          expect(yield* Effect.promise(() => response.text())).toBe('');
          expect(yield* selectItems).toEqual(
            before.filter(({ id }) => id !== itemI),
          );
        }).pipe(Effect.scoped),
      );

      it.effect('Повторный DELETE Item владельца', () =>
        Effect.gen(function* () {
          const app = yield* acquireApp();
          const owner = yield* acquireUser('a@example.test');
          const wishlistId = yield* insertWishlist(owner.id, 'private');
          const itemId = yield* insertFullItem(wishlistId);
          const path = itemPath(wishlistId, itemId);
          const first = yield* requestPath(app, 'DELETE', path, owner.cookie);
          expect(first.status).toBe(204);

          const second = yield* requestPath(app, 'DELETE', path, owner.cookie);

          expectProblem(second, 404);
          expect(yield* readJson(second)).toStrictEqual(
            itemNotFoundBody(itemId, path),
          );
        }).pipe(Effect.scoped),
      );

      it.effect('Каскадное удаление Wishlist', () =>
        Effect.gen(function* () {
          const app = yield* acquireApp();
          const owner = yield* acquireUser('a@example.test');
          const wishlistW = yield* insertWishlist(owner.id, 'private');
          const wishlistV = yield* insertWishlist(owner.id, 'private');
          yield* insertFullItem(wishlistW);
          yield* insertFullItem(wishlistW);
          yield* insertFullItem(wishlistV);
          const before = yield* selectItems;

          const response = yield* requestPath(
            app,
            'DELETE',
            `/api/wishlists/${wishlistW}`,
            owner.cookie,
          );

          expect(response.status).toBe(204);
          expect(yield* selectItems).toEqual(
            before.filter((row) => row.wishlistId === wishlistV),
          );
        }).pipe(Effect.scoped),
      );
    });

    describe('Отказы', () => {
      it.effect.each(['PUT', 'DELETE'] as const)(
        'PUT и DELETE Item чужого Public Wishlist: %s',
        (method) =>
          Effect.gen(function* () {
            const app = yield* acquireApp();
            const owner = yield* acquireUser('a@example.test');
            const visitor = yield* acquireUser('b@example.test');
            const wishlistId = yield* insertWishlist(owner.id, 'public');
            const itemId = yield* insertFullItem(wishlistId);
            const path = itemPath(wishlistId, itemId);
            const before = yield* selectItems;

            const response = yield* requestPath(
              app,
              method,
              path,
              visitor.cookie,
              method === 'PUT' ? hackedBody : undefined,
            );

            expectProblem(response, 403);
            expect(yield* readJson(response)).toStrictEqual(
              forbiddenBody(wishlistId, path),
            );
            expect(yield* selectItems).toEqual(before);
          }).pipe(Effect.scoped),
      );

      it.effect('Запись в чужой Public Wishlist с отсутствующим Item', () =>
        Effect.gen(function* () {
          const app = yield* acquireApp();
          const owner = yield* acquireUser('a@example.test');
          const visitor = yield* acquireUser('b@example.test');
          const wishlistId = yield* insertWishlist(owner.id, 'public');
          const path = itemPath(wishlistId, missingId);

          const response = yield* requestPath(
            app,
            'DELETE',
            path,
            visitor.cookie,
          );

          expectProblem(response, 403);
          expect(yield* readJson(response)).toStrictEqual(
            forbiddenBody(wishlistId, path),
          );
        }).pipe(Effect.scoped),
      );

      const itemRoutes = [
        { method: 'GET', item: false },
        { method: 'POST', item: false },
        { method: 'GET', item: true },
        { method: 'PUT', item: true },
        { method: 'DELETE', item: true },
      ] as const;

      it.effect.each(itemRoutes)(
        'Маршруты Items чужого Private Wishlist: $method, item $item',
        ({ method, item }) =>
          Effect.gen(function* () {
            const app = yield* acquireApp();
            const owner = yield* acquireUser('a@example.test');
            const visitor = yield* acquireUser('b@example.test');
            const wishlistId = yield* insertWishlist(owner.id, 'private');
            const itemId = yield* insertFullItem(wishlistId);
            const path = item
              ? itemPath(wishlistId, itemId)
              : itemsPath(wishlistId);
            const before = yield* selectItems;

            const response = yield* requestPath(
              app,
              method,
              path,
              visitor.cookie,
              method === 'POST' || method === 'PUT' ? hackedBody : undefined,
            );

            expectProblem(response, 404);
            expect(yield* readJson(response)).toStrictEqual(
              wishlistNotFoundBody(wishlistId, path),
            );
            expect(yield* selectItems).toEqual(before);
          }).pipe(Effect.scoped),
      );

      it.effect('Одинаковое тело 404 для одного Wishlist', () =>
        Effect.gen(function* () {
          const sql = yield* SqlClient;
          const app = yield* acquireApp();
          const owner = yield* acquireUser('a@example.test');
          const visitor = yield* acquireUser('b@example.test');
          const wishlistId = yield* insertWishlist(owner.id, 'private');
          const path = itemsPath(wishlistId);
          const hidden = yield* getPath(app, visitor.cookie, path);
          expectProblem(hidden, 404);
          const hiddenBody = yield* readJson(hidden);

          yield* sql`DELETE FROM "public"."wishlists" WHERE "id" = ${wishlistId}`;
          const missing = yield* getPath(app, visitor.cookie, path);

          expectProblem(missing, 404);
          expect(yield* readJson(missing)).toStrictEqual(hiddenBody);
        }).pipe(Effect.scoped),
      );

      it.effect.each(['GET', 'PUT', 'DELETE'] as const)(
        'Item другого Wishlist: %s',
        (method) =>
          Effect.gen(function* () {
            const app = yield* acquireApp();
            const owner = yield* acquireUser('a@example.test');
            const wishlistW = yield* insertWishlist(owner.id, 'private');
            const wishlistV = yield* insertWishlist(owner.id, 'private');
            const itemJ = yield* insertFullItem(wishlistV);
            const path = itemPath(wishlistW, itemJ);
            const before = yield* selectItems;

            const response = yield* requestPath(
              app,
              method,
              path,
              owner.cookie,
              method === 'PUT' ? { ...minimalBody, title: 'Lamp' } : undefined,
            );

            expectProblem(response, 404);
            expect(yield* readJson(response)).toStrictEqual(
              itemNotFoundBody(itemJ, path),
            );
            expect(yield* selectItems).toEqual(before);
          }).pipe(Effect.scoped),
      );

      it.effect.each([
        {
          name: 'wishlistId',
          path: () => '/api/wishlists/not-a-uuid/items',
          method: 'GET',
        },
        {
          name: 'itemId',
          path: (wishlistId: string) => itemPath(wishlistId, 'not-a-uuid'),
          method: 'DELETE',
        },
      ] as const)('Невалидный UUID в пути Items: $name', ({ path, method }) =>
        Effect.gen(function* () {
          const app = yield* acquireApp();
          const owner = yield* acquireUser('a@example.test');
          const wishlistId = yield* insertWishlist(owner.id, 'private');
          yield* insertFullItem(wishlistId);
          const target = path(wishlistId);

          const response = yield* requestPath(
            app,
            method,
            target,
            owner.cookie,
          );

          expectProblem(response, 400);
          expect(yield* readJson(response)).toMatchObject({
            code: 'REQUEST_VALIDATION_FAILED',
            instance: target,
          });
        }).pipe(Effect.scoped),
      );

      // POST и PUT одного тела в одном тесте: каждый тест платит за signup.
      it.effect.each(invalidBodies)('Невалидное поле Item: $name', ({ body }) =>
        Effect.gen(function* () {
          const app = yield* acquireApp();
          const owner = yield* acquireUser('a@example.test');
          const wishlistId = yield* insertWishlist(owner.id, 'private');
          const itemId = yield* insertFullItem(wishlistId);
          const before = yield* selectItems;

          const post = yield* postItem(app, owner.cookie, wishlistId, body);
          const put = yield* requestPath(
            app,
            'PUT',
            itemPath(wishlistId, itemId),
            owner.cookie,
            body,
          );

          for (const response of [post, put]) {
            expectProblem(response, 400);
            expect(yield* readJson(response)).toMatchObject({
              code: 'REQUEST_VALIDATION_FAILED',
            });
          }
          expect(yield* selectItems).toEqual(before);
        }).pipe(Effect.scoped),
      );

      it.effect.each(['wishlistId', 'id', 'createdAt', 'updatedAt', 'extra'])(
        'Клиент передаёт серверные поля Item: %s',
        (field) =>
          Effect.gen(function* () {
            const app = yield* acquireApp();
            const owner = yield* acquireUser('a@example.test');
            const wishlistW = yield* insertWishlist(owner.id, 'private');
            const wishlistV = yield* insertWishlist(owner.id, 'private');
            const itemId = yield* insertFullItem(wishlistW);
            const values: Record<string, string> = {
              wishlistId: wishlistV,
              id: missingId,
              createdAt: past,
              updatedAt: past,
              extra: 'x',
            };
            const body = { ...minimalBody, [field]: values[field] };
            const before = yield* selectItems;

            const post = yield* postItem(app, owner.cookie, wishlistW, body);
            const put = yield* requestPath(
              app,
              'PUT',
              itemPath(wishlistW, itemId),
              owner.cookie,
              body,
            );

            for (const response of [post, put]) {
              expectProblem(response, 400);
              expect(yield* readJson(response)).toMatchObject({
                code: 'REQUEST_VALIDATION_FAILED',
              });
            }
            expect(yield* selectItems).toEqual(before);
          }).pipe(Effect.scoped),
      );

      it.effect.each(invalidCookies)(
        'Маршруты Items без действующей Session: $name',
        ({ cookie }) =>
          Effect.gen(function* () {
            const app = yield* acquireApp();
            const owner = yield* acquireUser('a@example.test');
            const wishlistId = yield* insertWishlist(owner.id, 'public');
            const itemId = yield* insertFullItem(wishlistId);
            const before = yield* selectItems;

            const list = yield* requestPath(
              app,
              'GET',
              `${itemsPath(wishlistId)}?source=test`,
              cookie,
            );
            const remove = yield* requestPath(
              app,
              'DELETE',
              `${itemPath(wishlistId, itemId)}?source=test`,
              cookie,
            );

            yield* expectInvalidSession(list, itemsPath(wishlistId));
            yield* expectInvalidSession(remove, itemPath(wishlistId, itemId));
            expect(yield* selectItems).toEqual(before);
          }).pipe(Effect.scoped),
      );

      // CHECK expires_at > created_at не даёт сдвинуть один срок, поэтому в прошлое уходят оба timestamp.
      it.effect.each(itemRoutes)(
        'Маршруты Items с истекшей Session: $method, item $item',
        ({ method, item }) =>
          Effect.gen(function* () {
            const sql = yield* SqlClient;
            const app = yield* acquireApp();
            const owner = yield* acquireUser('a@example.test');
            const wishlistId = yield* insertWishlist(owner.id, 'private');
            const itemId = yield* insertFullItem(wishlistId);
            const before = yield* selectItems;
            yield* sql`
            UPDATE "public"."sessions"
            SET "created_at" = now() - interval '2 days',
              "expires_at" = now() - interval '1 day'
            WHERE "user_id" = ${owner.id}
          `;

            const path = item
              ? itemPath(wishlistId, itemId)
              : itemsPath(wishlistId);

            const response = yield* requestPath(
              app,
              method,
              `${path}?source=test`,
              owner.cookie,
              method === 'POST' || method === 'PUT' ? hackedBody : undefined,
            );

            yield* expectInvalidSession(response, path);
            expect(yield* selectItems).toEqual(before);
          }).pipe(Effect.scoped),
      );

      it.effect('Временный отказ создания Item', () =>
        Effect.gen(function* () {
          const owner = yield* acquireUser('a@example.test');
          const wishlistId = yield* insertWishlist(owner.id, 'private');
          const app = yield* acquireApp(
            stubService({ create: () => unavailable('create') }),
          );

          const response = yield* postItem(
            app,
            owner.cookie,
            wishlistId,
            minimalBody,
          );

          expectProblem(response, 503);
          const body = yield* readJson(response);
          expect(body).toMatchObject({
            code: 'SERVICE_UNAVAILABLE',
            instance: itemsPath(wishlistId),
          });
          expect(JSON.stringify(body)).not.toContain(secret);
        }).pipe(Effect.scoped),
      );

      it.effect('Временный отказ списка Items', () =>
        Effect.gen(function* () {
          const owner = yield* acquireUser('a@example.test');
          const wishlistId = yield* insertWishlist(owner.id, 'private');
          const app = yield* acquireApp(
            stubService({ listReadable: () => unavailable('listReadable') }),
          );

          const response = yield* getPath(
            app,
            owner.cookie,
            itemsPath(wishlistId),
          );

          expectProblem(response, 503);
          const body = yield* readJson(response);
          expect(body).toMatchObject({
            code: 'SERVICE_UNAVAILABLE',
            instance: itemsPath(wishlistId),
          });
          expect(JSON.stringify(body)).not.toContain(secret);
        }).pipe(Effect.scoped),
      );
    });

    // Перевод доменных ошибок в HTTP-ошибки: `itemMissToHttp` в `wishlist-items.http-errors.ts`.
    describe('Перевод ошибок', () => {
      it.effect('POST в чужой Public Wishlist', () =>
        Effect.gen(function* () {
          const app = yield* acquireApp();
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
          const app = yield* acquireApp();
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
          const app = yield* acquireApp();
          const owner = yield* acquireUser('a@example.test');
          const visitor = yield* acquireUser('b@example.test');
          const wishlistId = yield* insertWishlist(owner.id, 'public');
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
