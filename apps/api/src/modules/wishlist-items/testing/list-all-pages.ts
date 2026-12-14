import { Effect, Option, Stream } from 'effect';

import type { UserId } from '#modules/users/schemas/user.schema.js';
import type {
  WishlistItemCursor,
  WishlistItemPageSort,
} from '#modules/wishlist-items/wishlist-items.sorts.js';
import type { WishlistId } from '#modules/wishlists/schemas/wishlist.schema.js';

import { WishlistItemRepository } from '#modules/wishlist-items/repository/wishlist-items.repository.js';

// Курсор следующей страницы несёт имя своего пресета, поэтому `sort` запроса берётся из него.
const pageOf = (
  sort: WishlistItemPageSort['sort'],
  limit: number,
  cursor: WishlistItemCursor | undefined,
): WishlistItemPageSort => {
  if (cursor === undefined) return { sort, limit };

  // Ветка на каждый пресет: только после сужения `cursor.sort` TypeScript видит, что курсор подходит к `sort`.
  switch (cursor.sort) {
    case 'priority':
      return { sort: 'priority', limit, cursor };
    case 'priceAsc':
      return { sort: 'priceAsc', limit, cursor };
    case 'priceDesc':
      return { sort: 'priceDesc', limit, cursor };
  }
};

/**
 * Все страницы `listReadable` одним потоком. `Stream.paginate` вызывает функцию с курсором предыдущей страницы: первый
 * вызов получает `undefined`, следующие получают `nextCursor`. Поток кончается, когда `nextCursor` равен `null`.
 * Элемент результата — целая страница, чтобы тест видел её размер.
 */
export const listAllPages = (
  viewer: { ownerId: UserId; wishlistId: WishlistId },
  sort: WishlistItemPageSort['sort'],
  limit: number,
) =>
  Effect.gen(function* () {
    const repository = yield* WishlistItemRepository;

    const pages = Stream.paginate(
      undefined as WishlistItemCursor | undefined,
      (cursor) =>
        repository
          .listReadable(
            viewer.ownerId,
            viewer.wishlistId,
            pageOf(sort, limit, cursor),
          )
          .pipe(
            Effect.map(
              ({ items, nextCursor }) =>
                [[items], Option.fromNullishOr(nextCursor)] as const,
            ),
          ),
    );

    return yield* Stream.runCollect(pages);
  });
