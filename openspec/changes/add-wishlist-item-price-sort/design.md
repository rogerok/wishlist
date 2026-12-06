# Design

## Context

Мотивация в proposal.md, контракт в [specs/wishlist-items/spec.md](specs/wishlist-items/spec.md). Состояние кода:

- Цена хранится парой колонок `price_amount numeric(9,2)` и `price_currency varchar(3)`; обе `NULL` либо обе заданы
  (`infra/db/migrations/0006_wishlist_items.ts`). `pg` отдаёт `numeric` строкой: `"1500.00"`.
- Пресет `priority` в `modules/wishlist-items/wishlist-items.sorts.ts`; `listReadable` repository вызывает его напрямую.
- `KeysetSort.direction` одно на весь ключ (`infra/pagination/keyset.ts`): SQL сравнивает кортеж `(a, b, c) > (x, y, z)`.
- `keyPart` без `rule` не принимает колонку с `NULL`; с `rule` применяет одну формулу к колонке и к значению курсора.
- `KeyCastTypes` знает `date`, `smallint`, `timestamptz`, `uuid`.
- Образец нескольких пресетов: `modules/wishlists/wishlists.sorts.ts`, `schemas/wishlists-list-query.schema.ts` и
  `listOwn` в `wishlists.repository.ts`.

## Goals / Non-Goals

**Goals:**

- Ни одно сравнение в SQL не сравнивает суммы разных валют.
- Порядок полный: обход по курсору не теряет и не повторяет Items, в том числе на границе групп и среди Items без цены.
- Подделанный курсор с недопустимой ценой даёт 400 до SQL.

**Non-Goals:**

- Курсы валют и фильтр по валюте.
- Индекс под сортировку по цене.

## Decisions

### 1. Ключ пресетов

```text
priceAsc  ASC:  (группа валюты, COALESCE(price_amount, 0), created_at, id)
priceDesc DESC: (группа валюты, COALESCE(price_amount, 0), created_at, id)
```

Группа считается `rule` с `CASE` от `price_currency`. Номера зеркальные, потому что `DESC` переворачивает весь ключ, а
порядок групп должен остаться RUB, EUR, USD, без цены:

| `price_currency` | `priceAsc` | `priceDesc` |
| ---------------- | ---------- | ----------- |
| `RUB`            | 0          | 3           |
| `EUR`            | 1          | 2           |
| `USD`            | 2          | 1           |
| `NULL`           | 3          | 0           |

Первая часть ключа отделяет валюты друг от друга, поэтому сумма сравнивается только с суммой той же валюты. Items без
цены стоят в своей группе, и `COALESCE(price_amount, 0)` даёт им одинаковое значение: порядок внутри группы решают
`created_at` и `id`. `NULL` в кортеж не попадает ни слева, ни справа: `rule` применяется и к `cast($n as …)` из курсора.

Отклонено: подмена на `infinity` из прежней редакции ADR-0008. При отдельной группе она ничего не добавляет, а для
`priceDesc` потребовала бы `-infinity`.

### 2. Равная цена

`created_at`, затем `id`, в направлении пресета: `KeysetSort` не умеет разные направления в одном ключе. `id`
уникален, поэтому ключ полный. `priority` в ключ не входит (решение владельца): пользователь выбрал сортировку по цене,
при равной цене достаточно стабильного порядка.

### 3. Курсор

```text
{ sort: "priceAsc" | "priceDesc", price: { amount: "1500.00", currency: "RUB" } | null, createdAt, id }
```

`price` разбирает `WishlistItemPriceSchema`, та же схема, что и в теле Item: сумма больше 0, не больше 1 000 000, не
больше 2 знаков после точки, валюта `RUB | EUR | USD`. Иначе `"abc"` дошла бы до `cast($n as numeric)` и превратилась
в 500 (ADR-0008). Группу курсор не хранит: её считает `rule` из `price.currency`. `cursorOf` собирает `price` из пары
колонок строки так же, как `WishlistItemFromRowSchema`.

Курсор становится объединением трёх вариантов по `sort`, как `WishlistCursorSchema`; `withCursorMatchingSort` уже
отклоняет курсор другого пресета.

### 4. Новые типы приведения

`KeyCastTypes` получает `numeric: string` и `text: string`. Сумма приводится `cast($n as numeric)`, валюта
`cast($n as text)`. Тип `string` для суммы совпадает с тем, что отдаёт `pg` и хранит курсор.

### 5. Выбор пресета в repository

`listReadable` принимает страницу с именем пресета и выбирает пресет по `page.sort`, как `listOwn` у Wishlist. Запрос
(JOIN с `wishlists`, условие видимости) общий для трёх пресетов и выносится во внутреннюю функцию.

### 6. Без индекса

Ключ вычисляется через `CASE` и `COALESCE`, поэтому индекс `(wishlist_id, priority DESC, created_at DESC, id DESC)`
не подходит. Индекс по выражению возможен, но пресетам с разными `rule` нужны два индекса и миграция. PostgreSQL
сортирует Items одного Wishlist на каждой странице; ADR-0008 принимает такую цену для вычисляемого ключа.

## Risks / Trade-offs

- Порядок групп зашит в двух `CASE`. Отсутствующую цену ловит `ELSE` (решение владельца при реализации), поэтому
  валюта, которую добавили в контракт, но забыли в `CASE`, не выпадает из обхода, а молча встаёт в группу «без цены».
  Это ловит тест «Все группы», если новую валюту добавляют в него вместе с контрактом.
- Изменение пресетов делает старые курсоры цены неразбираемыми: клиент получает 400 и начинает список сначала
  (ADR-0008).
- Item, у которого поменяли цену во время обхода, может встретиться дважды или ни разу (ADR-0008, «Последствия»).
