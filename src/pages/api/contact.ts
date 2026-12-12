export const prerender = false;

import { saveContactRequest } from '../../lib/leads';
import { sendSiteEmail, isValidEmail } from '../../lib/resendSite';
import { siteConfig } from '../../lib/config';
import { wrapSiteTransactionalEmail } from '../../lib/emailLayout';
import { sendTelegramAlert, escapeTelegramHtml } from '../../lib/telegram';
import { checkSubmission, logBlocked } from '../../lib/spamGuard';

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function POST({ request, clientAddress }: { request: Request; clientAddress?: string }) {
  try {
    const payload = await request.json();

    if (payload?.website) {
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const nome = payload?.nome?.toString().trim();
    const cognome = payload?.cognome?.toString().trim() || '';
    const email = payload?.email?.toString().trim();
    const telefono = payload?.telefono?.toString().trim();
    const messaggio = payload?.messaggio?.toString().trim();
    const privacy = payload?.privacy;
    const tipoRaw = payload?.tipo?.toString().trim();
    const tipo: 'call' | 'info' | 'case-study' =
      tipoRaw === 'info' || tipoRaw === 'case-study' ? tipoRaw : tipoRaw === 'call' ? 'call' : 'info';
    const tipoLabel = { call: 'Richiesta call', info: 'Informazioni', 'case-study': 'Richiesta case study' }[tipo];
    const clip = (v: unknown) => v?.toString().trim().slice(0, 60) || '';
    const callPrefs =
      tipo === 'call'
        ? { modalita: clip(payload?.modalita), giorno: clip(payload?.giorno), fascia: clip(payload?.fascia) }
        : null;
    const callSummary = callPrefs
      ? [callPrefs.modalita, callPrefs.giorno, callPrefs.fascia].filter(Boolean).join(' · ')
      : '';
    const fullName = `${nome ?? ''} ${cognome}`.trim();

    if (!nome || !email) {
      return new Response(JSON.stringify({ success: false, message: 'Compila nome ed email' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (!privacy) {
      return new Response(JSON.stringify({ success: false, message: 'Devi accettare la privacy' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (!isValidEmail(email)) {
      return new Response(JSON.stringify({ success: false, message: 'Email non valida' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const guard = checkSubmission({
      request,
      clientAddress,
      timestamp: payload?._ts,
      email,
      name: fullName,
      texts: [messaggio],
    });
    if (!guard.ok) {
      logBlocked('contact', guard, email);
      return guard.rateLimited
        ? new Response(JSON.stringify({ success: false, message: 'Troppi tentativi. Riprova più tardi.' }), {
            status: 429,
            headers: { 'Content-Type': 'application/json' },
          })
        : new Response(JSON.stringify({ success: true }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
    }

    const userMessage = messaggio?.slice(0, 5000) || '';
    // Il tipo di richiesta e le preferenze per la call finiscono anche nel messaggio salvato in admin
    const safeMessage = [`[${tipoLabel}]${callSummary ? ` ${callSummary}` : ''}`, userMessage]
      .filter(Boolean)
      .join('\n\n');
    const sourceUrl = request.headers.get('referer')?.trim().slice(0, 500) || undefined;

    try {
      await saveContactRequest({
        firstName: nome,
        lastName: cognome,
        email,
        phone: telefono || undefined,
        message: safeMessage,
        sourceUrl,
      });
    } catch (error) {
      console.error('[contact] salvataggio richiesta fallito', error);
      return new Response(JSON.stringify({ success: false, message: 'Errore durante invio richiesta' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const staffEmail =
      import.meta.env.PUBLIC_EVENT_EMAIL?.toString().trim() || siteConfig.contactEmail;

    const userAckInner = `
      <p style="margin:0 0 18px;">Ciao <strong>${escapeHtml(nome)}</strong>,</p>
      <p style="margin:0 0 18px;">${
        tipo === 'call'
          ? `Ho ricevuto la tua richiesta di <strong>call conoscitiva</strong>${callSummary ? ` (${escapeHtml(callSummary)})` : ''}. Ti ricontatto entro <strong>24 ore lavorative</strong> per confermare giorno e orario.`
          : 'Abbiamo ricevuto la tua richiesta dal sito e ti risponderemo entro <strong>24 ore lavorative</strong>.'
      }</p>
      <p style="margin:0;font-size:15px;color:#475569;">Grazie per averci contattato.</p>
    `;

    const userAckHtml = wrapSiteTransactionalEmail({
      preheader: `${siteConfig.name} ha ricevuto la tua richiesta`,
      innerHtml: userAckInner,
      footerLine: `— ${siteConfig.name}`,
    });

    const staffInner = `
      <p style="margin:0 0 18px;font-size:17px;font-weight:600;color:#0f172a;">${escapeHtml(tipoLabel)} dal sito</p>
      <ul style="margin:0 0 20px;padding:0 0 0 20px;color:#334155;">
        <li style="margin:0 0 10px;"><strong>Nome:</strong> ${escapeHtml(fullName)}</li>
        ${callPrefs ? `<li style="margin:0 0 10px;"><strong>Modalità:</strong> ${escapeHtml(callPrefs.modalita || '—')}</li><li style="margin:0 0 10px;"><strong>Giorno preferito:</strong> ${escapeHtml(callPrefs.giorno || '—')}</li><li style="margin:0 0 10px;"><strong>Fascia oraria:</strong> ${escapeHtml(callPrefs.fascia || '—')}</li>` : ''}
        <li style="margin:0 0 10px;"><strong>Email:</strong> ${escapeHtml(email)}</li>
        ${telefono ? `<li style="margin:0 0 10px;"><strong>Telefono:</strong> ${escapeHtml(telefono)}</li>` : ''}
      </ul>
      <p style="margin:0 0 10px;font-weight:600;color:#0f172a;">Messaggio</p>
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:16px 18px;font-size:15px;line-height:1.55;color:#1e293b;white-space:pre-wrap;">${escapeHtml(userMessage) || '(vuoto)'}</div>
      <p style="margin:20px 0 0;font-size:13px;color:#64748b;line-height:1.5;">Privacy accettata · Richiesta salvata nell'area admin del sito.</p>
    `;

    const staffHtml = wrapSiteTransactionalEmail({
      preheader: `${tipoLabel}: ${fullName}`,
      innerHtml: staffInner,
      footerLine: `Notifica modulo contatti · ${siteConfig.name}`,
    });

    const telegramText = [
      `${tipo === 'call' ? '📅' : '📩'} <b>${escapeTelegramHtml(tipoLabel)}</b> — ${escapeTelegramHtml(siteConfig.name)}`,
      '',
      `👤 <b>${escapeTelegramHtml(fullName)}</b>`,
      callSummary ? `🗓 ${escapeTelegramHtml(callSummary)}` : '',
      `📧 ${escapeTelegramHtml(email)}`,
      telefono ? `📱 ${escapeTelegramHtml(telefono)}` : '',
      '',
      userMessage ? `💬 ${escapeTelegramHtml(userMessage.slice(0, 1500))}` : '💬 (nessun messaggio)',
      sourceUrl ? `\n🔗 ${escapeTelegramHtml(sourceUrl)}` : '',
    ]
      .filter((line, i, arr) => line !== '' || arr[i - 1] !== '')
      .join('\n');

    const [userMail, staffMail, telegram] = await Promise.all([
      sendSiteEmail({
        to: email,
        subject:
          tipo === 'call'
            ? `Richiesta di call ricevuta — ${siteConfig.name}`
            : `Abbiamo ricevuto la tua richiesta — ${siteConfig.name}`,
        html: userAckHtml,
        text: `Ciao ${nome},\n\n${tipo === 'call' ? `Ho ricevuto la tua richiesta di call conoscitiva${callSummary ? ` (${callSummary})` : ''}. Ti ricontatto entro 24 ore lavorative per confermare giorno e orario.` : 'Abbiamo ricevuto la tua richiesta dal sito e ti risponderemo entro 24 ore lavorative.'}\n\n— ${siteConfig.name}`,
        replyTo: staffEmail,
      }),
      sendSiteEmail({
        to: staffEmail,
        subject: `[Sito] ${tipoLabel}: ${fullName}${callSummary ? ` (${callSummary})` : ''}`,
        html: staffHtml,
        replyTo: email,
      }),
      sendTelegramAlert(telegramText),
    ]);

    if (!userMail.ok && !userMail.skipped) {
      console.warn('[contact] Resend (ack utente):', userMail.error);
    }
    if (!staffMail.ok && !staffMail.skipped) {
      console.warn('[contact] Resend (notifica staff):', staffMail.error);
    }
    if (!telegram.ok) {
      console.warn('[contact] Telegram:', telegram.error);
    }

    return new Response(JSON.stringify({ success: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (error) {
    console.error('[contact] errore generale', error);
    return new Response(JSON.stringify({ success: false, message: 'Errore inatteso' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}
