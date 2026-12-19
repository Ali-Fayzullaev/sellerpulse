# Telegram Bot API: what SellerPulse uses

Checked against the official documentation in December 2026. The mock bot
(`apps/mock-marketplaces/src/telegram`) follows the same shapes.

| What                                                                                                                                                                                     | Where in the docs                                                               | Used for                                                                         |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `https://api.telegram.org/bot<token>/METHOD`, JSON body; answer `{ok, result}` or `{ok: false, error_code, description, parameters}`                                                     | https://core.telegram.org/bots/api#making-requests                              | client in `apps/worker/src/notify/telegram-client.ts`                            |
| `parameters.retry_after` on flood control                                                                                                                                                | https://core.telegram.org/bots/api#responseparameters                           | 429: wait exactly that long                                                      |
| `getUpdates`: `offset`, `limit` (1-100), `timeout` (long polling), `allowed_updates`; an update is confirmed by the next call with a higher offset; does not work while a webhook is set | https://core.telegram.org/bots/api#getupdates                                   | long polling in development                                                      |
| `Update.update_id`, `Update.message`                                                                                                                                                     | https://core.telegram.org/bots/api#update                                       |                                                                                  |
| `Message.message_id`, `from`, `chat`, `date`, `text`                                                                                                                                     | https://core.telegram.org/bots/api#message                                      |                                                                                  |
| `Chat.id` has up to 52 significant bits: store as a 64-bit integer                                                                                                                       | https://core.telegram.org/bots/api#chat                                         | `TelegramLink.chatId BigInt`                                                     |
| `sendMessage`: `chat_id`, `text` (1-4096 characters), `link_preview_options.is_disabled`                                                                                                 | https://core.telegram.org/bots/api#sendmessage                                  | plain text, no `parse_mode`, so review texts need no escaping                    |
| Deep link `https://t.me/<bot>?start=<parameter>`: up to 64 characters of `A-Z a-z 0-9 _ -`; the bot gets `/start <parameter>`                                                            | https://core.telegram.org/bots/features#deep-linking                            | one-time link token, 43 characters                                               |
| "In a single chat, avoid sending more than one message per second"; about 30 messages per second overall                                                                                 | https://core.telegram.org/bots/faq#my-bot-is-hitting-limits-how-do-i-avoid-this | 1.1 s between messages to one chat; events are grouped into one message per kind |
| `setWebhook` `secret_token`, header `X-Telegram-Bot-Api-Secret-Token`                                                                                                                    | https://core.telegram.org/bots/api#setwebhook                                   | planned for deploy (webhook instead of polling)                                  |

Not checked, assumed in the mock: the exact `description` texts of errors
(`Unauthorized`, `Forbidden: bot was blocked by the user`, `Too Many Requests: retry after N`).
The code looks only at `error_code` and `parameters.retry_after`, not at these texts.

## Running with a real bot

1. Create a bot with @BotFather and put its token into `.env` as `TELEGRAM_BOT_TOKEN`
   (never into the code or a chat).
2. In `.env`: `TELEGRAM_API_URL=https://api.telegram.org` and
   `TELEGRAM_LINK_BASE=https://t.me/<bot_username>`.
3. `docker compose up -d`. Only one worker polls at a time (a lock in Redis).
