/**
 * accounts/email — the sign-in email, via Cloudflare Email Workers
 * (the `send_email` binding). Zero-dependency: builds a minimal MIME message
 * and hands it to the binding.
 *
 * NOTE: Cloudflare's send binding only delivers to **verified** destination
 * addresses (confirmed in Email Routing). Unverified/arbitrary recipients are
 * rejected — fine for a closed set of operators, a constraint for open signup.
 *
 * When the email binding is absent (local/tests), we run in dev mode and
 * return the link so sign-in can be exercised without an email provider. The
 * ROUTE decides whether that link may leave the Worker (`devLinkAllowed`);
 * this function only reports it.
 */
import type { Bindings, ResolvedConfig } from './types.ts'

export async function sendMagicLink(cfg: ResolvedConfig<any, any>, b: Bindings, email: string, link: string): Promise<{ sent: boolean; devLink?: string }> {
  const from = b.emailFrom || cfg.mail.from
  if (!b.email) {
    console.log(`[auth] magic link for ${email}: ${link}`)
    return { sent: false, devLink: link }
  }
  try {
    // @ts-ignore — cloudflare:email is a Workers runtime module (no npm dep)
    const { EmailMessage } = await import('cloudflare:email')
    const raw = buildMime(
      from,
      email,
      `Your ${cfg.mail.brand} sign-in link`,
      `<p>Sign in to ${cfg.mail.brand}:</p>` +
        `<p><a href="${link}">Sign in</a></p>` +
        `<p>This link expires in ${Math.round(cfg.magicLinkTtlSec / 60)} minutes. If you didn’t request it, ignore this email.</p>`,
      cfg.mail.messageIdHost || cfg.mail.brand.toLowerCase().replace(/[^a-z0-9]+/g, '')
    )
    await b.email.send(new EmailMessage(from, email, raw))
    return { sent: true }
  } catch (e) {
    console.error('[auth] email send failed', e)
    return { sent: false }
  }
}

/** Minimal RFC 5322 / MIME message — hand-built to stay dependency-free. */
function buildMime(from: string, to: string, subject: string, html: string, messageIdHost: string): string {
  return [
    `From: ${from}`,
    `To: ${to}`,
    `Subject: ${subject}`,
    `Message-ID: <${crypto.randomUUID()}@${messageIdHost}>`,
    `Date: ${new Date().toUTCString()}`,
    'MIME-Version: 1.0',
    'Content-Type: text/html; charset=utf-8',
    '',
    html,
  ].join('\r\n')
}
