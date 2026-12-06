import { Context, Effect, Layer, Option, Schema } from 'effect';

import type { OperationFailed } from '#infra/errors/operation-failed.js';
import type { PageCursor } from '#infra/pagination/keyset.js';
import type { UserId } from '#modules/users/schemas/user.schema.js';
import type { WishlistItemBody } from '#modules/wishlist-items/schemas/wishlist-item-body.schema.js';
import type {
  WishlistItem,
  WishlistItemId,
} from '#modules/wishlist-items/schemas/wishlist-item.schema.js';
import type {
  WishlistItemCursor,
  WishlistItemPageSort,
  WishlistItemSort,
} from '#modules/wishlist-items/wishlist-items.sorts.js';
import type { WishlistId } from '#modules/wishlists/schemas/wishlist.schema.js';
import type { WithCursor } from '#modules/wishlists/wishlists.sorts.js';

import { DB } from '#infra/db/db.service.js';
import {
  invalidRecordFailed,
  sqlOperationFailed,
} from '#infra/db/repository-failure.js';
import { prepareKeyset } from '#infra/pagination/keyset.js';
import { WishlistItemsOperations } from '#modules/wishlist-items/schemas/wishlist-item-operations.schema.js';
import {
  priceToColumns,
  WishlistItemFromRowSchema,
  WishlistItemPriorityFromSmallintSchema,
} from '#modules/wishlist-items/schemas/wishlist-item.schema.js';
import { wishlistItemsSort } from '#modules/wishlist-items/wishlist-items.sorts.js';

const source = 'wishlistItemsRepository';

const mapRepoError = (operation: WishlistItemsOperations) =>
  sqlOperationFailed(source, operation);

const decodeRow = (row: unknown, operation: WishlistItemsOperations) =>
  Schema.decodeUnknownEffect(WishlistItemFromRowSchema)(row).pipe(
    Effect.mapError(invalidRecordFailed(source, operation)),
  );

const getSomeOrNone = (row: unknown, operation: WishlistItemsOperations) =>
  Option.match(Option.fromUndefinedOr(row), {
    onNone: () => Effect.succeedNone,
    onSome: (some) => decodeRow(some, operation).pipe(Effect.asSome),
  });

export const toItemColumns = ({
  title,
  sourceUrl,
  price,
  priority,
  comment,
}: WishlistItemBody) => ({
  title,
  sourceUrl,
  priority: Schema.encodeSync(WishlistItemPriorityFromSmallintSchema)(priority),
  comment,
  ...priceToColumns(price),
});

interface WishlistItemsRepositoryShape {
  readonly create: (
    viewerId: UserId,
    wishlistId: WishlistId,
    input: WishlistItemBody,
  ) => Effect.Effect<Option.Option<WishlistItem>, OperationFailed>;
  readonly update: (
    viewerId: UserId,
    wishlistId: WishlistId,
    itemId: WishlistItemId,
    input: WishlistItemBody,
  ) => Effect.Effect<Option.Option<WishlistItem>, OperationFailed>;
  readonly deleteOwn: (
    viewerId: UserId,
    wishlistId: WishlistId,
    itemId: WishlistItemId,
  ) => Effect.Effect<boolean, OperationFailed>;
  readonly getReadable: (
    viewerId: UserId,
    wishlistId: WishlistId,
    itemId: WishlistItemId,
  ) => Effect.Effect<Option.Option<WishlistItem>, OperationFailed>;
  readonly listReadable: (
    viewerId: UserId,
    wishlistId: WishlistId,
    page: WishlistItemPageSort,
  ) => Effect.Effect<
    WithCursor<WishlistItem, WishlistItemCursor | null>,
    OperationFailed
  >;
}

export class WishlistItemRepository extends Context.Service<
  WishlistItemRepository,
  WishlistItemsRepositoryShape
>()('app/WishlistItemRepository') {}

export const WishlistItemRepositoryLive = Layer.effect(
  WishlistItemRepository,
  Effect.gen(function* () {
    const db = yield* DB;

    const create: WishlistItemsRepositoryShape['create'] = (
      viewerId,
      wishlistId,
      input,
    ) =>
      Effect.gen(function* () {
        const {
          comment,
          priority,
          sourceUrl,
          title,
          priceAmount,
          priceCurrency,
        } = toItemColumns(input);

        const [row] = yield* db
          .insertInto('wishlistItems')
          .columns([
            'wishlistId',
            'title',
            'sourceUrl',
            'priceAmount',
            'priceCurrency',
            'priority',
            'comment',
          ])
          .expression((qb) =>
            qb
              .selectFrom('wishlists')
              .select((eb) => [
                eb.ref('wishlists.id').as('wishlistId'),
                eb.val(title).as('title'),
                eb.val(sourceUrl).as('sourceUrl'),
                eb.val(priceAmount).as('priceAmount'),
                eb.val(priceCurrency).as('priceCurrency'),
                eb.val(priority).as('priority'),
                eb.val(comment).as('comment'),
              ])
              .where('wishlists.id', '=', wishlistId)
              .where('wishlists.ownerId', '=', viewerId),
          )
          .returningAll()
          .pipe(Effect.mapError(mapRepoError(WishlistItemsOperations.create)));

        return yield* getSomeOrNone(row, WishlistItemsOperations.create);
      });

    const getReadable: WishlistItemsRepositoryShape['getReadable'] = (
      viewerId,
      wishlistId,
      itemId,
    ) =>
      Effect.gen(function* () {
        const [row] = yield* db
          .selectFrom('wishlistItems')
          .innerJoin('wishlists', 'wishlists.id', 'wishlistItems.wishlistId')
          .where('wishlistItems.wishlistId', '=', wishlistId)
          .where('wishlistItems.id', '=', itemId)
          .where((eb) =>
            eb.or([
              eb('wishlists.ownerId', '=', viewerId),
              eb('wishlists.visibility', '=', 'public'),
            ]),
          )
          .selectAll('wishlistItems')
          .pipe(
            Effect.mapError(mapRepoError(WishlistItemsOperations.getReadable)),
          );

        return yield* getSomeOrNone(row, WishlistItemsOperations.getReadable);
      });

    // Запрос общий для всех пресетов: меняются только ORDER BY и условие курсора, которые добавляет `keyset.apply`.
    const listPage = <Cursor>(
      viewerId: UserId,
      wishlistId: WishlistId,
      sort: WishlistItemSort<Cursor>,
      page: PageCursor<Cursor>,
    ) =>
      Effect.gen(function* () {
        const keyset = yield* prepareKeyset(sort, page);

        const rows = yield* db
          .selectFrom('wishlistItems')
          .innerJoin('wishlists', 'wishlists.id', 'wishlistItems.wishlistId')
          .where('wishlistItems.wishlistId', '=', wishlistId)
          .where((eb) =>
            eb.or([
              eb('wishlists.ownerId', '=', viewerId),
              eb('wishlists.visibility', '=', 'public'),
            ]),
          )
          .selectAll('wishlistItems')
          .$call(keyset.apply)
          .pipe(
            Effect.mapError(mapRepoError(WishlistItemsOperations.listReadable)),
          );

        const { items, nextCursor } = keyset.toPage(rows);
        const decoded = yield* Effect.forEach(items, (row) =>
          decodeRow(row, WishlistItemsOperations.listReadable),
        );

        return { items: decoded, nextCursor };
      });

    const listReadable: WishlistItemsRepositoryShape['listReadable'] = (
      viewerId,
      wishlistId,
      page,
    ) =>
      Effect.gen(function* () {
        if (page.sort === 'priceAsc') {
          return yield* listPage(
            viewerId,
            wishlistId,
            wishlistItemsSort.priceAsc,
            page,
          );
        }

        if (page.sort === 'priceDesc') {
          return yield* listPage(
            viewerId,
            wishlistId,
            wishlistItemsSort.priceDesc,
            page,
          );
        }

        return yield* listPage(
          viewerId,
          wishlistId,
          wishlistItemsSort.priority,
          page,
        );
      });

    const update: WishlistItemsRepositoryShape['update'] = (
      viewerId,
      wishlistId,
      itemId,
      input,
    ) =>
      Effect.gen(function* () {
        const {
          comment,
          priceAmount,
          priceCurrency,
          priority,
          sourceUrl,
          title,
        } = toItemColumns(input);

        const [row] = yield* db
          .updateTable('wishlistItems')
          .set({
            comment,
            priceAmount,
            priceCurrency,
            priority,
            sourceUrl,
            title,
          })
          .where('wishlistItems.id', '=', itemId)
          .where('wishlistItems.wishlistId', '=', wishlistId)
          .where((eb) =>
            eb.exists(
              eb
                .selectFrom('wishlists')
                .where('wishlists.ownerId', '=', viewerId)
                .where('wishlists.id', '=', wishlistId),
            ),
          )
          .returningAll()
          .pipe(Effect.mapError(mapRepoError(WishlistItemsOperations.update)));

        return yield* getSomeOrNone(row, WishlistItemsOperations.update);
      });

    const deleteOwn: WishlistItemsRepositoryShape['deleteOwn'] = (
      viewerId,
      wishlistId,
      itemId,
    ) =>
      db
        .deleteFrom('wishlistItems')
        .where('wishlistItems.id', '=', itemId)
        .where('wishlistItems.wishlistId', '=', wishlistId)
        .where((eb) =>
          eb.exists(
            eb
              .selectFrom('wishlists')
              .where('wishlists.ownerId', '=', viewerId)
              .where('wishlists.id', '=', wishlistId),
          ),
        )
        .returning('wishlistItems.id')
        .pipe(
          Effect.mapError(mapRepoError(WishlistItemsOperations.delete)),
          Effect.map((rows) => !!rows.length),
        );

    return { create, getReadable, listReadable, update, deleteOwn };
  }),
);
