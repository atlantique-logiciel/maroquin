// Sends an email through the HTTPS API of OCI Email Delivery (SubmitEmail), the request signed with the API key of the
// Worker's OCI identity, which has rights only on the compartment of the issuer's sender.
//
// OCI signature: draft-cavage-http-signatures, RSA-SHA256, over x-date, (request-target), host, content-length,
// content-type and x-content-sha256. x-date rather than date, which some environments do not let you set.
//
// Variables: OCI_REGION, OCI_TENANCY, OCI_UTILISATEUR, OCI_EMPREINTE, OCI_COMPARTIMENT, EXPEDITEUR, EXPEDITEUR_NOM, REPONSE_A.
// A message can carry its own sender (expediteur), under the same name: the sign-in codes, EXPEDITEUR_CODE.
// Secret: OCI_CLE, PKCS#8 private key in PEM format.

const PATH = '/20220926/actions/submitEmail';
const enc = new TextEncoder();
const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));

let cache = null; // { pem, cle }
async function privateKey(pem) {
  if (cache?.pem === pem) return cache.cle;
  const der = Uint8Array.from(atob(String(pem).replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  cache = { pem, cle: key };
  return key;
}

export const emailReady = (env) =>
  Boolean(env.OCI_CLE && env.OCI_REGION && env.OCI_TENANCY && env.OCI_UTILISATEUR && env.OCI_EMPREINTE && env.OCI_COMPARTIMENT && env.EXPEDITEUR);

// Builds the signed request without sending it: kept separate for the tests.
export async function signedRequest(env, { to, subject, text, html, headerFields = null, sender = null, now = new Date() }) {
  const hostName = `cell0.submit.email.${env.OCI_REGION}.oci.oraclecloud.com`;
  const content = JSON.stringify({
    sender: { senderAddress: { email: sender || env.EXPEDITEUR, name: env.EXPEDITEUR_NOM || undefined }, compartmentId: env.OCI_COMPARTIMENT },
    recipients: { to: [{ email: to }] },
    subject: subject,
    bodyText: text,
    ...(html ? { bodyHtml: html } : {}),
    ...(env.REPONSE_A ? { replyTo: [{ email: env.REPONSE_A }] } : {}),
    ...(headerFields ? { headerFields: headerFields } : {}),
  });
  const bytes = enc.encode(content);
  const requestHeaders = {
    'x-date': now.toUTCString(),
    host: hostName,
    'content-length': String(bytes.length),
    'content-type': 'application/json',
    'x-content-sha256': b64(await crypto.subtle.digest('SHA-256', bytes)),
  };
  const signedHeaders = ['x-date', '(request-target)', 'host', 'content-length', 'content-type', 'x-content-sha256'];
  const signingString = signedHeaders.map((h) => (h === '(request-target)' ? `(request-target): post ${PATH}` : `${h}: ${requestHeaders[h]}`)).join('\n');
  const signature = b64(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', await privateKey(env.OCI_CLE), enc.encode(signingString)));
  const keyId = `${env.OCI_TENANCY}/${env.OCI_UTILISATEUR}/${env.OCI_EMPREINTE}`;
  const { host, 'content-length': _length, ...toSend } = requestHeaders; // set by fetch itself, to the same values
  return {
    url: `https://${hostName}${PATH}`,
    init: {
      method: 'POST',
      body: bytes,
      headers: {
        ...toSend,
        authorization: `Signature version="1",keyId="${keyId}",algorithm="rsa-sha256",headers="${signedHeaders.join(' ')}",signature="${signature}"`,
      },
    },
    signingString,
  };
}

// Sends the email. Returns { messageId, envelopeId } or throws an error that holds nothing of the content.
export async function sendEmail(env, message) {
  const { url, init } = await signedRequest(env, message);
  const r = await fetch(url, init);
  if (!r.ok) {
    const detail = (await r.text()).slice(0, 200);
    throw new Error(`OCI Email Delivery : ${r.status} ${detail}`);
  }
  const d = await r.json();
  if ((d.suppressedRecipients || []).length) throw new Error('OCI Email Delivery : destinataire sur liste de suppression');
  return { messageId: d.messageId, envelopeId: d.envelopeId };
}
