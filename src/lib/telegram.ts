/**
 * Alert Telegram (stesso bot di Bitora Ops: valgono anche i nomi OPS_TELEGRAM_*).
 * Se token o chat id mancano, non invia nulla.
 */
function readEnv(...names: string[]): string | undefined {
  for (const name of names) {
    const value = (import.meta.env[name] ?? process.env[name])?.toString().trim();
    if (value) return value;
  }
  return undefined;
}

export function escapeTelegramHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export async function sendTelegramAlert(
  html: string,
): Promise<{ ok: boolean; skipped?: boolean; error?: string }> {
  const token = readEnv('TELEGRAM_BOT_TOKEN', 'OPS_TELEGRAM_BOT_TOKEN');
  const chatId = readEnv('TELEGRAM_CHAT_ID', 'OPS_TELEGRAM_CHAT_ID');
  if (!token || !chatId) return { ok: true, skipped: true };

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: html.slice(0, 4000),
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}: ${await res.text()}` };
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
