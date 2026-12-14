# Состояние обучения

Обновлено: 2026-12-14

## Сейчас

Шаг: roadmap 5.5 (`add-wishlist-item-price-sort`) заархивирован на ветке `feat/wishlist-item-price-sort` от `main`.
Items (5.1–5.4, 5.6) в `main`: PR #16, squash `e47f8ec`.
Следующее действие: вмержить PR `feat/wishlist-item-price-sort`, подтянуть локальный `main` → начать шаг 6.1 (конечный
автомат User Reservations: grilling и OpenSpec change).

## Проверено

- 2026-12-14, 5.5 (`4bd9ed8` и archive): `test` 941 passed (1 todo), `check-types`, `lint` (0 errors, 2 старых warning),
  `build`, `openspec validate --all --strict`. Sych пропущен по решению владельца.
- 2026-12-06, 5.5: тест свойства цены ловит сумму, сравниваемую как текст (временная порча `priceAsc`, файл восстановлен).
- 2026-12-06, PR #16 (`main` `e47f8ec`): `test` 908 passed, `check-types`, `lint`, `build`, `openspec validate --all --strict`.

## Не проверено

- `system-map.html` (раздел Items, ER) и уроки 0013, 0014 в браузере не открывали: Mermaid мог не отрисоваться.
- `.zed/settings.json` (агент): в Zed не проверен, путь абсолютный, не коммитить.
- `pg` нужен только `kysely-codegen`: место в `devDependencies`, перенос не сделан.
- Модуль `account`: 8 пометок `TODO(you)`, только план, кода нет.

## Заметки

- Режим с 2.1: агент пишет каркас группы и красные тесты, владелец пишет `TODO(you)`. В 4.3, 5.1 (`listReadable`),
  6.2–7.1 (change `add-wishlist-items`) владелец просил агента сделать самому. Разбор: урок 0014.
- Ошибки 4.1–5.1: имя таблицы перед каждой колонкой в JOIN, подзапросах и ключе keyset; не запрашивать слой внутри своего
  же Layer (`resolveMiss`).
- Редактор владельца сохранял старую версию поверх правки агента: после правки агента перезагружать файл.
- Порты: 5432 и 5434 заняты чужими проектами. БД wishlist `api-postgres-1` на 5435:
  `POSTGRES_PORT=5435 pnpm --filter @wishlist/api db:up`. `db:migrate` и `kysely-codegen` берут `POSTGRES_URL` с 5432 из
  `.env.development`: передавать адрес с 5435 через переменную окружения или `--url`.
- Signup требует `passwordConfirm`.
- Решения владельца: миграции только вперёд; `updated_at` ставит триггер `set_updated_at`; контракт ключа держат
  `keyPart` и `prepareKeyset`, без `throw`/`die`.
