import type { Schema } from 'effect';

import { makeLiteralUnionSchema } from '#infra/schemas/utils.js';

export const WishlistItemsOperationsSchema = makeLiteralUnionSchema([
  'create',
  'delete',
  'getReadable',
  'listReadable',
  'update',
]);

export type WishlistItemsOperations = Schema.Schema.Type<
  typeof WishlistItemsOperationsSchema
>;

export const WishlistItemsOperations = WishlistItemsOperationsSchema.values;
