# Деплой: Vercel + Railway + Supabase

Публичное демо на вымышленных данных. Настоящие ключи маркетплейсов здесь не нужны.

| Часть                     | Где      |
| ------------------------- | -------- |
| Сайт (Next.js)            | Vercel   |
| API, worker, mock-серверы | Railway  |
| Redis                     | Railway  |
| PostgreSQL                | Supabase |

Браузер обращается только к сайту. Запросы `/api/*` сайт сам пересылает в API на Railway.
Поэтому cookie входа остаётся на домене сайта.

## 1. Supabase

1. Откройте проект `sellerpulse` → **Connect** → **Session pooler**.
2. Скопируйте строку подключения и вставьте в неё пароль базы. Если пароля нет:
   Project Settings → Database → Reset database password.
3. Эта строка и есть `DATABASE_URL`. Её никуда не публикуйте, она нужна только в Railway.

Таблицы создаст сам API при первом деплое (миграции Prisma). На всех таблицах включена
защита RLS: через публичный ключ Supabase их не прочитать.

## 2. Секреты

Сгенерируйте на своём компьютере два значения:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"   # JWT_ACCESS_SECRET
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"      # ENCRYPTION_KEY
```

Их вставляют только в Railway, в чат и в git — никогда.

## 3. Railway

Сначала откройте Railway доступ к репозиторию: New → GitHub → Configure GitHub App →
выберите `Ali-Fayzullaev/sellerpulse`.

В одном проекте нужны четыре сервиса. Имена важны: по ним сервисы находят друг друга.

| Сервис   | Как создать                       | Settings → Config-as-code    |
| -------- | --------------------------------- | ---------------------------- |
| `Redis`  | New → Database → Redis            | —                            |
| `mock`   | New → GitHub Repo → `sellerpulse` | `deploy/railway/mock.json`   |
| `api`    | New → GitHub Repo → `sellerpulse` | `deploy/railway/api.json`    |
| `worker` | New → GitHub Repo → `sellerpulse` | `deploy/railway/worker.json` |

Переменные: вкладка **Variables** → **Raw Editor**, вставить блок целиком, заменить `<...>`.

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
REDIS_URL=${{Redis.REDIS_URL}}?family=0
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

Затем у `api`: Settings → Networking → **Generate Domain**, порт `3001`. Получится адрес вида
`https://api-production-xxxx.up.railway.app`, он понадобится для Vercel.

**worker**

```
DATABASE_URL=<та же строка из Supabase>
REDIS_URL=${{Redis.REDIS_URL}}?family=0
ENCRYPTION_KEY=<тот же секрет 2>
WB_COMMON_API_URL=http://mock.railway.internal:4010/common-api
WB_CONTENT_API_URL=http://mock.railway.internal:4010/content-api
WB_ANALYTICS_API_URL=http://mock.railway.internal:4010/seller-analytics-api
WB_FEEDBACKS_API_URL=http://mock.railway.internal:4010/feedbacks-api
OZON_API_URL=http://mock.railway.internal:4020
TELEGRAM_API_URL=http://mock.railway.internal:4030
TELEGRAM_BOT_TOKEN=123456:mock-bot-token
```

`?family=0` нужен, потому что внутренняя сеть Railway работает по IPv6.

## 4. Vercel

Project `sellerpulse` → Settings → Environment Variables (Production и Preview):

```
NEXT_PUBLIC_API_URL=/api
API_PROXY_URL=<адрес api из Railway>
NEXT_PUBLIC_DEMO_MODE=1
NEXT_PUBLIC_DEMO_EMAIL=demo@example.test
NEXT_PUBLIC_DEMO_PASSWORD=demo-password-123
```

Затем Deployments → последний → **Redeploy**: переменные `NEXT_PUBLIC_*` попадают в сайт при
сборке.

## 5. Проверка

- `https://<адрес api>/health` отвечает `{"status":"ok"}`.
- В логах `api`: `demo account ready: demo@example.test`.
- На сайте: Войти → «Войти в демо-аккаунт». Через минуту появятся данные двух магазинов.

## Что важно знать

- Демо-аккаунт общий. Его магазины отключить нельзя, а пароль сбрасывается на публичный при
  каждом старте API.
- В демо-режиме регистрация без письма: адрес не проверяется. Не включайте `DEMO_MODE` с
  настоящими ключами магазинов.
- `TRUST_PROXY=2`: между посетителем и API стоят прокси Vercel и Railway. Тогда лимит попыток
  входа считается по настоящему IP посетителя. Не проверено на живом деплое: проверьте
  после запуска.
