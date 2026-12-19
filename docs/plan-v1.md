# SellerPulse v1: план (шаг 1)

Статус: WB сверено по официальным OpenAPI-спецификациям (зеркало https://github.com/eslazarev/wildberries-sdk/tree/main/specs, обновление 19.12.2026). Ozon: черновик, сверяется со страницами в `docs/ozon/`.

## Решения

- Заказы и продажи WB: `order-feed` (вариант А).
- Ozon: заказы FBS и FBO.
- Валидация: zod в `packages/shared`.
- Telegram: long polling в разработке, webhook при деплое.
- Репозиторий `sellerpulse`, приватный до README и проверки безопасности.

## WB

Общее: заголовок `Authorization`, категории токена (Контент, Аналитика, Отзывы). Token bucket на профиль продавца. 429 отдаёт `X-Ratelimit-Retry`, `X-Ratelimit-Reset`, `X-Ratelimit-Limit`. Ответ 4xx считается как 10 запросов: неверный ключ не повторять.

| Задача           | Метод                                                                                           | Документация                                                         | Лимит                          | Поля                                                                                                                                                                                       |
| ---------------- | ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Проверка ключа   | `GET /ping` на content-api, seller-analytics-api, feedbacks-api                                 | https://dev.wildberries.ru/openapi/api-information                   | 3 за 30 с на хост              | проверка токена и категории                                                                                                                                                                |
| Имя магазина     | `GET https://common-api.wildberries.ru/api/v1/seller-info`                                      | https://dev.wildberries.ru/openapi/api-information                   | 1/мин, всплеск 10              | `name`, `sid`                                                                                                                                                                              |
| Товары           | `POST https://content-api.wildberries.ru/content/v2/get/cards/list`                             | https://dev.wildberries.ru/openapi/work-with-products                | ~100/мин (сверить: 80 или 100) | `nmID`, `vendorCode`, `title`, `brand`, `subjectName`, `photos`, `sizes[].skus`, `updatedAt`; курсор `updatedAt`+`nmID`, `limit` ≤ 100                                                     |
| Остатки          | `POST https://seller-analytics-api.wildberries.ru/api/analytics/v1/stocks-report/wb-warehouses` | https://dev.wildberries.ru/openapi/analytics                         | 3/мин, интервал 20 с           | `nmId`, `chrtId`, `warehouseId`, `warehouseName`, `quantity`, `inWayToClient`, `inWayFromClient`; `offset`/`limit` ≤ 250000                                                                |
| Заказы и продажи | `POST https://seller-analytics-api.wildberries.ru/api/analytics/v1/order-feed`                  | https://dev.wildberries.ru/openapi/analytics (точный якорь: сверить) | 1/мин                          | `srid`, `nmId`, `chrtId`, `status`, `cancelType`, `sellerPrice`, `createdAt`, `updatedAt`, `warehouseName`; `selectedPeriod` ≤ 31 дня, `pagination.snapshotTime`+`offset`, `limit` ≤ 10000 |
| Отзывы           | `GET https://feedbacks-api.wildberries.ru/api/v1/feedbacks`                                     | https://dev.wildberries.ru/openapi/user-communication                | 3/с, всплеск 6                 | `id`, `text`, `pros`, `cons`, `productValuation`, `createdDate`, `answer`, `productDetails`, `userName`; `isAnswered`, `take` ≤ 5000, `skip`                                               |

## Ozon (не проверено)

Хост `https://api-seller.ozon.ru`, заголовки `Client-Id`, `Api-Key`.

| Задача         | Метод                                                 | Статус       |
| -------------- | ----------------------------------------------------- | ------------ |
| Проверка ключа | `POST /v1/roles` или `/v1/seller/info`                | не проверено |
| Товары         | `POST /v3/product/list`, `POST /v3/product/info/list` | не проверено |
| Остатки        | `POST /v4/product/info/stocks`                        | не проверено |
| Заказы FBS     | `POST /v3/posting/fbs/list`                           | не проверено |
| Заказы FBO     | `POST /v2/posting/fbo/list`                           | не проверено |
| Выручка        | `POST /v1/analytics/data`                             | не проверено |
| Отзывы         | `POST /v1/review/list` (нужна подписка)               | не проверено |

## Схема базы

User, EmailToken, RefreshToken (familyId для ротации), Shop (ключ: cipher + iv + authTag), SyncState (shopId+entity, cursor), Product, Stock, Order (уникально shopId+externalId), Review, AiDraft, TelegramLink, TelegramLinkToken, NotificationSettings, Notification (dedupKey, sendAfter).

## Сервисы

web (Next.js) → api (NestJS) → PostgreSQL; api и worker ↔ Redis; worker: очереди sync и notify, свой token bucket в Redis по ключу «магазин + категория»; mock-marketplaces (порт WB, порт Ozon); mailpit; DeepSeek из api.
