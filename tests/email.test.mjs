// Check of email.js: signed OCI request, verified with the public key. No network call.
import { signedRequest, emailReady } from '../src/email.js';
import { codeMessage } from '../src/code.js';
import { ISSUER } from './identity.mjs';

const ALGO = { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' };
const keyPair = await crypto.subtle.generateKey(ALGO, true, ['sign', 'verify']);
const pkcs8 = Buffer.from(await crypto.subtle.exportKey('pkcs8', keyPair.privateKey)).toString('base64');
const pem = `-----BEGIN PRIVATE KEY-----\n${pkcs8.match(/.{1,64}/g).join('\n')}\n-----END PRIVATE KEY-----\n`;
const env = {
  ISSUER,
  OCI_REGION: 'eu-paris-1', OCI_TENANCY: 'ocid1.tenancy.oc1..t', OCI_UTILISATEUR: 'ocid1.user.oc1..u', OCI_EMPREINTE: 'aa:bb',
  OCI_COMPARTIMENT: 'ocid1.compartment.oc1..c', EXPEDITEUR: 'maroquin@example.org', EXPEDITEUR_NOM: 'SFL', OCI_CLE: pem,
  REPONSE_A: 'issuer@example.org',
};

let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'ÉCHEC'} ${name}${detail ? ' → ' + detail : ''}`); };

const now = new Date('2026-09-29T16:00:00Z');
const { url, init, signingString } = await signedRequest(env, { to: 'client@example.com', subject: 'Code', text: 'Texte', html: '<p>Texte</p>', now });
const content = JSON.parse(new TextDecoder().decode(init.body));

check('adresse de soumission de Paris', url === 'https://cell0.submit.email.eu-paris-1.oci.oraclecloud.com/20220926/actions/submitEmail');
check('expéditeur et compartiment', content.sender.senderAddress.email === env.EXPEDITEUR && content.sender.compartmentId === env.OCI_COMPARTIMENT);
check('un seul destinataire, en « to »', content.recipients.to.length === 1 && content.recipients.to[0].email === 'client@example.com' && !content.recipients.cc);
check('texte et HTML', content.bodyText === 'Texte' && content.bodyHtml === '<p>Texte</p>');
check('réponse adressée à la SFL', content.replyTo?.[0]?.email === 'issuer@example.org');
const auth = init.headers.authorization;
const m = auth.match(/^Signature version="1",keyId="([^"]+)",algorithm="rsa-sha256",headers="([^"]+)",signature="([^"]+)"$/);
check('en-tête Authorization au format OCI', Boolean(m), auth.slice(0, 60));
check('keyId = location/utilisateur/empreinte', m && m[1] === 'ocid1.tenancy.oc1..t/ocid1.user.oc1..u/aa:bb');
check('en-têtes signés', m && m[2] === 'x-date (request-target) host content-length content-type x-content-sha256');
check('chaîne signée : cible de la requête', signingString.includes('(request-target): post /20220926/actions/submitEmail'));
check('chaîne signée : x-date', signingString.startsWith(`x-date: ${now.toUTCString()}\n`) && init.headers['x-date'] === now.toUTCString());
check('chaîne signée : longueur du corps', signingString.includes(`content-length: ${init.body.length}`));
const digest = Buffer.from(await crypto.subtle.digest('SHA-256', init.body)).toString('base64');
check('empreinte du corps', init.headers['x-content-sha256'] === digest && signingString.includes(`x-content-sha256: ${digest}`));
const good = m && await crypto.subtle.verify('RSASSA-PKCS1-v1_5', keyPair.publicKey, Buffer.from(m[3], 'base64'), new TextEncoder().encode(signingString));
check('signature vérifiée par la clé publique', good);
check('host et content-length laissés à fetch', !('host' in init.headers) && !('content-length' in init.headers));
check('prêt si tout est configuré', emailReady(env) && !emailReady({ ...env, OCI_CLE: '' }));
const withEnv = await signedRequest(env, { to: 'x@example.com', subject: 's', text: 't', headerFields: { 'List-Unsubscribe': '<https://maroquin.example.org/desabonnement>', 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } });
const withHeadersBody = JSON.parse(new TextDecoder().decode(withEnv.init.body));
check('en-têtes transmis dans headerFields', withHeadersBody.headerFields?.['List-Unsubscribe'] === '<https://maroquin.example.org/desabonnement>' && withHeadersBody.headerFields?.['List-Unsubscribe-Post'] === 'List-Unsubscribe=One-Click');
check('sans en-têtes : pas de headerFields', !('headerFields' in content));
// Sign-in codes from the issuer's own address since 2026-11-17, under the same name; the other emails stay with EXPEDITEUR.
const codeEnv = { ...env, EXPEDITEUR_CODE: 'issuer@example.org', URL_CONNEXION: 'https://maroquin.example.org/connexion' };
const code = JSON.parse(new TextDecoder().decode((await signedRequest(codeEnv, codeMessage(codeEnv, 'client@example.com', '123456'))).init.body));
check('code : expéditeur EXPEDITEUR_CODE, même nom', code.sender.senderAddress.email === 'issuer@example.org' && code.sender.senderAddress.name === 'SFL');
const other = JSON.parse(new TextDecoder().decode((await signedRequest(codeEnv, { to: 'x@example.com', subject: 's', text: 't' })).init.body));
check('autre e-mail : expéditeur EXPEDITEUR', other.sender.senderAddress.email === env.EXPEDITEUR);
const noCode = JSON.parse(new TextDecoder().decode((await signedRequest(codeEnv, codeMessage({ ...codeEnv, EXPEDITEUR_CODE: '' }, 'client@example.com', '123456'))).init.body));
check('code sans EXPEDITEUR_CODE : expéditeur EXPEDITEUR', noCode.sender.senderAddress.email === env.EXPEDITEUR);

console.log(failures ? `${failures} échec(s)` : 'tous les cas passent');
process.exit(failures ? 1 : 0);
