# Tasks

Задачи ссылаются на сценарии spec [wishlist-items](specs/wishlist-items/spec.md); решения в [design.md](design.md).
Команды запускаются из корня репозитория.

Режим как в `add-wishlist-items`: агент пишет каркас группы по образцу пресетов Wishlist и красные тесты, владелец
пишет части с пометкой `TODO(you)`. Новая тема здесь одна: ключ с зеркальными группами в `rule` (design, решение 1),
поэтому `TODO(you)` стоит на ключах двух пресетов. Тест пишется до реализации; checkbox закрывается только после
успешной команды.

## 1. Keyset

- [x] 1.1 `TODO(you)` (владелец, решение 2026-12-06): `KeyCastTypes` в `apps/api/src/infra/pagination/keyset.ts`
      получает `numeric: string` и `text: string` (design, решение 4). Доказательство: `pnpm --filter @wishlist/api check-types` проходит.

## 2. Query и курсор

- [x] 2.1 `schemas/wishlist-items-list-query.schema.ts`: `sort` принимает `priority | priceAsc | priceDesc` с
      `priority` по умолчанию; курсор становится объединением трёх вариантов по `sort`, вариант цены хранит `price`
      через `WishlistItemPriceSchema`, `createdAt`, `id` (design, решение 3). Тесты Schema в
      `wishlist-items-list-query.schema.test.ts`: каждое значение `price` из «Подделанная цена в курсоре» отклонено,
      `price: null` и допустимая цена приняты, `sort=title` отклонён, курсор `priority` с `sort=priceAsc` отклонён.
      Доказательство: `pnpm --filter @wishlist/api test src/modules/wishlist-items/schemas` проходит. `check-types`
      до задачи 3.1 падает в `handlers/wishlist-items.handlers.ts`: service ещё ждёт только курсор `priority`.

## 3. Пресеты и repository

- [x] 3.1 Каркас (агент): типы `PriceCursor` и пресеты `priceAsc`, `priceDesc` в `wishlist-items.sorts.ts` с
      `direction`, `cursorOf` и `params: NO_PARAMS`; в `key` есть `created_at` и `id`, группа и сумма помечены
      `TODO(you)`. Обход страниц для тестов в `testing/list-all-pages.ts`. `listReadable` выбирает пресет по
      `page.sort`, общий запрос вынесен во внутреннюю функцию (design, решение 5). Красные тесты в
      `repository/wishlist-items.repository.test.ts`: «Все группы по возрастанию», «Все группы по убыванию», «Равная цена
      по возрастанию», «Равная цена по убыванию», «Несколько Items без цены по возрастанию», «Несколько Items без цены
      по убыванию», «Обход priceAsc по одному Item», «Обход priceDesc по одному Item». Доказательство:
      `pnpm --filter @wishlist/api check-types` проходит, перечисленные тесты падают только на `TODO(you)`. «Равная
      цена» зелёные уже на каркасе: их порядок решают `created_at` и `id`, тесты стерегут его от регрессии.
- [x] 3.2 `TODO(you)` (владелец): в `key` обоих пресетов перед `created_at` две части: группа валюты через `rule` с
      `CASE` по таблице design, решение 1; сумма через `rule` с `COALESCE`. Доказательство:
      `pnpm --filter @wishlist/api test src/modules/wishlist-items/repository` проходит.
- [x] 3.3 Свойство FastCheck в `repository/wishlist-items.repository.property.test.ts`: для любого набора Items с
      ценами в разных валютах и без цены обход `priceAsc` и `priceDesc` с любым `limit` от 1 до 5 выдаёт каждый Item
      ровно один раз в порядке, вычисленном в JS по правилу design, решение 1. Доказательство:
      `pnpm --filter @wishlist/api test src/modules/wishlist-items/repository` проходит.

## 4. HTTP

- [x] 4.1 Тесты в `handlers/wishlist-items.handlers.test.ts`: «Все группы по возрастанию» через HTTP, «Подделанная цена
      в курсоре», «Неизвестная сортировка списка Items» с `sort=title`, «Курсор priority с сортировкой по цене».
      Доказательство: `pnpm --filter @wishlist/api test src/modules/wishlist-items/handlers` проходит.

## 5. Документы и проверки

- [ ] 5.1 `docs/product/implementation-plan.md` строка 74: отсылку «decided in step 5.5» заменить правилом групп. После
      archive в Purpose спеки `openspec/specs/wishlist-items/spec.md` убрать фразу о том, что сортировка по цене вне
      спеки, и упомянуть пресеты `priceAsc`, `priceDesc`. Доказательство: `openspec validate --all --strict` проходит.
- [x] 5.2 Полная проверка: `pnpm --filter @wishlist/api check-types`, `lint`, `test`, `build` проходят.
