# DeepSeek API: what SellerPulse uses

Checked against the official documentation (https://api-docs.deepseek.com) in December 2026.
The mock (`apps/mock-marketplaces/src/deepseek`) follows the same shapes.

| What                                                                                                                                              | Where in the docs                                        | Used for                                                                                 |
| ------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `POST https://api.deepseek.com/chat/completions`, header `Authorization: Bearer <key>`                                                            | https://api-docs.deepseek.com/api/create-chat-completion | client in `apps/api/src/core/deepseek.ts`                                                |
| Models `deepseek-flash` and `deepseek-v4-pro`                                                                                                     | https://api-docs.deepseek.com/quick_start/pricing        | `deepseek-flash`: a short reply needs no bigger model                                    |
| `messages` with `role` `system` / `user`, `max_tokens`, `temperature` (0-2), `stream`                                                             | https://api-docs.deepseek.com/api/create-chat-completion | instructions in `system`, the review as data in `user`                                   |
| `thinking: {type: "disabled"}`                                                                                                                    | https://api-docs.deepseek.com/api/create-chat-completion | no reasoning: faster and cheaper                                                         |
| Answer `choices[0].message.content`, `finish_reason`: `stop`, `length`, `content_filter`, `tool_calls`, `insufficient_system_resource`, `aborted` | https://api-docs.deepseek.com/api/create-chat-completion | empty text or `content_filter`: no draft, the limit is given back                        |
| Errors 400, 401, 402 (no balance), 422, 429, 500, 503                                                                                             | https://api-docs.deepseek.com/quick_start/error_codes    | 401/402: our setup is wrong; 429/5xx/timeout: try later. The user gets 503 in both cases |
| Non-streaming requests may get empty lines before the JSON while the server works                                                                 | https://api-docs.deepseek.com/quick_start/rate_limit     | `JSON.parse` skips leading whitespace; the timeout is 60 s                               |

What is sent: product name, rating, review text, pros and cons. Not sent: the seller's
email, shop name, marketplace keys, buyer data other than the review itself.
