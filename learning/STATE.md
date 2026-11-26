# Состояние обучения

Обновлено: 2026-11-26

## Сейчас

Шаг: раздел 5, change `add-wishlist-items`; группа 2 (схемы) закрыта коммитом `7a84ed7`.
Следующее действие: группа 3, `WishlistItemNotFoundError` и тело 404 → `test src/modules/wishlist-items/api` зелёный.

## Проверено

- Группа 2, 2026-11-26: `test src/modules/wishlist-items/schemas` 97 passed, `check-types` без ошибок, `lint` и
  `prettier` по файлам чистые. Для `http://shop.example` клиент получает текст `Expected an https URL`.
- Миграция `0006_wishlist_items`, коммит `7a56fe8`: тесты миграции и `db:check` (задача 1.1).
- 3.7 vertical smoke, 2026-11-14: CRUD Wishlist на `dist` + `api-db-5435`, статусы совпали, smoke-данные удалены.

## Не проверено

- Debrief группы 2 не написан. Агент написал priority, проверки суммы, `padToTwoDecimals` и `WishlistItemRowSchema`.
- `WishlistItemFromRowSchema` ещё не вызывал ни один repository: строку `pg` проверим в задаче 4.1.
- `.zed/settings.json` (агент): в Zed не проверен, путь абсолютный, не коммитить.
- `pg` нужен только `kysely-codegen`: место в `devDependencies`, перенос не сделан.

## Заметки

- Режим с 2.1: агент пишет каркас группы и красные тесты, владелец пишет `TODO(you)` (шапка `tasks.md`).
- Ошибки группы 2: `protocol` без двоеточия; ветки `transformEffect` без `Effect.succeed`; `const` ниже места
  использования дал `ReferenceError` при загрузке модуля, а `tsc` его не поймал.
- `WishlistItemRowSchema` описывает строку как её отдаёт драйвер, без брендов: иначе encode не вернёт branded `id`.
  `decode` строки требует явный тип результата: TypeScript выводит его по первому `return`.
- Порты: 5432 и 5434 заняты чужими проектами. БД wishlist `api-postgres-1` на 5435:
  `POSTGRES_PORT=5435 docker compose ... up -d`. Сервер: конфиг `api-db-5435` в `.claude/launch.json`.
- В mermaid `;` внутри сообщения ломает диаграмму: писать запятую.
- Фабрика с выводом типа курсора невозможна (2026-11-01), поэтому псевдоним `WishlistSort<Cursor, Spec>`.
- Решения владельца: миграции только вперёд; контракт ключа держат `keyPart` и `prepareKeyset`, без `throw`/`die`.
