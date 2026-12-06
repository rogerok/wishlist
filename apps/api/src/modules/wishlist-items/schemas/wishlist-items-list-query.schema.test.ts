import { Schema } from 'effect';

import { WishlistItemCursorCodec } from '#modules/wishlist-items/schemas/wishlist-items-list-query.schema.js';

const decode = Schema.decodeUnknownResult(WishlistItemCursorCodec);

const cursorOf = (priority: number) =>
  Buffer.from(
    JSON.stringify({
      sort: 'priority',
      priority,
      createdAt: '2026-10-01T10:00:00.123Z',
      id: '3f8c2a4e-1b7d-4c9a-8e2f-5a6b7c8d9e0f',
    }),
  ).toString('base64url');

// Границы priority в курсоре берутся из smallintByPriority: 1 у low, 3 у high.
describe('WishlistItemCursorCodec', () => {
  it.each([1, 2, 3])('принимает priority %i из колонки', (priority) => {
    expect(decode(cursorOf(priority))).toBeResultSuccess({
      sort: 'priority',
      priority,
      createdAt: new Date('2026-10-01T10:00:00.123Z'),
      id: '3f8c2a4e-1b7d-4c9a-8e2f-5a6b7c8d9e0f',
    });
  });

  it.each([0, 4, 2.5])('отклоняет priority %d вне колонки', (priority) => {
    expect(decode(cursorOf(priority))).toBeResultSchemaFailure([
      expect.anything(),
    ]);
  });
});
