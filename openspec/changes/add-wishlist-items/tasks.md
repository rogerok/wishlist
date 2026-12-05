# Tasks

Задачи ссылаются на сценарии spec [wishlist-items](specs/wishlist-items/spec.md); решения в [design.md](design.md).
Команды запускаются из корня репозитория.

Наставничество действует при apply. С задачи 2.1 работа идёт по группам (решение владельца 2026-11-24): агент пишет
каркас группы по образцу модуля `wishlists` и красные тесты, владелец пишет части с пометкой `TODO(you)`. Это темы,
которых в Wishlist не было: проверка URL, перевод `priority`, Item Price, SQL через родительский Wishlist, список из
двух запросов, `resolveItemMiss`. После каждого каркаса агент коротко разбирает его, владелец смотрит diff. Тест
пишется до реализации; checkbox закрывается только после успешной команды.

## 1. Таблица

- [x] 1.1 Миграция `apps/api/src/infra/db/migrations/0006_wishlist_items.ts` по design, решение 1; затем
      `pnpm --filter @wishlist/api db:generate` на БД `api-db-5435`. Тесты в
      `infra/db/migrations/wishlist-items.migration.test.ts`: «Прямая запись Item нарушает контракт» (по одному
      нарушению на каждый `CHECK`), «Каскадное удаление Wishlist» на уровне SQL; чтение `price_amount` через `pg`
      возвращает строку `"19.90"`. Доказательство: `pnpm --filter @wishlist/api test src/infra/db/migrations` и
      `pnpm --filter @wishlist/api db:check` проходят.
- [x] 1.2 Миграция `0007_updated_at_trigger.ts`: функция `set_updated_at` и `BEFORE UPDATE` триггер на `users`,
      `password_credentials`, `wishlists`, `wishlist_items` (design, решение 1). `` updatedAt: sql`now()` `` убран из
      repository `users` и `wishlists`. Тесты в `infra/db/migrations/updated-at.migration.test.ts`: UPDATE без
      `updated_at` сдвигает его, ручное значение перезаписывается, у каждой таблицы с `updated_at` есть триггер.
      Доказательство: `pnpm --filter @wishlist/api test src/infra/db/migrations` проходит, без `0007` тест падает.

## 2. Схемы

- [x] 2.1 Схемы полей Item в `modules/wishlist-items/schemas/wishlist-item.schema.ts`: `title`, `comment`, `sourceUrl`,
      `priority` (`smallint` ↔ строка, design, решение 5). Тесты: «Границы title Item после trim», «Пустой comment»,
      «Непустой comment», «Пустой sourceUrl», «Допустимый sourceUrl», «Допустимые priority» и строки матрицы
      «Невалидное поле Item» для этих полей. Доказательство:
      `pnpm --filter @wishlist/api test src/modules/wishlist-items/schemas` проходит.
- [x] 2.2 Схема Item Price (design, решение 4): строка суммы, валюта, пара колонок ↔ `price`, вывод с 2 знаками. Тесты:
      «Пустая цена», «Границы суммы», «Валюты», строки `price`, `price.amount`, `price.currency` матрицы и кодирование
      `"19.9"` → `"19.90"`, `"5"` → `"5.00"`. Свойство FastCheck: для любой суммы от `0.01` до `1000000.00` с шагом
      `0.01` decode, затем encode дают ту же сумму с 2 знаками. Доказательство:
      `pnpm --filter @wishlist/api test src/modules/wishlist-items/schemas` проходит.
- [x] 2.3 Тела create и PUT (одна схема, ADR-0007) и ответ Item из 9 полей. Тест: «Клиент передаёт серверные поля
      Item» на уровне Schema. Доказательство: `pnpm --filter @wishlist/api test src/modules/wishlist-items/schemas` и
      `pnpm --filter @wishlist/api check-types` проходят.

## 3. Ошибки

- [x] 3.1 `WishlistItemNotFoundError` в `wishlist-items.errors.ts`. В `api/wishlist-items.api.errors.ts` три
      HTTP-ошибки маршрутов Item с `instance` из пути запроса и их problem-тела: 404 `WISHLIST_ITEM_NOT_FOUND`,
      404 `WISHLIST_NOT_FOUND`, 403 `WISHLIST_FORBIDDEN` (design, решение 8, вариант B). Тесты encode проверяют точный
      JSON тел из требований «Отсутствующий Item в доступном Wishlist», «Отказ записи в чужой Public Wishlist» и
      «Неразличимость скрытого и отсутствующего Wishlist для Items». Доказательство:
      `pnpm --filter @wishlist/api test src/modules/wishlist-items/api` проходит.

## 4. Repository

- [x] 4.1 `create` через `INSERT … SELECT` своего Wishlist и `getReadable` через JOIN с условием видимости (design,
      решения 2 и 3). Тесты в `repository/wishlist-items.repository.test.ts`: create в свой Wishlist возвращает Item, в
      чужой возвращает `None` и ничего не пишет; `getReadable` видит Item своего и чужого Public Wishlist, не видит
      Item чужого Private и Item другого Wishlist. Доказательство:
      `pnpm --filter @wishlist/api test src/modules/wishlist-items/repository` проходит.
- [x] 4.2 `update` и `deleteOwn` с условием владения родителем (design, решение 2), `updated_at` ставит триггер 1.2. Тесты:
      чужой Wishlist и Item другого Wishlist → `None` либо `false` без изменений; «updatedAt Item сдвигается,
      createdAt нет»; `updatedAt` Wishlist не меняется. Доказательство:
      `pnpm --filter @wishlist/api test src/modules/wishlist-items/repository` проходит.
- [x] 4.3 Пресет `priority` и `listReadable` (design, решения 3 и 6). Тесты: «Разные priority», «Равный priority»,
      Items соседних Wishlist не попадают; property-тест полного обхода по образцу
      `wishlists.repository.property.test.ts`. Доказательство:
      `pnpm --filter @wishlist/api test src/modules/wishlist-items/repository` проходит.

## 5. Service

- [x] 5.1 `resolveItemMiss` с тремя исходами и методы `create`, `getReadable`, `listReadable`, `update`, `delete`
      (design, решения 2 и 3). Тесты в `service/wishlist-items.service.test.ts`: каждый исход `resolveItemMiss`;
      «Запись в чужой Public Wishlist с отсутствующим Item» → `WishlistForbiddenError`; список скрытого Wishlist →
      `WishlistNotFoundError`. Доказательство: `pnpm --filter @wishlist/api test src/modules/wishlist-items/service`
      проходит.

## 6. HTTP

- [x] 6.1 API-группа с пятью эндпоинтами, handlers, `wishlist-items.module.ts`, подключение в `infra/api/api.ts` и Layer
      приложения. HTTP-тесты create и read: «Item только с title», «Item со всеми полями», «Ответ create соответствует
      записи», «Сумма дополняется нулями», «Владелец читает Items своего Private Wishlist», «Посетитель читает Items
      чужого Public Wishlist», «Посетитель читает Item с sourceUrl». Доказательство:
      `pnpm --filter @wishlist/api test src/modules/wishlist-items/handlers` и
      `pnpm --filter @wishlist/api check-types` проходят.
- [x] 6.2 HTTP-тесты списка: «Items соседних Wishlist не попадают в список», «Разные priority», «Продолжение списка
      Items по курсору», «Неизвестная сортировка списка Items». Доказательство:
      `pnpm --filter @wishlist/api test src/modules/wishlist-items/handlers` проходит.
- [ ] 6.3 HTTP-тесты изменения и удаления: «Владелец меняет все поля Item», «Сброс цены», «updatedAt Wishlist после
      записи Item», «Владелец удаляет Item», «Повторный DELETE Item владельца», «Каскадное удаление Wishlist».
      Доказательство: `pnpm --filter @wishlist/api test src/modules/wishlist-items/handlers` проходит.
- [ ] 6.4 HTTP-тесты отказов: «POST в чужой Public Wishlist», «PUT и DELETE Item чужого Public Wishlist», «Маршруты
      Items чужого Private Wishlist», «Одинаковое тело 404 для одного Wishlist», «Item другого Wishlist», «Посетитель
      читает отсутствующий Item», «Невалидный UUID в пути Items», матрица «Невалидное поле Item», «Клиент передаёт
      серверные поля Item», «Маршруты Items без действующей Session», «Временный отказ создания Item», «Временный
      отказ списка Items». Доказательство: `pnpm --filter @wishlist/api test src/modules/wishlist-items/handlers`
      проходит.

## 7. Интеграция

- [ ] 7.1 Smoke на настоящем сервере и БД `api-db-5435`: signup A и B; A создаёт Public Wishlist и 3 Items с разными
      `priority` и одной ценой `"19.9"`; список A → порядок high, medium, low и сумма `"19.90"`; B читает список → 200;
      B делает POST → 403; A делает Wishlist Private, B читает список → 404; A удаляет Item → 204, повтор → 404; A
      удаляет Wishlist → Items исчезли. Smoke-данные удалить. Добавить таблицу `wishlist_items` и маршруты Items в
      `learning/reference/system-map.html`. Доказательство: статусы совпадают с ожидаемыми;
      `pnpm --filter @wishlist/api check-types`, `lint`, `test`, `build`, `db:check` и
      `pnpm exec openspec validate add-wishlist-items --strict` проходят.
