// mailer.js — sends the login code. Uses Resend when RESEND_API_KEY is set,
// otherwise logs the code to the server console (dev fallback) so the whole
// auth flow works before email delivery is configured.

export async function sendLoginCode(email, code) {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.ACTA_MAIL_FROM || "Acta <onboarding@resend.dev>";
  const subject = "Your Acta sign-in code";
  const html = `
    <div style="font-family:system-ui,sans-serif;max-width:420px;margin:auto;padding:24px;color:#111">
      <h2 style="font-weight:600;margin:0 0 12px">Sign in to Acta</h2>
      <p style="margin:0 0 16px;color:#555">Enter this code to finish signing in:</p>
      <p style="font-size:30px;font-weight:700;letter-spacing:6px;margin:0 0 16px">${code}</p>
      <p style="margin:0;color:#999;font-size:13px">It expires in 10 minutes. If you didn't request it, ignore this email.</p>
    </div>`;

  if (!key) {
    console.log(`[mailer:dev] login code for ${email}: ${code}`);
    return { dev: true };
  }
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: email, subject, html }),
  });
  if (!r.ok) throw new Error(`resend ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r.json();
}
