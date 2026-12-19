/**
 * Plain test page: plays the part of the Telegram app for a deep link
 * (/chat?start=TOKEN). It is deliberately unstyled so nobody mistakes it for Telegram.
 * Message texts are inserted with textContent only.
 */
export const chatPageHtml = `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Mock-чат бота (тест)</title>
<style>
  body { font: 15px/1.5 system-ui, sans-serif; max-width: 640px; margin: 0 auto; padding: 16px; }
  .note { background: #fff7d6; border: 1px solid #e5d48a; padding: 8px 12px; border-radius: 6px; }
  #log { border: 1px solid #ccc; border-radius: 6px; padding: 8px; min-height: 160px; margin: 12px 0; }
  .msg { white-space: pre-wrap; padding: 6px 8px; margin: 6px 0; border-radius: 6px; background: #f1f1f1; }
  .me { background: #e3eefc; text-align: right; }
  form { display: flex; gap: 8px; }
  input { flex: 1; padding: 6px 8px; }
  button { padding: 6px 12px; }
  @media (prefers-color-scheme: dark) {
    body { background: #111; color: #eee; }
    .note { background: #3a3315; border-color: #6b5d22; }
    .msg { background: #222; } .me { background: #1d2a3d; }
    #log { border-color: #444; }
  }
</style>
</head>
<body>
<h1>Mock-чат бота</h1>
<p class="note">Тестовая страница mock-сервера. Она заменяет приложение Telegram, когда сервис работает без настоящего бота.</p>
<p>Чат №<span id="chat"></span></p>
<button id="start" type="button">Начать</button>
<div id="log" aria-live="polite"></div>
<form id="form"><input id="text" placeholder="Сообщение боту, например /stop" aria-label="Сообщение"><button>Отправить</button></form>
<script>
  const params = new URLSearchParams(location.search);
  const startToken = params.get('start');
  let chatId = Number(localStorage.getItem('mock-chat-id'));
  if (!chatId) {
    chatId = 100000000 + Math.floor(Math.random() * 800000000);
    localStorage.setItem('mock-chat-id', String(chatId));
  }
  document.getElementById('chat').textContent = String(chatId);
  const startButton = document.getElementById('start');
  if (!startToken) startButton.hidden = true;
  const mine = [];

  async function say(text) {
    mine.push({ text, date: Date.now() / 1000 });
    await fetch('/__mock/telegram/user-message', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chatId, text, username: 'test_user' }),
    });
    render(lastBot);
  }

  let lastBot = [];
  function render(botMessages) {
    lastBot = botMessages;
    const all = [
      ...mine.map((m) => ({ ...m, me: true })),
      ...botMessages.map((m) => ({ text: m.text, date: m.date, me: false })),
    ].sort((a, b) => a.date - b.date);
    const log = document.getElementById('log');
    log.replaceChildren(...all.map((m) => {
      const div = document.createElement('div');
      div.className = 'msg' + (m.me ? ' me' : '');
      div.textContent = m.text;
      return div;
    }));
  }

  async function poll() {
    try {
      const res = await fetch('/__mock/telegram/messages?chatId=' + chatId);
      const body = await res.json();
      render(body.messages);
    } catch {}
  }

  startButton.addEventListener('click', () => {
    startButton.disabled = true;
    say('/start ' + startToken);
  });
  document.getElementById('form').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = document.getElementById('text');
    if (input.value.trim()) say(input.value.trim());
    input.value = '';
  });
  poll();
  setInterval(poll, 2000);
</script>
</body>
</html>
`;
