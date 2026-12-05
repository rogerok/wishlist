# Состояние обучения

Обновлено: 2026-12-05

## Сейчас

Шаг: раздел 5, change `add-wishlist-items`; закрыты 1.2, 3.1, 4.1, 4.2.
Следующее действие: задача 4.3, пресет `priority` и `listReadable` → `test src/modules/wishlist-items/repository`
зелёный, включая property-тест полного обхода.

## Проверено

- 4.1 и 4.2, 2026-12-05: `test src/modules/wishlist-items/repository` 15 passed, `check-types` и lint чистые.
- 1.2 триггер `updated_at`, 2026-12-05: `test src/infra/db/migrations` 47 passed; без `0007` тест триггера падает.
  Тесты `users`, `wishlists`, `account`: 359 passed.
- 3.1, 2026-12-04: `test src/modules/wishlist-items/api` 7 passed (с тестами ошибок Wishlist).

## Не проверено

- `db:check` после `0007`: БД `api-db-5435` не была запущена, 5432 принадлежит чужому проекту (`auth_failed`).
- Debrief группы 2, группы 3 и триггера не написан. SQL Items разобран в уроке 0013.
- Урок 0013 в браузере не открывали: ER-диаграмма и проверка пазла не подтверждены.
- `.zed/settings.json` (агент): в Zed не проверен, путь абсолютный, не коммитить.
- `pg` нужен только `kysely-codegen`: место в `devDependencies`, перенос не сделан.

## Заметки

- Режим с 2.1: агент пишет каркас группы и красные тесты, владелец пишет `TODO(you)` (шапка `tasks.md`).
- Решения владельца 2026-12-04/05: `instance` на маршрутах Item берётся из пути запроса (design, решение 8, вариант
  B): перевод доменных ошибок в HTTP-ошибки в handler, задача 6.1, `TODO(you)`. `updated_at` ставит триггер
  `set_updated_at`, в `SET` его не пишем (design, решение 1).
- Ошибки 4.1/4.2: JOIN по `wishlistItems.id` вместо `wishlistId`; нет `yield*` перед запросом; `.values` вместе с
  `.expression`; голое `'wishlistId'` в подзапросе `EXISTS` молча взяло колонку внешней `wishlist_items`, и B мог
  менять чужие Items. Правило: в JOIN и подзапросах имя таблицы перед каждой колонкой.
- Редактор владельца дважды сохранял старую версию файла поверх правки агента: перезагружать файл с диска.
- `WishlistItemRowSchema` описывает строку как её отдаёт драйвер, без брендов. Schema отбрасывает лишние ключи, поэтому
  `selectAll()` в JOIN молча подменяет `id` и `title` Item (урок 0013, раздел 4).
- Порты: 5432 и 5434 заняты чужими проектами. БД wishlist `api-postgres-1` на 5435:
  `POSTGRES_PORT=5435 docker compose ... up -d`. Сервер: конфиг `api-db-5435` в `.claude/launch.json`.
- Решения владельца: миграции только вперёд; контракт ключа держат `keyPart` и `prepareKeyset`, без `throw`/`die`.
