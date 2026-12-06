# Proposal

## Why

Шаги 5.1–5.4 и 5.6 [roadmap](../../../../learning/roadmap.md#5-wishlist-items): у Wishlist пока нет содержимого. Владелец
должен добавлять, менять и удалять Wishlist Item, а User с доступом к Wishlist должен читать его Items по той же
политике, что и сам Wishlist. Решения по контракту владелец принял 2026-11-14 на grilling-сессии. Сортировка по цене
(шаг 5.5) выделена в следующий change `add-wishlist-item-price-sort`.

## What Changes

- Новые маршруты под родительским Wishlist:
  - `POST /api/wishlists/:wishlistId/items`: создание, ответ 201;
  - `GET /api/wishlists/:wishlistId/items`: постраничный список по контракту `api-pagination`;
  - `GET /api/wishlists/:wishlistId/items/:itemId`: один Item;
  - `PUT /api/wishlists/:wishlistId/items/:itemId`: полное тело по
    [ADR-0007](../../../../docs/adr/0007-request-body-contains-every-field.md), ответ 200;
  - `DELETE /api/wishlists/:wishlistId/items/:itemId`: hard delete, ответ 204, повторный DELETE даёт 404.
- Поля тела: `title` (1–255 после trim), `sourceUrl` (`https`, до 2048 символов, без логина и пароля, либо `null`),
  `price` (`{ "amount": "19.99", "currency": "RUB" }` либо `null`), `priority` (`low | medium | high`, обязательна),
  `comment` (1–1000 после trim либо `null`).
- Item Price: сумма строкой с не более чем 2 знаками после точки, больше 0 и не больше 1 000 000; валюта
  `RUB | EUR | USD`. Ответ всегда отдаёт сумму с 2 знаками: `"19.9"` → `"19.90"`.
- Ответ Item: ровно 9 полей `id`, `wishlistId`, `title`, `sourceUrl`, `price`, `priority`, `comment`, `createdAt`,
  `updatedAt`. Владелец и посетитель Public Wishlist получают одинаковую форму.
- Список: пресет `sort=priority` (по умолчанию): `priority` от `high` к `low`, затем `createdAt` и `id` по убыванию.
- Права через родительский Wishlist: запись в чужой Public Wishlist → 403 `WISHLIST_FORBIDDEN`; любой маршрут для чужого
  Private Wishlist или отсутствующего UUID → 404 `WISHLIST_NOT_FOUND`; Item нет в доступном Wishlist → 404
  `WISHLIST_ITEM_NOT_FOUND`.
- Чтение Items не выполняет исходящих сетевых запросов, `sourceUrl` никто не открывает.
- Удаление Wishlist удаляет его Items. Запись Item не меняет `updatedAt` Wishlist.
- Вне объёма: сортировка `priceAsc` и `priceDesc` (следующий change), Reservations, изображения, импорт по URL,
  Sharing Link, лимит Items на Wishlist.

## Capabilities

### New Capabilities

- `wishlist-items`: контракт полей Wishlist Item и Item Price, CRUD владельца, чтение по политике Wishlist, список с
  сортировкой `priority`, отказы 403/404, валидация, Session, технические отказы, ограничения persistence и каскад.

### Modified Capabilities

Нет. Требования `wishlists` и `api-pagination` не меняются: список Items использует общий контракт `api-pagination`
без правок.

## Impact

- Миграция `0006_wishlist_items`: таблица `wishlist_items` с `CHECK` на каждое поле, FK на `wishlists` с
  `ON DELETE CASCADE` и индексом под пресет `priority`. После неё `db:generate` обновляет типы Kysely.
- Новый модуль `apps/api/src/modules/wishlist-items`: схемы, ошибки, repository, service, API-группа, handlers и тесты.
- `infra/api/api.ts` и сборка Layer приложения: подключение новой группы и модуля.
- Repository Wishlist: проверка видимости `getReadableById` переиспользуется для развилки 403/404.
- Зависимости не добавляются.

### Решения владельца 2026-11-14

- Сумма хранится `numeric(9,2)` и идёт по HTTP строкой. Вариант с целыми минимальными единицами отклонён.
- `priority` хранится `smallint` 1–3 с переводом в Schema: `low ↔ 1`, `medium ↔ 2`, `high ↔ 3`.
- `priority` обязательна в теле; значение по умолчанию `medium` подставляет клиент.
- Маршруты вложены целиком, включая PUT и DELETE.

### Расхождения и допущения на ревью

- [implementation-plan.md](../../../../docs/product/implementation-plan.md#wishlist-item) пишет «priority defaulting to
  `medium`». По ADR-0007 и решению владельца сервер значения по умолчанию не подставляет.
- План пишет «then stable creation order» без направления. Change берёт `createdAt` по убыванию, как у списка Wishlist:
  внутри одного `priority` новый Item стоит выше. Это допущение агента, на grilling его не спрашивали.
- `sourceUrl` после trim, равный `""`, превращается в `null`, по образцу `description` Wishlist. Это тоже допущение
  агента.
- Тело 403 переиспользует `WISHLIST_FORBIDDEN` с `detail: You cannot modify this wishlist`: запись Item меняет
  содержимое чужого Wishlist, поэтому текст подходит без правки.
- `pg` отдаёт `numeric` строкой; задача 1.1 подтверждает это тестом до того, как Schema на это опирается.
