// Template for emails to clients and notifications to the issuer, approved on 2026-10-01.
// No brand and no company name. Sign-in codes do not go through it: bare HTML (locale texts, emails.code).
// The values received are already escaped by the caller (esc from views.js): nothing is escaped here. Inside a style="…"
// attribute, never a double quote.
const SANS = 'Arial,Helvetica,sans-serif', SERIF = "Georgia,'Times New Roman',serif";

// Template: navy banner, white card, blue button. Tables and inline styles, the only ones every mail client reads.
// lang: the language of the texts, the issuer's (src/i18n.js).
export function template({ title, intro, citation, button, link, note, footer, lang }) {
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light"><title>${title}</title></head>
<body style="margin:0;padding:0;background:#e6eaf2">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#e6eaf2"><tr><td align="center" style="padding:32px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:8px;overflow:hidden">
<tr><td style="border-top:4px solid #1b3a8f;padding:32px 32px 8px;font-family:${SERIF};font-size:22px;line-height:1.3;color:#16181b">${title}</td></tr>
<tr><td style="padding:8px 32px;font-family:${SANS};font-size:15px;line-height:1.55;color:#16181b">${intro}</td></tr>
${citation ? `<tr><td style="padding:8px 32px"><div style="border-left:3px solid #3d63d6;background:#eef2fb;padding:12px 16px;font-family:${SERIF};font-style:italic;font-size:15px;line-height:1.5;color:#16181b">${citation}</div></td></tr>` : ''}
<tr><td style="padding:20px 32px 8px"><a href="${link}" style="display:inline-block;background:#1b3a8f;color:#ffffff;text-decoration:none;font-family:${SANS};font-weight:bold;font-size:15px;padding:12px 24px;border-radius:6px">${button}</a></td></tr>
${note ? `<tr><td style="padding:4px 32px 0;font-family:${SANS};font-size:13px;line-height:1.5;color:#5a6272">${note}</td></tr>` : ''}
<tr><td style="padding:28px 32px 28px"><div style="border-top:1px solid #d9dfeb;padding-top:16px;font-family:${SANS};font-size:12px;line-height:1.5;color:#5a6272">${footer}</div></td></tr>
</table></td></tr></table>
</body></html>`;
}
