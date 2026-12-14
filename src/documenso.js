// Envelope status and sealed PDFs, read from the issuer's Documenso instance (DOCUMENSO_URL) with the API token dedicated
// to the Worker, "offre-ecrin - espace client", revocable on its own. Variable: DOCUMENSO_URL. Secret: DOCUMENSO_API.
//
//   GET /envelope/{enveloppe}                                 envelope items (quote, annex), in order;
//                                                             signers, with their status and their signing token
//   GET /envelope/item/{élément}/download?version=signed      sealed PDF of the item

export const documensoReady = (env) => Boolean(env.DOCUMENSO_URL && env.DOCUMENSO_API);
// Documenso's origin, the only one allowed to frame its signing panel in the pages (frame-src): '' without DOCUMENSO_URL.
export const documensoOrigin = (env) => { try { return new URL(env.DOCUMENSO_URL).origin; } catch { return ''; } };
const ENVELOPE = /^envelope_[a-z0-9]{8,40}$/;

// The envelope as Documenso knows it: status, items, recipients with their status, their date, their token, the reason
// for a refusal. null if it no longer exists (deleted) or if the identifier is not an envelope identifier; an error if
// Documenso responds badly.
export async function readEnvelope(env, envelope) {
  if (!documensoReady(env) || !ENVELOPE.test(envelope || '')) return null;
  const base = env.DOCUMENSO_URL.replace(/\/+$/, '');
  const e = await fetch(`${base}/envelope/${envelope}`, { headers: { authorization: env.DOCUMENSO_API } });
  if (e.status === 404) return null;
  if (!e.ok) throw new Error(`Documenso, enveloppe : ${e.status}`);
  const d = await e.json();
  return d.deletedAt ? null : d;
}

// The issuer's signature in an envelope signed by both sides (agreement, order 1), read at display time for the signed-in
// issuer: { lien } while it is missing, { signeLe } if Documenso already knows it, null if the envelope does not expect it.
// The link is never stored in the database: a redone envelope is followed automatically, through the page's `enveloppe` column.
export async function issuerSignature(env, envelope, isIssuer) {
  const d = await readEnvelope(env, envelope);
  if (!d) return null;
  const base = env.DOCUMENSO_URL.replace(/\/+$/, '');
  const r = (d.recipients || []).find((x) => x.role === 'SIGNER' && isIssuer(x.email));
  if (!r) return null;
  if (r.signingStatus === 'SIGNED') return { signeLe: new Date(r.signedAt || d.completedAt || Date.now()).toISOString() };
  if (d.status !== 'PENDING' || r.signingStatus !== 'NOT_SIGNED' || !/^[A-Za-z0-9_-]{8,64}$/.test(r.token || '')) return null;
  return { lien: `${base.replace(/\/api\/v\d+$/, '')}/sign/${r.token}` };
}

// The sealed PDF of item number `ordre` (1: quote, 2: annex) of a completed envelope, as a stream; otherwise null.
export async function signedPdf(env, envelope, order) {
  const d = await readEnvelope(env, envelope);
  if (d?.status !== 'COMPLETED') return null;
  const base = env.DOCUMENSO_URL.replace(/\/+$/, '');
  const h = { authorization: env.DOCUMENSO_API };
  const element = [...(d.envelopeItems || [])].sort((x, y) => (x.order || 0) - (y.order || 0))[order - 1];
  if (!element) return null;
  const r = await fetch(`${base}/envelope/item/${encodeURIComponent(element.id)}/download?version=signed`, { headers: h });
  if (!r.ok) throw new Error(`Documenso, téléchargement : ${r.status}`);
  return r.body;
}
