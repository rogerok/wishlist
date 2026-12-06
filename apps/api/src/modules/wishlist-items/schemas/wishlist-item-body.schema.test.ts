import { describe, expect, it } from '@effect/vitest';
import { Result, Schema, SchemaIssue } from 'effect';

import { requestParseOptions } from '#infra/api/request-parse-options.js';
import { WishlistItemBodySchema } from '#modules/wishlist-items/schemas/wishlist-item-body.schema.js';

const minimalBody = {
  title: 'Book',
  sourceUrl: null,
  price: null,
  priority: 'medium',
  comment: null,
} as const;

const validPrice = { amount: '10', currency: 'RUB' } as const;

// Тот же разбор, что делает HttpApi: все ошибки и отказ на лишнем ключе.
const decodeStrict = (body: unknown) =>
  Schema.decodeUnknownResult(WishlistItemBodySchema, requestParseOptions)(body);

const formatIssues = SchemaIssue.makeFormatterStandardSchemaV1();

// Пути ошибок без повторов. Одно значение может нарушить несколько проверок
// одного поля (длину и URL), тест требует только, чтобы все ошибки были в этом поле.
const failedPaths = (result: ReturnType<typeof decodeStrict>) => {
  if (Result.isSuccess(result)) {
    return 'decode succeeded';
  }

  const paths = formatIssues(result.failure.issue).issues.map((issue) =>
    (issue.path ?? []).map((segment) =>
      typeof segment === 'object' ? segment.key : segment,
    ),
  );

  return [...new Set(paths.map((path) => JSON.stringify(path)))].map(
    (path): unknown => JSON.parse(path),
  );
};

const describeValue = (value: unknown) =>
  typeof value === 'string' && value.length > 30
    ? `строка из ${value.trim().length} символов после trim`
    : JSON.stringify(value);

type Field = keyof typeof minimalBody;

const withoutField = (field: Field) =>
  Object.fromEntries(
    Object.entries(minimalBody).filter(([key]) => key !== field),
  );

// Матрица spec «Невалидное поле Item». Меняется одно поле минимального тела,
// строки price.amount и price.currency меняют одно поле в validPrice.
const flatInvalidValues = [
  ['title', [null, 42, '', '   ', ` ${'a'.repeat(256)} `]],
  [
    'sourceUrl',
    [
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
  ],
  ['price', [42, '10']],
  ['priority', [null, 42, 'MEDIUM', 'urgent']],
  ['comment', [42, ` ${'a'.repeat(1001)} `]],
] as const satisfies ReadonlyArray<readonly [Field, ReadonlyArray<unknown>]>;

const missingFieldCases = flatInvalidValues.map(([field]) => ({
  name: `${field} отсутствует`,
  body: withoutField(field),
  paths: [[field]],
}));

const wrongValueCases = flatInvalidValues.flatMap(([field, values]) =>
  values.map((value) => ({
    name: `${field}: ${describeValue(value)}`,
    body: { ...minimalBody, [field]: value },
    paths: [[field]],
  })),
);

const priceShapeCases = [
  {
    price: {},
    paths: [
      ['price', 'amount'],
      ['price', 'currency'],
    ],
  },
  { price: { amount: '10' }, paths: [['price', 'currency']] },
  { price: { currency: 'RUB' }, paths: [['price', 'amount']] },
  { price: { ...validPrice, extra: 1 }, paths: [['price', 'extra']] },
].map(({ price, paths }) => ({
  name: `price: ${JSON.stringify(price)}`,
  body: { ...minimalBody, price },
  paths,
}));

const priceFieldCases = [
  [
    'amount',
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
  ],
  ['currency', [null, 42, 'rub', 'GBP']],
] as const;

const priceValueCases = priceFieldCases.flatMap(([key, values]) =>
  values.map((value) => ({
    name: `price.${key}: ${JSON.stringify(value)}`,
    body: { ...minimalBody, price: { ...validPrice, [key]: value } },
    paths: [['price', key]],
  })),
);

const invalidFieldCases = [
  ...missingFieldCases,
  ...wrongValueCases,
  ...priceShapeCases,
  ...priceValueCases,
];

const serverFieldCases = [
  { name: 'id', extra: { id: '00000000-0000-4000-8000-0000000000aa' } },
  {
    name: 'wishlistId',
    extra: { wishlistId: '00000000-0000-4000-8000-0000000000bb' },
  },
  { name: 'createdAt', extra: { createdAt: '2026-11-24T10:00:00Z' } },
  { name: 'updatedAt', extra: { updatedAt: '2026-11-24T10:00:00Z' } },
] as const;

describe('WishlistItemBodySchema', () => {
  it('Item только с title', () => {
    expect(
      decodeStrict({ ...minimalBody, title: '  Book  ' }),
    ).toBeResultSuccess(minimalBody);
  });

  it('Item со всеми полями', () => {
    expect(
      decodeStrict({
        title: 'Lamp',
        sourceUrl: 'https://shop.example/lamp',
        price: { amount: '1999.5', currency: 'RUB' },
        priority: 'high',
        comment: '  white  ',
      }),
    ).toBeResultSuccess({
      title: 'Lamp',
      sourceUrl: 'https://shop.example/lamp',
      price: { amount: '1999.5', currency: 'RUB' },
      priority: 'high',
      comment: 'white',
    });
  });

  it.each(invalidFieldCases)(
    'Невалидное поле Item: $name',
    ({ body, paths }) => {
      expect(failedPaths(decodeStrict(body))).toEqual(paths);
    },
  );

  it.each(serverFieldCases)(
    'Клиент передаёт серверные поля Item: $name',
    ({ extra }) => {
      expect(
        decodeStrict({ ...minimalBody, ...extra }),
      ).toBeResultSchemaFailure([
        expect.objectContaining({
          path: Object.keys(extra),
          message: 'Expected no excess property',
        }),
      ]);
    },
  );
});
