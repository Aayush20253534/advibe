import type { AuthSettings } from "./settings.js";
export interface AuthEmail { to: string; subject: string; text: string; html?: string; }
export type EmailSender = (email: AuthEmail) => Promise<void>;
/** Signup and resend share the same transactional template. The code never travels in the link. */
export function verificationEmail(
  to: string, webOrigin: string, challenge: { id: string; code: string }, expiresInMinutes: number,
): AuthEmail {
  if (!/^\d{6}$/.test(challenge.code) || !/^[a-f0-9-]{36}$/i.test(challenge.id) ||
      !Number.isSafeInteger(expiresInMinutes) || expiresInMinutes < 1) {
    throw new Error("Invalid verification email data");
  }
  const link = new URL("/verify", webOrigin);
  if (link.protocol !== "https:" && link.protocol !== "http:") throw new Error("Invalid verification email origin");
  link.searchParams.set("challengeId", challenge.id);
  const href = link.href.replace(/[&"<>]/g, character => ({
    "&": "&amp;", '"': "&quot;", "<": "&lt;", ">": "&gt;",
  })[character]!);
  const { code } = challenge;
  const expiry = "This code expires in " + expiresInMinutes + " minutes.";
  return {
    to, subject: "Verify your BlinkMyAd email",
    text: [
      "Verify your email address",
      "Use this one-time code to finish setting up your BlinkMyAd account.",
      "Verification code: " + code,
      expiry + " Do not share this code.",
      "Open the verification page: " + link.href,
      "If you didn’t request this email, you can safely ignore it.",
    ].join("\n\n"),
    html: `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Verify your BlinkMyAd email</title></head>
<body style="margin:0;padding:0;background:#eef3fb;color:#11264a;font-family:Arial,Helvetica,sans-serif;-webkit-text-size-adjust:100%;">
<div aria-hidden="true" style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">Your one-time code to finish setting up BlinkMyAd.</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#eef3fb" style="width:100%;background:#eef3fb;"><tr><td align="center" style="padding:28px 14px;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:520px;border-collapse:separate;">
<tr><td bgcolor="#092650" style="background:#092650;color:#ffffff;border-radius:18px 18px 0 0;padding:24px 24px 22px;">
  <p style="margin:0 0 8px;font-size:20px;line-height:25px;font-weight:700;">BlinkMyAd</p>
  <p style="margin:0;color:#bad8ff;font-size:12px;line-height:17px;font-weight:700;letter-spacing:1.4px;">ACCOUNT SECURITY</p>
</td></tr>
<tr><td bgcolor="#ffffff" style="background:#ffffff;color:#11264a;padding:27px 24px 26px;border:1px solid #d8e4f3;border-top:0;border-radius:0 0 18px 18px;">
  <h1 style="margin:0 0 11px;font-size:26px;line-height:32px;letter-spacing:-0.5px;">Verify your email address</h1>
  <p style="margin:0 0 22px;color:#34496c;font-size:15px;line-height:23px;">Enter this one-time code to finish setting up your BlinkMyAd account.</p>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td align="center" bgcolor="#eaf2ff" style="background:#eaf2ff;color:#0d366f;border:1px solid #bed5fa;border-radius:12px;padding:19px 8px 20px;">
    <p style="margin:0 0 8px;font-size:12px;line-height:16px;font-weight:700;letter-spacing:1px;">VERIFICATION CODE</p>
    <p style="margin:0;font-family:Consolas,Menlo,'Courier New',monospace;font-size:32px;line-height:40px;font-weight:700;letter-spacing:5px;white-space:nowrap;">${code}</p>
  </td></tr></table>
  <p style="margin:13px 0 21px;color:#34496c;font-size:13px;line-height:19px;">${expiry} For your security, don’t share it.</p>
  <table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr><td bgcolor="#144cbc" style="background:#144cbc;border-radius:9px;"><a href="${href}" style="display:inline-block;background:#144cbc;border:1px solid #144cbc;border-radius:9px;color:#ffffff;font-size:15px;line-height:20px;font-weight:700;padding:12px 18px;text-decoration:none;">Open verification page</a></td></tr></table>
  <p style="margin:22px 0 0;padding-top:16px;border-top:1px solid #e1e8f4;color:#34496c;font-size:13px;line-height:19px;">If you didn’t request this email, you can safely ignore it.</p>
</td></tr>
<tr><td align="center" style="padding:16px 8px 0;color:#34496c;font-size:12px;line-height:17px;">BlinkMyAd &middot; Account verification</td></tr>
</table>
</td></tr></table>
</body></html>`,
  };
}

export function createResendSender(settings: AuthSettings): EmailSender {
  return async email => {
    if (!settings.resendApiKey || !settings.mailFrom) throw new Error("Email transport not configured");
    let result: Response;
    try {
      result = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: "Bearer " + settings.resendApiKey, "Content-Type": "application/json" },
        body: JSON.stringify({ from: email.html && !settings.mailFrom.includes("<") ? "BlinkMyAd <" + settings.mailFrom + ">" : settings.mailFrom,
          to: [email.to], subject: email.subject, text: email.text, ...(email.html ? { html: email.html } : {}) }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      // No credentials, recipient addresses or provider response bodies in logs.
      process.stderr.write("Resend email request failed: network or timeout\n");
      throw new Error("Email provider unreachable");
    }
    if (!result.ok) {
      let providerCode = "unknown";
      try {
        const response: unknown = await result.json();
        if (response && typeof response === "object" && "name" in response &&
            typeof response.name === "string" && /^[a-zA-Z_]{1,48}$/.test(response.name)) {
          providerCode = response.name;
        }
      } catch { /* no provider message required */ }
      process.stderr.write("Resend email delivery rejected: HTTP " + result.status +
        ", provider code " + providerCode + "\n");
      throw new Error("Email provider rejected request");
    }
  };
}
