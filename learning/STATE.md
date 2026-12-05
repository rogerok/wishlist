# Состояние обучения

Обновлено: 2026-12-05

## Сейчас

Шаг: раздел 5, change `add-wishlist-items`: все задачи 1.1–7.1 закрыты.
Следующее действие: `pnpm exec openspec archive add-wishlist-items`, затем `sych review` и PR в `main` → change в
`openspec/changes/archive/`, PR открыт. После него change `add-wishlist-item-price-sort` (roadmap 5.5).

## Проверено

- 7.1 smoke, 2026-12-05: сервер на 3000 и БД 5435, 16 проверок сценария прошли, Items удалённого Wishlist исчезли,
  smoke-пользователи удалены.
- 2026-12-05: `test` 894 passed, `check-types`, `lint`, `build`, `openspec validate add-wishlist-items --strict`.
- `db:check` на БД 5435 после применения `0007`, 2026-12-05.
- Тесты ловят ошибку, 2026-12-05: без `priority` в ключе падают 5 тестов; `resolveItemMiss` с 404 Item вместо 403
  роняет 3 HTTP-теста.

## Не проверено

- `system-map.html` (раздел Items, ER) и уроки 0013, 0014 в браузере не открывали: Mermaid мог не отрисоваться.
- `.zed/settings.json` (агент): в Zed не проверен, путь абсолютный, не коммитить.
- `pg` нужен только `kysely-codegen`: место в `devDependencies`, перенос не сделан.
- Модуль `account`: 8 пометок `TODO(you)`, только план, кода нет.

## Заметки

- Режим с 2.1: агент пишет каркас группы и красные тесты, владелец пишет `TODO(you)`. В 4.3, 5.1 (`listReadable`),
  6.2–7.1 владелец попросил агента сделать самому. Разбор: урок 0014.
- Ошибки 5.1: `resolveMiss` написан в repository с `yield* WishlistItemRepository` внутри своего же Layer (слой
  требует сам себя, 19 тестов skipped); исходы перепутаны; чтение переведено на разбор записи и давало 403.
- Ошибки 4.1/4.2: имя таблицы перед каждой колонкой в JOIN и подзапросах. В 4.3 то же правило для ключа keyset.
- Редактор владельца трижды сохранял старую версию поверх правки агента: после правки агента перезагружать файл.
- Порты: 5432 и 5434 заняты чужими проектами. БД wishlist `api-postgres-1` на 5435:
  `POSTGRES_PORT=5435 pnpm --filter @wishlist/api db:up`. `db:migrate` и `kysely-codegen` берут `POSTGRES_URL`
  с 5432 из `.env.development`: передавать адрес с 5435 через переменную окружения или `--url`.
- Signup требует `passwordConfirm`.
- Решения владельца: миграции только вперёд; `updated_at` ставит триггер `set_updated_at`; контракт ключа держат
  `keyPart` и `prepareKeyset`, без `throw`/`die`.
