# Mock-сервер маркетплейсов

`apps/mock-marketplaces` повторяет нужные методы Seller API на вымышленных данных.
Методы и поля: [wb-api-v1.md](wb-api-v1.md). Ozon: будет добавлен после сверки с `docs/ozon/`.

## Адреса

Каждый хост WB — префикс пути на порту 4010. Клиент берёт адрес из env, поэтому для
настоящего API достаточно поменять переменные.

| Переменная             | Mock                                         | Настоящий API                                 |
| ---------------------- | -------------------------------------------- | --------------------------------------------- |
| `WB_COMMON_API_URL`    | `http://localhost:4010/common-api`           | `https://common-api.wildberries.ru`           |
| `WB_CONTENT_API_URL`   | `http://localhost:4010/content-api`          | `https://content-api.wildberries.ru`          |
| `WB_ANALYTICS_API_URL` | `http://localhost:4010/seller-analytics-api` | `https://seller-analytics-api.wildberries.ru` |
| `WB_FEEDBACKS_API_URL` | `http://localhost:4010/feedbacks-api`        | `https://feedbacks-api.wildberries.ru`        |

## Тестовые ключи WB

| Ключ                       | Магазин                                     | Категории                        |
| -------------------------- | ------------------------------------------- | -------------------------------- |
| `wb-demo-key-1`            | Demo Store One, 40 товаров, ~4 заказа в час | content, analytics, feedbacks    |
| `wb-demo-key-2`            | Demo Store Two, 15 товаров, ~1 заказ в час  | content, analytics, feedbacks    |
| `wb-demo-key-no-feedbacks` | Demo Store One                              | content, analytics (без отзывов) |

Список также отдаёт `GET /__mock/keys`.

## Данные

Всё считается из seed и текущего времени, сервер ничего не хранит. Поэтому:

- новые заказы и отзывы появляются со временем сами;
- статусы заказов меняются: `created` → `buyout` через 1–6 дней, часть отменяется или возвращается;
- каждый день часть карточек «редактируется» (меняется `updatedAt`);
- в один и тот же момент данные одинаковые, а `snapshotTime` в order-feed замораживает выборку.

## Режимы

Режим задаётся при старте (`MOCK_MODE`) или на лету:

```
curl -X POST localhost:4010/__mock/state -H "content-type: application/json" -d '{"mode":"error429"}'
curl localhost:4010/__mock/state
curl -X POST localhost:4010/__mock/reset
```

| Режим        | Что делает                                                       |
| ------------ | ---------------------------------------------------------------- |
| `normal`     | обычная работа с лимитами WB                                     |
| `slow`       | каждый ответ ждёт `slowMs` (по умолчанию 3000)                   |
| `error429`   | всегда 429 с заголовками `X-Ratelimit-*`                         |
| `error500`   | всегда 500                                                       |
| `flaky`      | доля `failRate` (по умолчанию 0.3) запросов падает с 429 или 500 |
| `invalidKey` | любой ключ отклоняется с 401                                     |

Лимиты (token bucket по спецификации, на продавца) включены по умолчанию.
Выключить: `MOCK_RATE_LIMITS=off` или `{"rateLimits": false}`. Ответ 4XX стоит 10 запросов, как у WB.
