export const prerender = false;

import { subscribeNewsletter } from '../../lib/leads';
import { sendSiteEmail, isValidEmail } from '../../lib/resendSite';
import { siteConfig } from '../../lib/config';
import { wrapSiteTransactionalEmail } from '../../lib/emailLayout';
import { checkSubmission, logBlocked } from '../../lib/spamGuard';

function getString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const OK_MESSAGE = 'Grazie! Controlla la posta per la conferma di iscrizione.';

function okResponse() {
  return new Response(JSON.stringify({ success: true, message: OK_MESSAGE }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

export async function POST({ request, clientAddress }: { request: Request; clientAddress?: string }) {
  try {
    const payload = await request.json().catch(() => ({}));

    const honey = getString((payload as Record<string, unknown>)?.company) ||
      getString((payload as Record<string, unknown>)?.website);
    if (honey) {
      return new Response(JSON.stringify({ success: true, message: 'Iscrizione completata.' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const email = getString((payload as Record<string, unknown>)?.email);
    const nome =
      getString((payload as Record<string, unknown>)?.nome) ||
      getString((payload as Record<string, unknown>)?.firstName) ||
      getString((payload as Record<string, unknown>)?.firstname) ||
      getString((payload as Record<string, unknown>)?.first_name);
    const cognome =
      getString((payload as Record<string, unknown>)?.cognome) ||
      getString((payload as Record<string, unknown>)?.lastName) ||
      getString((payload as Record<string, unknown>)?.lastname) ||
      getString((payload as Record<string, unknown>)?.last_name);

    if (!email) {
      return new Response(JSON.stringify({ success: false, message: 'Email mancante' }), {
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
      timestamp: (payload as Record<string, unknown>)?._ts,
      email,
      name: [nome, cognome].filter(Boolean).join(' '),
    });
    if (!guard.ok) {
      logBlocked('newsletter', guard, email);
      if (guard.rateLimited) {
        return new Response(
          JSON.stringify({ success: false, message: 'Troppi tentativi. Riprova più tardi.' }),
          { status: 429, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return okResponse();
    }

    let created = false;
    try {
      const saved = await subscribeNewsletter({
        email,
        firstName: nome,
        lastName: cognome,
      });
      created = saved.created;
    } catch (error) {
      console.error('[newsletter] salvataggio iscrizione fallito', error);
      return new Response(JSON.stringify({ success: false, message: 'Errore durante l’iscrizione' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // Email già iscritta: nessuna nuova email, altrimenti chiunque (o un bot) può
    // riempire di conferme la casella di qualcun altro reinviando lo stesso indirizzo.
    if (!created) return okResponse();

    const staffEmail =
      import.meta.env.PUBLIC_EVENT_EMAIL?.toString().trim() || siteConfig.contactEmail;

    const subscriberInner = `
      <p style="margin:0 0 18px;">Ciao${nome ? ` <strong>${escapeHtml(nome)}</strong>` : ''},</p>
      <p style="margin:0 0 18px;">Grazie per esserti iscritto alla newsletter di <strong>${escapeHtml(siteConfig.name)}</strong>.</p>
      <p style="margin:0;">Riceverai aggiornamenti su contenuti e iniziative utili alla tua <strong>educazione finanziaria</strong>.</p>
    `;

    const subscriberHtml = wrapSiteTransactionalEmail({
      preheader: `Conferma iscrizione alla newsletter di ${siteConfig.name}`,
      innerHtml: subscriberInner,
      footerLine: `— Il team di ${siteConfig.name}`,
    });

    const staffInner = `
      <p style="margin:0 0 18px;font-size:17px;font-weight:600;color:#0f172a;">Nuova iscrizione newsletter</p>
      <ul style="margin:0;padding:0 0 0 20px;color:#334155;">
        <li style="margin:0 0 10px;"><strong>Email:</strong> ${escapeHtml(email)}</li>
        ${nome ? `<li style="margin:0 0 10px;"><strong>Nome:</strong> ${escapeHtml(nome)}</li>` : ''}
        ${cognome ? `<li style="margin:0 0 10px;"><strong>Cognome:</strong> ${escapeHtml(cognome)}</li>` : ''}
      </ul>
      <p style="margin:22px 0 0;font-size:14px;color:#64748b;line-height:1.55;">${
        created
          ? 'Nuova iscrizione salvata nell’area admin del sito.'
          : 'Email già presente: dati aggiornati nell’area admin.'
      }</p>
    `;

    const staffHtml = wrapSiteTransactionalEmail({
      preheader: `Newsletter: ${email}`,
      innerHtml: staffInner,
      footerLine: `Notifica automatica · ${siteConfig.name}`,
    });

    const [ackRes, staffRes] = await Promise.all([
      sendSiteEmail({
        to: email,
        subject: `Iscrizione newsletter — ${siteConfig.name}`,
        html: subscriberHtml,
        text: `Ciao${nome ? ` ${nome}` : ''},\n\nGrazie per l'iscrizione alla newsletter di ${siteConfig.name}.\n`,
        replyTo: staffEmail,
      }),
      sendSiteEmail({
        to: staffEmail,
        subject: `[Sito] Newsletter: ${email}`,
        html: staffHtml,
        replyTo: email,
      }),
    ]);

    if (!ackRes.ok && !ackRes.skipped) {
      console.error('[newsletter] Resend (ack utente):', ackRes.error);
      return new Response(
        JSON.stringify({
          success: false,
          message:
            'Non siamo riusciti a inviare l’email di conferma. Controlla l’indirizzo o riprova tra poco.',
        }),
        { status: 502, headers: { 'Content-Type': 'application/json' } },
      );
    }

    if (!staffRes.ok && !staffRes.skipped) {
      console.warn('[newsletter] Resend (notifica staff):', staffRes.error);
    }

    return okResponse();
  } catch (error) {
    console.error('[newsletter] errore generale', error);
    return new Response(JSON.stringify({ success: false, message: 'Errore inatteso' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}
