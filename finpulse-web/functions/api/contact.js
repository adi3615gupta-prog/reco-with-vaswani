// Cloudflare Pages Function: POST /api/contact → emails the enquiry to the owner through Resend.
// Cloudflare env vars: RESEND_API_KEY (secret, required), CONTACT_TO, CONTACT_FROM (optional).
// Until a domain is verified in Resend, the default sender onboarding@resend.dev only delivers to the Resend account's own email.

const clip = (v, n) => String(v ?? '').trim().slice(0, n);

export async function onRequestPost({ request, env }) {
  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json({ ok: false, error: 'Invalid request' }, { status: 400 });
  }

  // Honeypot filled → a bot. Pretend success so it does not retry.
  if (body.company_website) return Response.json({ ok: true });

  const name = clip(body.name, 100);
  const phone = clip(body.phone, 20);
  const email = clip(body.email, 120);
  const service = clip(body.service, 100) || 'Not selected';
  const message = clip(body.message, 2000);

  if (!name || !/^[+\d][\d\s-]{9,14}$/.test(phone) || (email && !/^\S+@\S+\.\S+$/.test(email))) {
    return Response.json({ ok: false, error: 'Please check your name, phone and email.' }, { status: 400 });
  }
  if (!env.RESEND_API_KEY) return Response.json({ ok: false, error: 'Email is not configured' }, { status: 500 });

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: env.CONTACT_FROM || 'FinPulse Website <onboarding@resend.dev>',
      to: [env.CONTACT_TO || 'sourav.vaswani01@gmail.com'],
      ...(email ? { reply_to: email } : {}),
      subject: `New enquiry: ${service} (${name})`,
      text: `Name: ${name}\nPhone: ${phone}\nEmail: ${email || '-'}\nService: ${service}\n\nMessage:\n${message || '-'}`,
    }),
  });

  if (!res.ok) return Response.json({ ok: false, error: 'Could not send' }, { status: 502 });
  return Response.json({ ok: true });
}
