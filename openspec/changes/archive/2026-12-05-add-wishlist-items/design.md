# Design

## Context

Мотивация в proposal.md, контракт в [specs/wishlist-items/spec.md](specs/wishlist-items/spec.md). Состояние кода, от
которого отталкивается подход:

- `WishlistRepository.getReadableById(viewerId, id)` находит Wishlist, если `owner_id = viewerId` или
  `visibility = 'public'` (`modules/wishlists/repository/wishlists.repository.ts`). Service Wishlist строит на нём
  развилку `resolveMiss`: строка видна → `WishlistForbiddenError`, не видна → `WishlistNotFoundError`
  (`modules/wishlists/service/wishlists.service.ts`).
- Keyset-пагинация: `prepareKeyset` и `keyPart` (`infra/pagination/keyset.ts`), курсор и страница (`cursor.ts`,
  `page.ts`), пресеты Wishlist в `modules/wishlists/wishlists.sorts.ts`, контракт в
  [ADR-0008](../../../../docs/adr/0008-keyset-pagination-with-opaque-cursor.md).
- Текстовые поля: `makeTrimmedTextSchemas` и `makeOptionalTextSchemas` (`infra/schemas/strings.schema.ts`).
- Problem-тела: `makeNotFoundBody` и `makeForbiddenBody` (`infra/errors/problem-bodies.ts`), тела Wishlist в
  `modules/wishlists/api/wishlists.api.errors.ts`.
- Драйвер `pg` (через `@effect/sql-pg`) по умолчанию отдаёт `numeric` строкой, а `smallint` числом.

## Goals / Non-Goals

**Goals:**

- Права на Item проверяет SQL через родительский Wishlist: в каждом запросе записи стоит условие на `owner_id` Wishlist.
- Развилка 403/404 для Items переиспользует правило видимости Wishlist, чтобы чтение Wishlist и чтение его Items не
  разошлись.
- Сумма точна на всём пути: строка в JSON, `numeric` в PostgreSQL, без `number` между ними.

**Non-Goals:**

- Сортировка по цене: change `add-wishlist-item-price-sort`.
- Лимит Items на Wishlist. Честный потолок требует блокировки Wishlist при каждом create: иначе два параллельных create
  увидят 499 Items и оба запишут свой. Записано на будущее.
- Reservations, изображения, импорт по URL, Sharing Link.

## Decisions

### 1. Таблица и ограничения

```text
wishlist_items
  id              uuid            PK, default gen_random_uuid()
  wishlist_id     uuid            NOT NULL, FK → wishlists(id) ON DELETE CASCADE
  title           varchar(255)    NOT NULL, CHECK btrim(title) <> ''
  source_url      varchar(2048)   NULL, CHECK source_url LIKE 'https://%'
  price_amount    numeric(9,2)    NULL, CHECK > 0 AND ≤ 1000000
  price_currency  varchar(3)      NULL, CHECK IN ('RUB', 'EUR', 'USD')
  priority        smallint        NOT NULL, CHECK BETWEEN 1 AND 3
  comment         varchar(1000)   NULL, CHECK btrim(comment) <> ''
  created_at      timestamptz(3)  NOT NULL, default now()
  updated_at      timestamptz(3)  NOT NULL, default now(); при UPDATE ставит триггер (миграция 0007)
  CHECK (price_amount IS NULL) = (price_currency IS NULL)
  INDEX (wishlist_id, priority DESC, created_at DESC, id DESC)
```

Типы и длины повторяют `wishlists` из миграции `0004`: `varchar(n)` режет длину, `CHECK` с `btrim` запрещает пустую
строку. `numeric(9,2)` вмещает 7 цифр до точки и 2 после: максимум 9 999 999,99, а `CHECK` режет до 1 000 000. Полную
проверку URL делает Schema; `CHECK` на префикс `https://` ловит запись в обход API.

`updated_at` при UPDATE ставит триггер `set_updated_at` из миграции `0007` (решение владельца 2026-12-05): код
repository не перечисляет `updated_at` в `SET`. Триггер стоит на всех таблицах с `updated_at`, и тест
`updated-at.migration.test.ts` падает, если новая таблица с этой колонкой осталась без триггера. Отвергнут вариант
`` updatedAt: sql`now()` `` в каждом UPDATE: забытое поле ловит только тест на `updatedAt`, а он есть не у каждой
таблицы.

Индекс повторяет порядок пресета `priority` внутри одного Wishlist: PostgreSQL встаёт на курсор и читает `limit + 1`
строк, как индекс `0005` для Wishlist.

### 2. Права через родительский Wishlist

Каждый SQL записи содержит условие владения Wishlist:

```text
create:  INSERT INTO wishlist_items (...) SELECT ... FROM wishlists
         WHERE wishlists.id = :wishlistId AND wishlists.owner_id = :viewerId
         RETURNING ...
update:  UPDATE wishlist_items SET ...
         WHERE id = :itemId AND wishlist_id = :wishlistId
           AND EXISTS (SELECT 1 FROM wishlists WHERE id = :wishlistId AND owner_id = :viewerId)
         RETURNING ...
delete:  DELETE FROM wishlist_items WHERE <то же условие, что у update>
```

Ноль строк в ответе означает промах. Service разбирает его одной функцией с тремя исходами:

```text
resolveItemMiss(viewerId, wishlistId, itemId):
  wishlistsRepository.getReadableById(viewerId, wishlistId)
    None                         → WishlistNotFoundError { id: wishlistId }   // чужой Private или нет UUID
    Some(w), w.ownerId ≠ viewer  → WishlistForbiddenError { id: wishlistId }  // чужой Public
    Some(w), w.ownerId = viewer  → WishlistItemNotFoundError { id: itemId }   // свой Wishlist, Item нет
```

Ответ на вопрос шага 5.3 roadmap: Item сам не знает владельца, владелец есть только у Wishlist. Если проверять Item
отдельно (`SELECT … WHERE id = :itemId`), B узнает о существовании Item в чужом Private Wishlist по разнице 403 и 404.
Условие на родителя внутри SQL записи не даёт такой разницы.

У create третьего исхода нет: свой Wishlist без промаха всегда даёт строку. Если владелец удалил Wishlist между
`INSERT` и разбором, `getReadableById` вернёт `None`, и клиент получит 404 `WISHLIST_NOT_FOUND`.

Для B порядок проверок фиксирован: владение раньше существования Item. `DELETE` B на чужой Public Wishlist с
отсутствующим `itemId` даёт 403, а не 404 Item.

### 3. Чтение по политике Wishlist

```text
get:   SELECT wishlist_items.* FROM wishlist_items JOIN wishlists ON wishlists.id = wishlist_items.wishlist_id
       WHERE wishlist_items.id = :itemId AND wishlist_items.wishlist_id = :wishlistId
         AND (wishlists.owner_id = :viewerId OR wishlists.visibility = 'public')
       промах → getReadableById: None → 404 WISHLIST_NOT_FOUND, Some → 404 WISHLIST_ITEM_NOT_FOUND

list:  1) getReadableById(viewerId, wishlistId): None → 404 WISHLIST_NOT_FOUND
       2) SELECT ... тот же JOIN и то же условие видимости, ORDER BY и LIMIT пресета
```

Пустая страница списка не отличает «Wishlist скрыт» от «Items нет», поэтому список проверяет видимость первым
запросом. Условие видимости повторяется во втором запросе. Если владелец сделает Wishlist Private между двумя запросами,
B получит пустую страницу, а не Items скрытого Wishlist.

Чтение не зависит от сети: модуль не получает `HttpClient` в зависимостях, а `sourceUrl` только хранится. HTTP-тест
подменяет глобальный `fetch` шпионом и проверяет, что вызовов нет (шаг 5.6).

### 4. Item Price: строка на границах, numeric в БД

```text
JSON "1999.5"  →  Schema: ^(0|[1-9]\d{0,6})(\.\d{1,2})?$, > 0, ≤ 1000000  →  SQL numeric '1999.5'
SQL  '1999.50' (pg отдаёт строкой)  →  Schema encode: ровно 2 знака  →  JSON "1999.50"
```

Schema сравнивает границы без `parseFloat`: длина целой части и строка `"1000000"` с необязательной дробью из нулей.
`price` декодируется из пары колонок и кодируется обратно в пару: `{ amount, currency } ↔ (price_amount, price_currency)`,
`null ↔ (NULL, NULL)`.

Альтернатива: целое в минимальных единицах. Она проще для арифметики, но владелец выбрал `numeric`: цена Item служит
подписью и не участвует в расчётах.

### 5. priority: smallint и перевод в Schema

```text
API "low" | "medium" | "high"   ↔   БД 1 | 2 | 3
```

`ORDER BY priority DESC` даёт `high`, `medium`, `low` без `CASE`, а ключ курсора остаётся числом. Перечисление
PostgreSQL отклонено: значение внутрь enum вставляется только через `ALTER TYPE ... ADD VALUE ... BEFORE`, удалить его
нельзя.

### 6. Пресет списка `priority`

Ключ: `(priority DESC, created_at DESC, id DESC)`. `id` делает ключ уникальным, поэтому страница не теряет и не
повторяет строки при равных `priority` и `created_at`. Пресет описывается через `keyPart` и `prepareKeyset` по образцу
`wishlists.sorts.ts`; `sort` принимает только `priority`, иное значение даёт 400 по `api-pagination`.

### 7. sourceUrl

Schema после trim разбирает строку через `new URL(...)` и требует `protocol === 'https:'`, пустые `username` и
`password`, длину до 2048 символов. Сохраняется строка после trim, а не `url.href`: клиент видит ровно то, что прислал.

### 8. Ошибки

- Новая доменная ошибка `WishlistItemNotFoundError { id: itemId }`. Service переиспользует `WishlistForbiddenError` и
  `WishlistNotFoundError` с `id` Wishlist.
- `instance` равен пути запроса. `domainProblem` строит тело только из полей ошибки, а у ошибок нет второго id и
  маршрута: `WishlistForbiddenProblem` выдал бы `/api/wishlists/<W>` вместо `/api/wishlists/<W>/items/<I>`.
- Решение владельца 2026-12-04 (вариант B): handler маршрута Item переводит три доменные ошибки в HTTP-ошибки
  `{ id, instance }`, где `instance` берётся из `getRequestPathname`. Так же строят `instance` ответы 400 и 5xx.
  Эндпоинты Item объявляют только HTTP-ошибки, поэтому забытый перевод ловит `tsc`.
- Отвергнут вариант A: ошибка несёт все id и строит путь сама. Для 403/404 Wishlist на маршрутах Item ошибкам Wishlist
  понадобились бы `itemId` и знание маршрута.
- Тексты тел 403 и 404 Wishlist общие с модулем `wishlists`: тело на маршруте Item отличается только `instance`.

## Risks / Trade-offs

- Список делает два запроса вместо одного. Цена: лишний round trip на каждую страницу. Выигрыш: ответ 404 для
  скрытого Wishlist.
- Два знака после точки зашиты в Schema и в `numeric(9,2)`. Валюта с 0 или 3 знаками потребует миграции и таблицы
  «валюта → число знаков».
- `CHECK` на `source_url` проверяет только префикс; строку вроде `https://` без хоста отсекает Schema, прямой SQL её
  пропустит.
