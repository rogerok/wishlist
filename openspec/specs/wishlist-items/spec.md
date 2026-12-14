# wishlist-items Specification

## Purpose

Определяет контракт Wishlist Item, его сохранение и пять маршрутов под `/api/wishlists/:wishlistId/items`. Item
наследует права родительского Wishlist: создавать, менять и удалять Items может только владелец Wishlist, читать их
может тот, кому виден Wishlist. Список следует контракту `api-pagination` и поддерживает пресеты `priority` (по
умолчанию), `priceAsc` и `priceDesc`.

Тело create и PUT содержит каждый ключ контракта, необязательное значение равно `null`
([ADR-0007](../../../docs/adr/0007-request-body-contains-every-field.md)).

## Requirements

### Requirement: Нормализация title Item

Входной контракт Wishlist Item SHALL удалять пробелы по краям `title` перед проверкой длины от 1 до 255 символов.

#### Scenario: Границы title Item после trim

- **WHEN** входной контракт Item декодирует `title` из 1 либо 255 символов `a`, окружённых пробелами
- **THEN** результат содержит ровно переданные символы `a` без крайних пробелов

### Requirement: Нормализация comment

Входной контракт Wishlist Item SHALL преобразовывать `null` и пустой после trim `comment` в `null`, а непустую строку в
строку без крайних пробелов длиной до 1000 символов.

#### Scenario: Пустой comment

- **WHEN** входной контракт Item декодирует `comment`: `null`, `""` либо `"   "`
- **THEN** результат содержит `comment: null`

#### Scenario: Непустой comment

- **WHEN** входной контракт Item декодирует `comment` из 1 либо 1000 символов `a`, окружённых пробелами
- **THEN** результат содержит ровно переданные символы `a`

### Requirement: Контракт sourceUrl

Входной контракт Wishlist Item SHALL декодировать `sourceUrl` в `null`, если значение равно `null` или пусто после trim,
а иначе в строку без крайних пробелов, которая является абсолютным URL со схемой `https` и начинается с `https://` в
нижнем регистре, без логина и пароля, длиной до 2048 символов.

#### Scenario: Пустой sourceUrl

- **WHEN** входной контракт Item декодирует `sourceUrl`: `null`, `""` либо `"   "`
- **THEN** результат содержит `sourceUrl: null`

#### Scenario: Допустимый sourceUrl

- **WHEN** входной контракт Item декодирует `sourceUrl` `"  https://shop.example/item?id=1  "` либо строку `https://`
  длиной ровно 2048 символов
- **THEN** результат содержит переданный URL без крайних пробелов

### Requirement: Значения priority

Входной контракт Wishlist Item SHALL принимать `priority` только из значений `low`, `medium`, `high`.

#### Scenario: Допустимые priority

- **WHEN** входной контракт Item декодирует `priority` `"low"`, `"medium"` либо `"high"`
- **THEN** результат содержит переданное значение

### Requirement: Контракт Item Price

Входной контракт Wishlist Item SHALL принимать `price` как `null` либо объект ровно из полей `amount` и `currency`, где
`amount` является строкой из десятичных цифр без ведущих нулей с не более чем 2 знаками после точки, со значением больше 0
и не больше 1 000 000, а `currency` равна `RUB`, `EUR` либо `USD`.

#### Scenario: Пустая цена

- **WHEN** входной контракт Item декодирует `price: null`
- **THEN** результат содержит `price: null`

#### Scenario: Границы суммы

- **WHEN** входной контракт Item декодирует `price` с `currency: "RUB"` и `amount` `"0.01"`, `"0.5"`, `"5"`, `"19.9"`,
  `"1000000"` либо `"1000000.00"`
- **THEN** результат содержит цену с той же суммой и `currency: "RUB"`

#### Scenario: Валюты

- **WHEN** входной контракт Item декодирует `price` с `amount: "10"` и `currency` `"RUB"`, `"EUR"` либо `"USD"`
- **THEN** результат содержит переданную валюту

### Requirement: Сумма в ответе с двумя знаками

Ответ API с Wishlist Item SHALL представлять `price.amount` строкой ровно с 2 знаками после точки.

#### Scenario: Сумма дополняется нулями

- **GIVEN** у A действует Session; PostgreSQL доступен; A владеет Wishlist W
- **WHEN** A создаёт в W Item с `price` `{ "amount": "19.9", "currency": "EUR" }` либо
  `{ "amount": "5", "currency": "EUR" }`
- **THEN** `price` в ответе равна `{ "amount": "19.90", "currency": "EUR" }` либо
  `{ "amount": "5.00", "currency": "EUR" }` соответственно

### Requirement: Создание Item в своём Wishlist

При действующей Session успешный `POST /api/wishlists/:wishlistId/items` владельца Wishlist SHALL сохранять один новый
Item в этом Wishlist с нормализованными значениями тела.

#### Scenario: Item только с title

- **GIVEN** у A действует Session; PostgreSQL доступен; A владеет Wishlist W без Items; других Items нет
- **WHEN** A отправляет `POST /api/wishlists/<id W>/items` с
  `{ "title": "  Book  ", "sourceUrl": null, "price": null, "priority": "medium", "comment": null }`
- **THEN** в БД ровно 1 Item: он принадлежит W и имеет `title: "Book"`, `sourceUrl: null`, `price: null`,
  `priority: "medium"`, `comment: null`

#### Scenario: Item со всеми полями

- **GIVEN** у A действует Session; PostgreSQL доступен; A владеет Wishlist W без Items; других Items нет
- **WHEN** A отправляет `POST /api/wishlists/<id W>/items` с
  `{ "title": "Lamp", "sourceUrl": "https://shop.example/lamp", "price": { "amount": "1999.5", "currency": "RUB" }, "priority": "high", "comment": "  white  " }`
- **THEN** в БД ровно 1 Item: он принадлежит W и имеет `title: "Lamp"`, `sourceUrl: "https://shop.example/lamp"`,
  `price` `{ "amount": "1999.50", "currency": "RUB" }`, `priority: "high"`, `comment: "white"`

### Requirement: Представление Item

Ответ 201 на `POST /api/wishlists/:wishlistId/items` и каждый Item в ответах чтения, списка и `PUT` SHALL содержать
ровно 9 полей: `id`, `wishlistId`, `title`, `sourceUrl`, `price`, `priority`, `comment`, `createdAt`, `updatedAt`;
timestamps представлены строками ISO 8601.

#### Scenario: Ответ create соответствует записи

- **GIVEN** у A действует Session; PostgreSQL доступен; A владеет Wishlist W
- **WHEN** A отправляет `POST /api/wishlists/<id W>/items` с
  `{ "title": "Lamp", "sourceUrl": null, "price": { "amount": "10", "currency": "USD" }, "priority": "low", "comment": null }`
- **THEN** API отвечает 201 с JSON ровно из 9 полей сохранённого Item
- **AND** JSON содержит `wishlistId` W, `title: "Lamp"`, `sourceUrl: null`,
  `price: { "amount": "10.00", "currency": "USD" }`, `priority: "low"`, `comment: null`
- **AND** `createdAt` и `updatedAt` являются строками ISO 8601, соответствующими записи Item

### Requirement: Чтение Items доступного Wishlist

При действующей Session `GET /api/wishlists/:wishlistId/items` и `GET /api/wishlists/:wishlistId/items/:itemId` SHALL
отдавать Items Wishlist, который User может прочитать: свой Wishlist любой visibility либо чужой Public Wishlist.

#### Scenario: Владелец читает Items своего Private Wishlist

- **GIVEN** у A действует Session; PostgreSQL доступен; A владеет Private Wishlist W ровно с 1 Item I
- **WHEN** A отправляет `GET /api/wishlists/<id W>/items` либо `GET /api/wishlists/<id W>/items/<id I>`
- **THEN** API отвечает 200
- **AND** список содержит ровно I, а чтение одного Item отдаёт I

#### Scenario: Посетитель читает Items чужого Public Wishlist

- **GIVEN** A владеет Public Wishlist W ровно с 1 Item I со всеми заполненными полями; B отличается от A и имеет
  действующую Session; PostgreSQL доступен
- **WHEN** B отправляет `GET /api/wishlists/<id W>/items` либо `GET /api/wishlists/<id W>/items/<id I>`
- **THEN** API отвечает 200
- **AND** I в ответе содержит те же 9 полей и значения, что видит A

### Requirement: Список содержит только Items этого Wishlist

`GET /api/wishlists/:wishlistId/items` SHALL выдавать в `items` все Items указанного Wishlist и ни одного Item другого
Wishlist.

#### Scenario: Items соседних Wishlist не попадают в список

- **GIVEN** у A действует Session; PostgreSQL доступен
- **AND** A владеет Wishlist W ровно с 2 Items и Wishlist V ровно с 1 Item; B владеет Public Wishlist U ровно с 1 Item
- **WHEN** A отправляет `GET /api/wishlists/<id W>/items`
- **THEN** `items` содержит ровно 2 Items W

### Requirement: Сортировка priority

`GET /api/wishlists/:wishlistId/items` без `sort` и с `sort=priority` SHALL упорядочивать Items от `priority: high` к
`priority: low`, при равном `priority` от более позднего `createdAt` к более раннему, а при равном `createdAt` по `id` по
убыванию.

#### Scenario: Разные priority

- **GIVEN** у A действует Session; PostgreSQL доступен
- **AND** A владеет Wishlist W ровно с 3 Items: IL с `priority: low`, IM с `priority: medium`, IH с `priority: high`,
  созданными в порядке IH, IM, IL: самый новый IL, и порядок по одному `createdAt` даёт другой ответ
- **WHEN** A отправляет `GET /api/wishlists/<id W>/items` без `sort` либо с `sort=priority`
- **THEN** `items` содержит ровно IH, IM, IL в этом порядке

#### Scenario: Равный priority

- **GIVEN** у A действует Session; PostgreSQL доступен
- **AND** A владеет Wishlist W ровно с 3 Items с `priority: medium`: I1 с `createdAt` 2026-10-01T10:00:00.000Z, I2 с
  2026-10-02T10:00:00.000Z и I3 с 2026-10-02T10:00:00.000Z, у I3 `id` больше, чем у I2
- **WHEN** A отправляет `GET /api/wishlists/<id W>/items`
- **THEN** `items` содержит ровно I3, I2, I1 в этом порядке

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

### Requirement: Чтение Items без исходящих запросов

Чтение и список Wishlist Items SHALL выполняться без исходящих сетевых запросов, в том числе по `sourceUrl`.

#### Scenario: Посетитель читает Item с sourceUrl

- **GIVEN** A владеет Public Wishlist W ровно с 1 Item I с `sourceUrl: "https://shop.example/lamp"`; B отличается от A
  и имеет действующую Session; PostgreSQL доступен; глобальный `fetch` подменён шпионом
- **WHEN** B отправляет `GET /api/wishlists/<id W>/items` и `GET /api/wishlists/<id W>/items/<id I>`
- **THEN** оба ответа имеют статус 200
- **AND** шпион `fetch` не вызван ни разу

### Requirement: Изменение своего Item

При действующей Session успешный `PUT /api/wishlists/:wishlistId/items/:itemId` владельца Wishlist SHALL заменять
`title`, `sourceUrl`, `price`, `priority` и `comment` Item нормализованными значениями тела, сохраняя его `id`,
`wishlistId` и `createdAt` и не изменяя другие Items.

#### Scenario: Владелец меняет все поля Item

- **GIVEN** у A действует Session; PostgreSQL доступен
- **AND** A владеет Wishlist W ровно с 2 Items: I с `title: "Book"`, `sourceUrl: null`, `price: null`,
  `priority: "medium"`, `comment: null` и J с известными полями; других Items нет
- **WHEN** A отправляет `PUT /api/wishlists/<id W>/items/<id I>` с
  `{ "title": "  Lamp  ", "sourceUrl": "https://shop.example/lamp", "price": { "amount": "10", "currency": "EUR" }, "priority": "high", "comment": "white" }`
- **THEN** API отвечает 200 с Item из 9 полей
- **AND** I имеет прежние `id`, `wishlistId` и `createdAt`, `title: "Lamp"`, `sourceUrl: "https://shop.example/lamp"`,
  `price` `{ "amount": "10.00", "currency": "EUR" }`, `priority: "high"`, `comment: "white"`
- **AND** все поля J остаются прежними

#### Scenario: Сброс цены

- **GIVEN** у A действует Session; PostgreSQL доступен; A владеет Wishlist W с Item I с
  `price` `{ "amount": "10.00", "currency": "EUR" }`
- **WHEN** A отправляет `PUT /api/wishlists/<id W>/items/<id I>` с
  `{ "title": "Lamp", "sourceUrl": null, "price": null, "priority": "medium", "comment": null }`
- **THEN** API отвечает 200
- **AND** I имеет `price: null`

### Requirement: Время изменения Item

Успешный `PUT /api/wishlists/:wishlistId/items/:itemId` SHALL записывать в `updatedAt` Item время начала транзакции
PostgreSQL, оставляя `createdAt` Item прежним.

#### Scenario: updatedAt Item сдвигается, createdAt нет

- **GIVEN** у A действует Session; PostgreSQL доступен
- **AND** A владеет Wishlist W с Item I, вставленным прямым SQL с `createdAt` и `updatedAt`, равными
  `2026-01-01T00:00:00.000Z`
- **WHEN** A отправляет `PUT /api/wishlists/<id W>/items/<id I>` с
  `{ "title": "Lamp", "sourceUrl": null, "price": null, "priority": "medium", "comment": null }`
- **THEN** `createdAt` I равен `2026-01-01T00:00:00.000Z`
- **AND** `updatedAt` I позже `2026-01-01T00:00:00.000Z`

### Requirement: Запись Item не меняет Wishlist

Успешные `POST`, `PUT` и `DELETE` Items SHALL оставлять все поля родительского Wishlist прежними, включая `updatedAt`.

#### Scenario: updatedAt Wishlist после записи Item

- **GIVEN** у A действует Session; PostgreSQL доступен; A владеет Wishlist W, вставленным прямым SQL с `updatedAt`
  `2026-01-01T00:00:00.000Z`, и Item I в W
- **WHEN** A отправляет `POST /api/wishlists/<id W>/items` с минимальным телом, `PUT` I либо `DELETE` I
- **THEN** запрос завершается успешно
- **AND** все поля W остаются прежними, включая `updatedAt: 2026-01-01T00:00:00.000Z`

### Requirement: Удаление своего Item

При действующей Session `DELETE /api/wishlists/:wishlistId/items/:itemId` владельца Wishlist SHALL безвозвратно
удалять этот Item и отвечать 204 без тела, не изменяя другие Items.

#### Scenario: Владелец удаляет Item

- **GIVEN** у A действует Session; PostgreSQL доступен
- **AND** A владеет Wishlist W ровно с 2 Items I и J с известными полями; B владеет Wishlist U ровно с 1 Item K с
  известными полями; других Items нет
- **WHEN** A отправляет `DELETE /api/wishlists/<id W>/items/<id I>`
- **THEN** ответ имеет статус 204 и пустое тело
- **AND** в БД ровно 2 Items: J и K с прежними полями

### Requirement: Отказ записи в чужой Public Wishlist

При действующей Session `POST /api/wishlists/:wishlistId/items`, `PUT` и `DELETE /api/wishlists/:wishlistId/items/:itemId`
для Public Wishlist другого User SHALL отвечать 403 problem+json с телом ровно из полей `code: WISHLIST_FORBIDDEN`,
`detail: You cannot modify this wishlist`, `status: 403`, `title: Wishlist forbidden`, `type: /errors/wishlist-forbidden`,
`id` Wishlist и `instance`, равного пути запроса, не изменяя данных.

#### Scenario: POST в чужой Public Wishlist

- **GIVEN** A владеет Public Wishlist W без Items; B отличается от A и имеет действующую Session; PostgreSQL доступен
- **WHEN** B отправляет `POST /api/wishlists/<id W>/items` с
  `{ "title": "Book", "sourceUrl": null, "price": null, "priority": "medium", "comment": null }`
- **THEN** ответ имеет статус 403, тип `application/problem+json`, `code: WISHLIST_FORBIDDEN`, `id: <id W>`,
  `instance: /api/wishlists/<id W>/items`
- **AND** остальные поля JSON равны `detail: You cannot modify this wishlist`, `status: 403`,
  `title: Wishlist forbidden`, `type: /errors/wishlist-forbidden`; других полей нет
- **AND** у W ровно 0 Items

#### Scenario: PUT и DELETE Item чужого Public Wishlist

- **GIVEN** A владеет Public Wishlist W с Item I с известными полями; B отличается от A и имеет действующую Session;
  PostgreSQL доступен
- **WHEN** B отправляет `DELETE /api/wishlists/<id W>/items/<id I>` либо `PUT /api/wishlists/<id W>/items/<id I>` с
  `{ "title": "Hacked", "sourceUrl": null, "price": null, "priority": "low", "comment": null }`
- **THEN** ответ имеет статус 403, тип `application/problem+json`, `code: WISHLIST_FORBIDDEN`, `id: <id W>`,
  `instance: /api/wishlists/<id W>/items/<id I>`
- **AND** I существует с прежними полями

#### Scenario: Запись в чужой Public Wishlist с отсутствующим Item

- **GIVEN** A владеет Public Wishlist W; UUID X не принадлежит ни одному Item; B отличается от A и имеет действующую
  Session; PostgreSQL доступен
- **WHEN** B отправляет `DELETE /api/wishlists/<id W>/items/<X>`
- **THEN** ответ имеет статус 403 и `code: WISHLIST_FORBIDDEN`

### Requirement: Неразличимость скрытого и отсутствующего Wishlist для Items

При действующей Session все пять маршрутов `/api/wishlists/:wishlistId/items` для чужого Private Wishlist и отсутствующего
UUID Wishlist SHALL отвечать одинаковым 404 problem+json с телом ровно из полей `code: WISHLIST_NOT_FOUND`,
`detail: The requested wishlist does not exist`, `status: 404`, `title: Wishlist not found`,
`type: /errors/wishlist-not-found`, `id` Wishlist и `instance`, равного пути запроса, не изменяя данных.

#### Scenario: Маршруты Items чужого Private Wishlist

- **GIVEN** A владеет Private Wishlist W с Item I с известными полями; B отличается от A и имеет действующую Session;
  PostgreSQL доступен
- **WHEN** B отправляет `GET /api/wishlists/<id W>/items`, `GET`, `PUT` либо `DELETE /api/wishlists/<id W>/items/<id I>`
  либо `POST /api/wishlists/<id W>/items`, с телом
  `{ "title": "Hacked", "sourceUrl": null, "price": null, "priority": "low", "comment": null }` для `POST` и `PUT`
- **THEN** ответ имеет статус 404, тип `application/problem+json`, `code: WISHLIST_NOT_FOUND`, `id: <id W>` и
  `instance`, равный пути запроса
- **AND** остальные поля JSON равны `detail: The requested wishlist does not exist`, `status: 404`,
  `title: Wishlist not found`, `type: /errors/wishlist-not-found`; других полей нет
- **AND** у W ровно 1 Item: I с прежними полями

#### Scenario: Одинаковое тело 404 для одного Wishlist

- **GIVEN** у B действует Session; прежний `GET /api/wishlists/<X>/items` B на чужой Private Wishlist с UUID X дал тело
  R; затем владелец удалил Wishlist X; PostgreSQL доступен
- **WHEN** B повторяет тот же `GET /api/wishlists/<X>/items`
- **THEN** ответ имеет статус 404 и тип `application/problem+json`, а полное JSON-тело точно равно R

### Requirement: Отсутствующий Item в доступном Wishlist

При действующей Session `GET`, `PUT` и `DELETE /api/wishlists/:wishlistId/items/:itemId` для Wishlist, который User может
прочитать (`GET`) либо которым владеет (`PUT`, `DELETE`), и `itemId`, которого нет среди Items этого Wishlist, SHALL отвечать 404 problem+json с телом ровно из
полей `code: WISHLIST_ITEM_NOT_FOUND`, `detail: The requested wishlist item does not exist`, `status: 404`,
`title: Wishlist item not found`, `type: /errors/wishlist-item-not-found`, запрошенного `id` Item и `instance`, равного
пути запроса.

#### Scenario: Item другого Wishlist

- **GIVEN** у A действует Session; PostgreSQL доступен; A владеет Wishlist W без Items и Wishlist V с Item J
- **WHEN** A отправляет `GET`, `PUT` с
  `{ "title": "Lamp", "sourceUrl": null, "price": null, "priority": "medium", "comment": null }` либо `DELETE`
  `/api/wishlists/<id W>/items/<id J>`
- **THEN** ответ имеет статус 404, тип `application/problem+json`, `code: WISHLIST_ITEM_NOT_FOUND`, `id: <id J>`,
  `instance: /api/wishlists/<id W>/items/<id J>`
- **AND** остальные поля JSON равны `detail: The requested wishlist item does not exist`, `status: 404`,
  `title: Wishlist item not found`, `type: /errors/wishlist-item-not-found`; других полей нет
- **AND** J существует с прежними полями и принадлежит V

#### Scenario: Повторный DELETE Item владельца

- **GIVEN** у A действует Session; PostgreSQL доступен; A владеет Wishlist W; A уже удалил Item I через
  `DELETE /api/wishlists/<id W>/items/<id I>`
- **WHEN** A снова отправляет `DELETE /api/wishlists/<id W>/items/<id I>`
- **THEN** ответ имеет статус 404, `code: WISHLIST_ITEM_NOT_FOUND`, `id: <id I>`

#### Scenario: Посетитель читает отсутствующий Item

- **GIVEN** A владеет Public Wishlist W; UUID X не принадлежит ни одному Item; B отличается от A и имеет действующую
  Session; PostgreSQL доступен
- **WHEN** B отправляет `GET /api/wishlists/<id W>/items/<X>`
- **THEN** ответ имеет статус 404, `code: WISHLIST_ITEM_NOT_FOUND`, `id: <X>`

### Requirement: Валидация id в маршрутах Items

При действующей Session API SHALL отклонять маршруты `/api/wishlists/:wishlistId/items` с невалидным UUID в `wishlistId`
либо `itemId` ответом 400 problem+json с `code: REQUEST_VALIDATION_FAILED` и `instance`, равным пути запроса.

#### Scenario: Невалидный UUID в пути Items

- **GIVEN** у A действует Session; PostgreSQL доступен; A владеет Wishlist W с Item I
- **WHEN** A отправляет `GET /api/wishlists/not-a-uuid/items` либо `DELETE /api/wishlists/<id W>/items/not-a-uuid`
- **THEN** ответ имеет статус 400, тип `application/problem+json`, `code: REQUEST_VALIDATION_FAILED` и `instance`,
  равный пути запроса

### Requirement: Отклонение невалидного тела Item

При действующей Session API SHALL отклонять `POST /api/wishlists/:wishlistId/items` и
`PUT /api/wishlists/:wishlistId/items/:itemId` с невалидными или отсутствующими полями либо лишними свойствами ответом
400 problem+json с `code: REQUEST_VALIDATION_FAILED` и `instance`, равным пути запроса, не изменяя данных.

#### Scenario: Невалидное поле Item

- **GIVEN** у A действует Session; PostgreSQL доступен; A владеет Wishlist W ровно с 1 Item I с известными полями
- **WHEN** A отправляет `POST /api/wishlists/<id W>/items` либо `PUT /api/wishlists/<id W>/items/<id I>` с одним из
  невалидных тел из матрицы ниже
- **THEN** ответ имеет статус 400, тип `application/problem+json`, `code: REQUEST_VALIDATION_FAILED`
- **AND** у W ровно 1 Item: I с прежними полями

Для каждой строки меняется только указанное поле; остальные поля равны
`{ "title": "Book", "sourceUrl": null, "price": null, "priority": "medium", "comment": null }`. Строки `price.amount` и
`price.currency` меняют одно поле в `{ "amount": "10", "currency": "RUB" }`.

| Поле             | Невалидные значения                                                                                                                                                                                                           |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `title`          | отсутствие, `null`, 42, `""`, `"   "`, 256 символов `a` после trim                                                                                                                                                            |
| `sourceUrl`      | отсутствие, 42, `"http://shop.example"`, `"HTTPS://shop.example"`, `"https:shop.example"`, `"ftp://shop.example"`, `"javascript:alert(1)"`, `"https://"`, `"shop.example"`, `"https://user:pass@shop.example"`, 2049 символов |
| `price`          | отсутствие, 42, `"10"`, `{}`, `{ "amount": "10" }`, `{ "currency": "RUB" }`, `{ "amount": "10", "currency": "RUB", "extra": 1 }`                                                                                              |
| `price.amount`   | `null`, 10, `"0"`, `"0.00"`, `"-1"`, `"1000000.01"`, `"19.999"`, `"1e3"`, `"007"`, `".5"`, `"19."`, `" 19.99"`, `"1 000"`, `"19,99"`                                                                                          |
| `price.currency` | `null`, 42, `"rub"`, `"GBP"`                                                                                                                                                                                                  |
| `priority`       | отсутствие, `null`, 42, `"MEDIUM"`, `"urgent"`                                                                                                                                                                                |
| `comment`        | отсутствие, 42, 1001 символ `a` после trim                                                                                                                                                                                    |

#### Scenario: Клиент передаёт серверные поля Item

- **GIVEN** у A действует Session; PostgreSQL доступен; A владеет Wishlist W ровно с 1 Item I с известными полями и
  Wishlist V
- **WHEN** A отправляет `POST /api/wishlists/<id W>/items` либо `PUT /api/wishlists/<id W>/items/<id I>` с телом
  `{ "title": "Book", "sourceUrl": null, "price": null, "priority": "medium", "comment": null }` и лишним
  `wishlistId` V, `id`, `createdAt`, `updatedAt` либо произвольным полем
- **THEN** ответ имеет статус 400, тип `application/problem+json`, `code: REQUEST_VALIDATION_FAILED`
- **AND** у W ровно 1 Item: I с прежними полями; у V ровно 0 Items

### Requirement: Session обязательна для маршрутов Items

API SHALL отвечать 401 problem+json с `code: AUTH_INVALID_SESSION` и `instance`, равным пути запроса без query, на все
пять маршрутов `/api/wishlists/:wishlistId/items` без действующей Session.

#### Scenario: Маршруты Items без действующей Session

- **GIVEN** существует Wishlist W с Item I с известными полями; PostgreSQL доступен; cookie `wishlist_session`
  отсутствует, повреждена, не соответствует Session либо соответствует истекшей Session
- **WHEN** клиент отправляет `GET /api/wishlists/<id W>/items?source=test` либо `DELETE`
  `/api/wishlists/<id W>/items/<id I>?source=test`
- **THEN** ответ имеет статус 401, тип `application/problem+json`, `code: AUTH_INVALID_SESSION` и `instance`, равный
  пути запроса без `?source=test`
- **AND** I существует с прежними полями

### Requirement: Технические отказы Items

API SHALL отвечать на технические отказы маршрутов `/api/wishlists/:wishlistId/items` по существующему контракту
`api-errors`.

#### Scenario: Временный отказ создания Item

- **GIVEN** у A действует Session; аутентификация завершается успешно; A владеет Wishlist W; persistence создания Item
  отказывает временно
- **WHEN** A отправляет `POST /api/wishlists/<id W>/items` с минимальным телом
- **THEN** API отвечает 503 problem+json по `api-errors`, с `instance: /api/wishlists/<id W>/items`

#### Scenario: Временный отказ списка Items

- **GIVEN** у A действует Session; аутентификация завершается успешно; A владеет Wishlist W; persistence списка Items
  отказывает временно
- **WHEN** A отправляет `GET /api/wishlists/<id W>/items`
- **THEN** API отвечает 503 problem+json по `api-errors`, с `instance: /api/wishlists/<id W>/items`

### Requirement: Ограничения сохранённых полей Item

Persistence Wishlist Item SHALL отклонять запись с `title` NULL, пустым после btrim или длиннее 255; непустым
`comment` длиннее 1000 либо пустым после btrim; `source_url` не с `https://` либо длиннее 2048; `priority` вне 1–3 либо
NULL; суммой без валюты или валютой без суммы; суммой не больше 0 или больше 1 000 000; валютой вне `RUB`, `EUR`, `USD`.

#### Scenario: Прямая запись Item нарушает контракт

- **GIVEN** существует Wishlist W; PostgreSQL доступен; в БД ровно 0 Items
- **WHEN** прямая вставка Item в W содержит одно нарушение ограничения при остальных допустимых полях
- **THEN** PostgreSQL отклоняет вставку
- **AND** в БД остаётся ровно 0 Items

### Requirement: Удаление Wishlist удаляет его Items

Persistence Wishlist Item SHALL удалять все Items удаляемого Wishlist, сохраняя Items остальных Wishlist без изменений.

#### Scenario: Каскадное удаление Wishlist

- **GIVEN** A владеет Wishlist W ровно с 2 Items и Wishlist V ровно с 1 Item K с известными полями; других Items нет;
  PostgreSQL доступен
- **WHEN** A удаляет W через `DELETE /api/wishlists/<id W>`
- **THEN** Items W отсутствуют
- **AND** в БД ровно 1 Item: K с прежними полями
