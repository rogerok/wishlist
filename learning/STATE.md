# Состояние обучения

Обновлено: 2026-12-06

## Сейчас

Шаг: roadmap 5.5, ветка `feat/wishlist-item-price-sort` от `main`. Items (5.1–5.4) в `main`: PR #16, squash
`e47f8ec`.
Следующее действие: задачи change `add-wishlist-item-price-sort` выполнены, кроме правки Purpose после archive
(5.1) → коммит, Sych, PR, archive.

## Проверено

- 2026-12-06, 5.5: `test` 941 passed, `check-types`, `lint`, `build`, `openspec validate --all --strict`. Тест
  свойства цены ловит сумму, сравниваемую как текст (временная порча `priceAsc`, файл восстановлен).

- 2026-12-06, перед мержем PR #16: `test` 908 passed, `check-types`, `lint`, `build`, `openspec validate --all
--strict`. Sych (`cheap_go`, на `b882222`): NEEDS_EVIDENCE, PARTIAL, 17 LOW. Найденный баг `sourceUrl` с
  `HTTPS://` и `https:` без слэшей (500 вместо 400) владелец исправил сам. Повторный прогон Sych на финальной версии
  отменён ради времени.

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
