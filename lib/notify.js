'use strict';

// Sends plain-text alerts to the reception Telegram chat.
// Only the server knows the bot token; nothing here reaches the browser.
function createNotifier({ botToken, chatId, fetchImpl = fetch, logger = console }) {
  const enabled = Boolean(botToken && chatId);

  if (!enabled) {
    logger.warn('[notify] TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID not set: alerts are only logged.');
  }

  async function send(text) {
    if (!enabled) {
      logger.log(`[notify:local]\n${text}`);
      return { sent: false, reason: 'not-configured' };
    }
    try {
      const res = await fetchImpl(`https://api.telegram.org/bot${botToken}/sendMessage`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) {
        logger.error(`[notify] Telegram responded with HTTP ${res.status}`);
        return { sent: false, reason: `http-${res.status}` };
      }
      return { sent: true };
    } catch (err) {
      // Never log the URL (it contains the token).
      logger.error(`[notify] Telegram request failed: ${err.name}`);
      return { sent: false, reason: 'network' };
    }
  }

  return { send, enabled };
}

module.exports = { createNotifier };
