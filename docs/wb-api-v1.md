# WB API: что используем в v1

Источник: официальные OpenAPI-спецификации WB из зеркала
https://github.com/eslazarev/wildberries-sdk (коммит `2f62fec`, 19.12.2026), файлы
`specs/01-general.yaml`, `02-items.yaml`, `09-communications.yaml`, `11-analytics.yaml`.
Сайт dev.wildberries.ru не открывается для автоматических запросов; страницы разделов:
https://dev.wildberries.ru/openapi/api-information,
https://dev.wildberries.ru/openapi/work-with-products,
https://dev.wildberries.ru/openapi/analytics,
https://dev.wildberries.ru/openapi/user-communication.

## Общие правила

- Ключ в заголовке `Authorization` (security scheme `HeaderApiKey`).
- Лимиты: token bucket на профиль продавца. `X-Ratelimit-Remaining` во всех ответах, кроме 429.
  В ответе 429: `X-Ratelimit-Retry` (через сколько секунд повторить), `X-Ratelimit-Limit` (всплеск),
  `X-Ratelimit-Reset` (через сколько секунд всплеск восстановится).
- Один ответ 4XX учитывается как 10 запросов.
- Ошибки 401 и 429: `application/problem+json` с полями `title`, `detail`, `code`, `requestId`,
  `origin`, `status`, `statusText`, `timestamp`.

## Методы

| Хост                 | Метод                                                                | Лимит (период / интервал / всплеск)                  |
| -------------------- | -------------------------------------------------------------------- | ---------------------------------------------------- |
| любой из нужных      | `GET /ping` → `{ TS, Status: "OK" }`                                 | 30 с, 3 запроса / 10 с / 99, отдельно на каждый хост |
| common-api           | `GET /api/v1/seller-info` → `{ name, sid, tin, tradeMark, country }` | 1 мин / 1 мин / 10                                   |
| content-api          | `POST /content/v2/get/cards/list`                                    | 1 мин, 80 / 750 мс / 5                               |
| seller-analytics-api | `POST /api/analytics/v1/stocks-report/wb-warehouses`                 | 1 мин, 3 / 20 с / 1                                  |
| seller-analytics-api | `POST /api/analytics/v1/order-feed`                                  | 1 мин / 1 мин / 1                                    |
| feedbacks-api        | `GET /api/v1/feedbacks`                                              | категория «Вопросы и отзывы»: 1 с, 3 / 333 мс / 6    |

### cards/list

Тело `settings.sort.ascending`, `settings.filter` (`withPhoto` −1/0/1/2, `textSearch`, …),
`settings.cursor` (`limit` ≤ 100, по умолчанию 10; `updatedAt`, `nmID`).
Ответ `cards[]` (`nmID`, `imtID`, `vendorCode`, `brand`, `title`, `subjectName`, `photos`,
`sizes[]{chrtID, techSize, wbSize, skus[]}`, `createdAt`, `updatedAt`, …) и
`cursor{updatedAt, nmID, total}`. Пагинация: копировать `updatedAt` и `nmID` из ответа в запрос,
пока `total` < `limit`. Для новых изменений: сортировка по возрастанию и сохранённый курсор.

### stocks-report/wb-warehouses

Тело `nmIds` (≤ 1000), `chrtIds`, `limit` (≤ 250000), `offset`. Ответ
`data.items[]{nmId, chrtId, warehouseId, warehouseName, regionName, quantity, inWayToClient, inWayFromClient}`,
204 — нет данных. Данные обновляются раз в 30 минут. 1 строка = 1 размер на 1 складе WB.

### order-feed

Тело `selectedPeriod{start, end?}` (по дате текущего статуса, не раньше 31 суток назад),
фильтры `nmIds`, `subjectIds`, `brandNames`, `tagIds`, `pagination{snapshotTime?, offset, limit ≤ 10000, по умолчанию 50}`.
Ответ `data{snapshotTime, currency, orders[]}`; заказ: `nmId`, `chrtId`, `srid`, `createdAt`,
`updatedAt` (время текущего статуса), `status` (`created|buyout|cancel|return|returnDefective`),
`cancelType?` (`app|receipt|expire|other`), `warehouseName`, `warehouseRegion`, `isMp`,
`destinationCity`, `destinationDistrict`, `sellerPrice`, `isB2b`.
Сортировка от нового статуса к старому. В пределах одной выборки передавать один `snapshotTime`.

### feedbacks

Query: `isAnswered` (обязательный), `take` (≤ 5000, обязательный), `skip` (≤ 199990, обязательный),
`nmId`, `order` (`dateAsc|dateDesc`), `dateFrom`, `dateTo` (Unix). Ответ
`data{countUnanswered, countArchive, feedbacks[]}`, `error`, `errorText`, `additionalErrors`.
Отзыв: `id`, `text`, `pros`, `cons`, `productValuation`, `createdDate`, `answer{text, state, editable}|null`,
`state`, `productDetails{nmId, imtId, productName, supplierArticle, supplierName, brandName, size}`, `userName`, …

## Не проверено (допущения mock-сервера)

- Ответ `/ping`, когда категория токена не подходит к хосту: в спецификации описан только смысл
  проверки. Mock отвечает 401 с `detail: "token scope not allowed"`.
- Точный текст ошибок 400 и 500: mock использует форму из спецификации, тексты свои.
