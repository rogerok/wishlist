## ADDED Requirements

### Requirement: Сортировка priceAsc

`GET /api/wishlists/:wishlistId/items?sort=priceAsc` SHALL выдавать сначала Items с ценой в `RUB`, затем в `EUR`,
затем в `USD`, затем Items без цены; внутри валюты по сумме по возрастанию; при равной сумме либо отсутствии цены от
более раннего `createdAt` к более позднему, а при равном `createdAt` по `id` по возрастанию.

#### Scenario: Все группы по возрастанию

- **GIVEN** у A действует Session; PostgreSQL доступен
- **AND** A владеет Wishlist W ровно с 5 Items: R1 с `price: { "amount": "1000.00", "currency": "RUB" }`, R2 с
  `price: { "amount": "500.00", "currency": "RUB" }`, E с `price: { "amount": "20.00", "currency": "EUR" }`, U с
  `price: { "amount": "30.00", "currency": "USD" }` и N с `price: null`
- **WHEN** A отправляет `GET /api/wishlists/<id W>/items?sort=priceAsc`
- **THEN** `items` содержит ровно R2, R1, E, U, N в этом порядке

#### Scenario: Равная цена по возрастанию

- **GIVEN** у A действует Session; PostgreSQL доступен
- **AND** A владеет Wishlist W ровно с 3 Items с `price: { "amount": "1500.00", "currency": "RUB" }`: I1 с
  `createdAt` 2026-10-01T10:00:00.000Z, I2 с 2026-10-02T10:00:00.000Z и I3 с 2026-10-02T10:00:00.000Z, у I3 `id`
  больше, чем у I2
- **WHEN** A отправляет `GET /api/wishlists/<id W>/items?sort=priceAsc`
- **THEN** `items` содержит ровно I1, I2, I3 в этом порядке

#### Scenario: Несколько Items без цены по возрастанию

- **GIVEN** у A действует Session; PostgreSQL доступен
- **AND** A владеет Wishlist W ровно с 3 Items: P с `price: { "amount": "10.00", "currency": "USD" }`, N1 с
  `price: null` и `createdAt` 2026-10-01T10:00:00.000Z, N2 с `price: null` и `createdAt` 2026-10-02T10:00:00.000Z
- **WHEN** A отправляет `GET /api/wishlists/<id W>/items?sort=priceAsc`
- **THEN** `items` содержит ровно P, N1, N2 в этом порядке

### Requirement: Сортировка priceDesc

`GET /api/wishlists/:wishlistId/items?sort=priceDesc` SHALL выдавать сначала Items с ценой в `RUB`, затем в `EUR`,
затем в `USD`, затем Items без цены; внутри валюты по сумме по убыванию; при равной сумме либо отсутствии цены от
более позднего `createdAt` к более раннему, а при равном `createdAt` по `id` по убыванию.

#### Scenario: Все группы по убыванию

- **GIVEN** у A действует Session; PostgreSQL доступен
- **AND** A владеет Wishlist W ровно с 5 Items: R1 с `price: { "amount": "1000.00", "currency": "RUB" }`, R2 с
  `price: { "amount": "500.00", "currency": "RUB" }`, E с `price: { "amount": "20.00", "currency": "EUR" }`, U с
  `price: { "amount": "30.00", "currency": "USD" }` и N с `price: null`
- **WHEN** A отправляет `GET /api/wishlists/<id W>/items?sort=priceDesc`
- **THEN** `items` содержит ровно R1, R2, E, U, N в этом порядке

#### Scenario: Равная цена по убыванию

- **GIVEN** у A действует Session; PostgreSQL доступен
- **AND** A владеет Wishlist W ровно с 3 Items с `price: { "amount": "1500.00", "currency": "RUB" }`: I1 с
  `createdAt` 2026-10-01T10:00:00.000Z, I2 с 2026-10-02T10:00:00.000Z и I3 с 2026-10-02T10:00:00.000Z, у I3 `id`
  больше, чем у I2
- **WHEN** A отправляет `GET /api/wishlists/<id W>/items?sort=priceDesc`
- **THEN** `items` содержит ровно I3, I2, I1 в этом порядке

#### Scenario: Несколько Items без цены по убыванию

- **GIVEN** у A действует Session; PostgreSQL доступен
- **AND** A владеет Wishlist W ровно с 3 Items: P с `price: { "amount": "10.00", "currency": "USD" }`, N1 с
  `price: null` и `createdAt` 2026-10-01T10:00:00.000Z, N2 с `price: null` и `createdAt` 2026-10-02T10:00:00.000Z
- **WHEN** A отправляет `GET /api/wishlists/<id W>/items?sort=priceDesc`
- **THEN** `items` содержит ровно P, N2, N1 в этом порядке

### Requirement: Обход по цене через границы групп

Последовательный обход страниц `GET /api/wishlists/:wishlistId/items` с `sort=priceAsc` либо `sort=priceDesc` по
курсорам SHALL выдать каждый Item Wishlist ровно один раз в порядке выбранной сортировки, в том числе когда граница
страницы проходит между валютами или между Items с ценой и без неё.

#### Scenario: Обход priceAsc по одному Item

- **GIVEN** у A действует Session; PostgreSQL доступен
- **AND** A владеет Wishlist W ровно с 4 Items: R с `price: { "amount": "100.00", "currency": "RUB" }`, E с
  `price: { "amount": "100.00", "currency": "EUR" }`, N1 с `price: null` и `createdAt` 2026-10-01T10:00:00.000Z, N2 с
  `price: null` и `createdAt` 2026-10-02T10:00:00.000Z
- **WHEN** A проходит `GET /api/wishlists/<id W>/items?sort=priceAsc&limit=1`, передавая каждый полученный
  `nextCursor`, пока он не равен `null`
- **THEN** A получает ровно 4 страницы
- **AND** объединение их `items` содержит ровно R, E, N1, N2 в этом порядке

#### Scenario: Обход priceDesc по одному Item

- **GIVEN** у A действует Session; PostgreSQL доступен
- **AND** A владеет Wishlist W ровно с 4 Items: R с `price: { "amount": "100.00", "currency": "RUB" }`, E с
  `price: { "amount": "100.00", "currency": "EUR" }`, N1 с `price: null` и `createdAt` 2026-10-01T10:00:00.000Z, N2 с
  `price: null` и `createdAt` 2026-10-02T10:00:00.000Z
- **WHEN** A проходит `GET /api/wishlists/<id W>/items?sort=priceDesc&limit=1`, передавая каждый полученный
  `nextCursor`, пока он не равен `null`
- **THEN** A получает ровно 4 страницы
- **AND** объединение их `items` содержит ровно R, E, N2, N1 в этом порядке

### Requirement: Отклонение курсора с недопустимой ценой

`GET /api/wishlists/:wishlistId/items` с `sort=priceAsc` либо `sort=priceDesc` SHALL отклонять `cursor`, в котором
`price` не является ни `null`, ни допустимым Item Price, ответом 400 problem+json с `code: REQUEST_VALIDATION_FAILED`
и записью `errors` с `location: "query"`.

#### Scenario: Подделанная цена в курсоре

- **GIVEN** у A действует Session; PostgreSQL доступен; A владеет Wishlist W
- **WHEN** A отправляет `GET /api/wishlists/<id W>/items?sort=priceAsc` с `cursor`, равным base64url от JSON курсора
  `priceAsc` с допустимыми `createdAt` и `id`, где `price` равен одному из значений: `{ "amount": "abc",
"currency": "RUB" }`, `{ "amount": "0", "currency": "RUB" }`, `{ "amount": "1000000.01", "currency": "RUB" }`,
  `{ "amount": "1.999", "currency": "RUB" }`, `{ "amount": "10.00", "currency": "GBP" }` либо
  `{ "amount": "10.00" }`
- **THEN** ответ имеет статус 400, тип `application/problem+json`, `code: REQUEST_VALIDATION_FAILED`
- **AND** `errors` содержит запись с `location: "query"`

## MODIFIED Requirements

### Requirement: Постраничный список Items

`GET /api/wishlists/:wishlistId/items` SHALL выполнять контракт `api-pagination`: размер страницы `limit`, курсор
`cursor` и отказы на неверные query-параметры.

#### Scenario: Продолжение списка Items по курсору

- **GIVEN** у A действует Session; PostgreSQL доступен; A владеет Wishlist W ровно с 3 Items с разными `priority`:
  IH, IM, IL
- **WHEN** A отправляет `GET /api/wishlists/<id W>/items?limit=2`, а затем тот же запрос с `cursor`, равным
  `nextCursor` первого ответа
- **THEN** первый ответ содержит ровно IH, IM и строку `nextCursor`
- **AND** второй ответ содержит ровно IL и `nextCursor: null`

#### Scenario: Неизвестная сортировка списка Items

- **GIVEN** у A действует Session; PostgreSQL доступен; A владеет Wishlist W
- **WHEN** A отправляет `GET /api/wishlists/<id W>/items?sort=title`
- **THEN** ответ имеет статус 400, тип `application/problem+json`, `code: REQUEST_VALIDATION_FAILED`

#### Scenario: Курсор priority с сортировкой по цене

- **GIVEN** у A действует Session; PostgreSQL доступен; A владеет Wishlist W ровно с 2 Items
- **AND** ответ на `GET /api/wishlists/<id W>/items?limit=1` содержит `nextCursor` C
- **WHEN** A отправляет `GET /api/wishlists/<id W>/items?sort=priceAsc&cursor=C`
- **THEN** ответ имеет статус 400, тип `application/problem+json`, `code: REQUEST_VALIDATION_FAILED`
- **AND** `errors` содержит запись с `location: "query"` и `path: ["cursor"]`
