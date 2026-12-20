# Деплой: Vercel + Railway + Supabase

Публичное демо на вымышленных данных. Настоящие ключи маркетплейсов здесь не нужны.

Работает здесь: https://sellerpulse-navy.vercel.app (проверено 20.12.2026).

| Часть                     | Где      |
| ------------------------- | -------- |
| Сайт (Next.js)            | Vercel   |
| API, worker, mock-серверы | Railway  |
| Redis                     | Railway  |
| PostgreSQL                | Supabase |

Браузер обращается только к сайту. Запросы `/api/*` сайт сам пересылает в API на Railway.
Поэтому cookie входа остаётся на домене сайта.

```mermaid
flowchart LR
  browser[Браузер] --> vercel[Vercel<br/>сайт + прокси /api]
  vercel --> api[Railway: api]
  api --> pg[(Supabase<br/>PostgreSQL)]
  api --> redis[(Railway: Redis)]
  worker[Railway: worker] --> pg
  worker --> redis
  api --> mock[Railway: mock<br/>WB, Ozon, Telegram, DeepSeek]
  worker --> mock
```

## 1. Supabase

1. Откройте проект → **Connect** → вкладка **Direct** → метод **Session pooler**, тип **URI**.
   Нужен именно Session pooler: прямое подключение Supabase работает только по IPv6.
2. Скопируйте строку. Вместо `[YOUR-DATABASE-PASSWORD]` вставьте пароль базы, без скобок.
   Пароль задаётся при создании проекта. Если его нет, там же нажмите
   **Reset database password** → **Generate a password**.
3. Пароль должен состоять только из букв и цифр. Символы `@ # / ? % :` ломают строку.
4. Эта строка и есть `DATABASE_URL`. Её никуда не публикуйте, она нужна только в Railway.

Таблицы создаст сам API при первом деплое (миграции Prisma). На всех таблицах включена
защита RLS: через публичный ключ Supabase их не прочитать. Замечание Supabase
«RLS Enabled No Policy» ожидаемо: политик нет, значит, доступа снаружи тоже нет.

## 2. Секреты

Сгенерируйте на своём компьютере два значения одной командой:

```bash
node -e "const c=require('crypto');console.log('JWT_ACCESS_SECRET='+c.randomBytes(48).toString('base64url'));console.log('ENCRYPTION_KEY='+c.randomBytes(32).toString('base64'))"
```

Их вставляют только в Railway, в чат и в git — никогда. `ENCRYPTION_KEY` у `api` и `worker`
должен быть одинаковым.

## 3. Railway

### Проект

New Project → **Deploy from GitHub repo**. Если репозитория нет в списке: **Configure GitHub
App** → дайте доступ к `sellerpulse`.

Railway сам найдёт в репозитории приложения и создаст сервисы. Удалите `@sellerpulse/web`
(сайт живёт на Vercel): Settings → **Delete service**. Остальные переименуйте: щёлкните по
имени вверху панели сервиса.

| Сервис   | Откуда                                      |
| -------- | ------------------------------------------- |
| `api`    | был `@sellerpulse/api`                      |
| `worker` | был `@sellerpulse/worker`                   |
| `mock`   | был `@sellerpulse/mock-marketplaces`        |
| `Redis`  | **+ Add** → Database → Redis, имя не менять |

Пока всё не настроено, не нажимайте **Deploy**: Railway копит изменения (Staged) и применит
их одним запуском.

### Настройки сборки

Config-as-code новым сервисам Railway больше не включает, поэтому настройки вводятся
руками: Settings у каждого сервиса.

| Поле                 | `mock`                                     | `worker`                        | `api`                                          |
| -------------------- | ------------------------------------------ | ------------------------------- | ---------------------------------------------- |
| Build → Builder      | Dockerfile                                 | Dockerfile                      | Dockerfile                                     |
| Custom Build Command | пусто                                      | пусто                           | пусто                                          |
| Watch Paths          | пусто                                      | пусто                           | пусто                                          |
| Custom Start Command | `node apps/mock-marketplaces/dist/main.js` | `node apps/worker/dist/main.js` | `node apps/api/dist/main.js`                   |
| Pre-deploy step      | —                                          | —                               | `pnpm --filter @sellerpulse/db migrate:deploy` |
| Healthcheck          | —                                          | —                               | `/health`                                      |

Те же значения лежат в `deploy/railway/*.json`, если Config-as-code в вашем проекте ещё
доступен.

### Адрес Redis

Ссылка `${{Redis.REDIS_URL}}` на живом деплое подставилась пустой, и сервисы искали Redis на
`localhost`. Надёжнее собрать адрес самому:

1. **Redis** → Settings → Connection → у **Password** нажмите копирование.
2. Подставьте пароль в строку (это `<адрес Redis>` ниже):

```
redis://default:<пароль Redis>@redis.railway.internal:6379?family=0
```

`?family=0` нужен, потому что внутренняя сеть Railway работает и по IPv6.

### Переменные

Вкладка **Variables** → **Raw Editor**, вставить блок целиком, заменить `<...>`.

**mock**

```
LISTEN_HOST=::
```

**api**

```
PORT=3001
API_PORT=3001
LISTEN_HOST=::
TRUST_PROXY=2
DATABASE_URL=<строка из Supabase>
REDIS_URL=<адрес Redis>
JWT_ACCESS_SECRET=<секрет 1>
ENCRYPTION_KEY=<секрет 2>
WEB_ORIGIN=https://sellerpulse-navy.vercel.app
WEB_URL=https://sellerpulse-navy.vercel.app
COOKIE_PATH=/api/auth
COOKIE_SECURE=true
DEMO_MODE=true
SMTP_URL=
WB_COMMON_API_URL=http://mock.railway.internal:4010/common-api
WB_CONTENT_API_URL=http://mock.railway.internal:4010/content-api
WB_ANALYTICS_API_URL=http://mock.railway.internal:4010/seller-analytics-api
WB_FEEDBACKS_API_URL=http://mock.railway.internal:4010/feedbacks-api
OZON_API_URL=http://mock.railway.internal:4020
DEEPSEEK_API_URL=http://mock.railway.internal:4040
DEEPSEEK_API_KEY=mock-deepseek-key
```

**worker**

```
DATABASE_URL=<та же строка из Supabase>
REDIS_URL=<адрес Redis>
ENCRYPTION_KEY=<тот же секрет 2>
WB_COMMON_API_URL=http://mock.railway.internal:4010/common-api
WB_CONTENT_API_URL=http://mock.railway.internal:4010/content-api
WB_ANALYTICS_API_URL=http://mock.railway.internal:4010/seller-analytics-api
WB_FEEDBACKS_API_URL=http://mock.railway.internal:4010/feedbacks-api
OZON_API_URL=http://mock.railway.internal:4020
TELEGRAM_API_URL=http://mock.railway.internal:4030
TELEGRAM_BOT_TOKEN=123456:mock-bot-token
```

Если правите одну переменную в списке, а не в Raw Editor, нажмите **✓** справа от поля.
Без этого значение не сохраняется.

### Запуск

1. Нажмите **Deploy**. Сборка занимает 5–10 минут.
2. У `api`: Settings → Networking → **Generate Domain**, порт `3001`. Получится адрес вида
   `https://api-production-xxxx.up.railway.app`, он нужен для Vercel.
3. После любой правки переменных: Deployments → **⋮** → **Redeploy**.

## 4. Vercel

Project → Settings → Environment Variables (Production и Preview):

```
NEXT_PUBLIC_API_URL=/api
API_PROXY_URL=<адрес api из Railway>
NEXT_PUBLIC_DEMO_MODE=1
NEXT_PUBLIC_DEMO_EMAIL=demo@example.test
NEXT_PUBLIC_DEMO_PASSWORD=demo-password-123
```

- Переменные `NEXT_PUBLIC_*` не отмечайте как Sensitive: Vercel не сохранит их с ошибкой.
  Они и так видны в браузере, секретов в них нет.
- `NEXT_PUBLIC_DEMO_EMAIL` и `NEXT_PUBLIC_DEMO_PASSWORD` показывают на странице входа блок с
  кнопкой «Войти в демо-аккаунт». Без них блока нет, а демо-аккаунт всё равно работает.
- Если меняете пароль демо, задайте тот же `DEMO_PASSWORD` у `api` в Railway.

Затем Deployments → последний → **⋮** → **Redeploy**: переменные `NEXT_PUBLIC_*` попадают в
сайт при сборке.

## 5. Проверка

- `https://<адрес api>/health` отвечает `{"status":"ok"}`.
- В логах `api`: `demo account ready: demo@example.test`.
- В Supabase в таблице `Shop` две записи, через минуту появляются товары, заказы и отзывы.
- На сайте: Войти → «Войти в демо-аккаунт».

## Если что-то не так

| Что в логах                                      | Причина и что делать                                               |
| ------------------------------------------------ | ------------------------------------------------------------------ |
| `P1013: The provided database string is invalid` | В `DATABASE_URL` остались `<>`, кавычки, пробел или имя переменной |
| `ENCRYPTION_KEY ... must be 32 bytes`            | Ключ вставлен с лишним текстом. Нужны 44 символа после `=`         |
| `ECONNREFUSED 127.0.0.1:6379` или `::1:6379`     | `REDIS_URL` пустой. Соберите адрес Redis вручную, см. выше         |
| Вход висит или отвечает 500                      | Обычно та же проблема с Redis                                      |
| Сайт: `/api/...` отвечает 404                    | В Vercel нет `API_PROXY_URL` или не сделан Redeploy                |

Посмотреть, что попало в переменную, не раскрывая пароль: **api** → Console →
`echo ${REDIS_URL#*@}` покажет только адрес после `@`.

## Что важно знать

- Демо-аккаунт общий. Его магазины отключить нельзя, а пароль сбрасывается на
  `DEMO_PASSWORD` при каждом старте API.
- В демо-режиме регистрация без письма: адрес не проверяется. Не включайте `DEMO_MODE` с
  настоящими ключами магазинов.
- **Лимит попыток входа через Vercel пока не работает.** Проверено 20.12.2026: напрямую к
  Railway шестая неверная попытка получает 429, а через прокси Vercel — нет. API видит не IP
  посетителя, а меняющийся адрес прокси, и `TRUST_PROXY=2` этого не исправляет. Нужно брать
  IP посетителя из заголовка, который ставит Vercel. Пока это не сделано, перебор паролей
  через сайт ничем не ограничен.
- Пробный тариф Railway — 30 дней или $5. Когда он закончится, сайт откроется, но вход и
  данные работать не будут.
