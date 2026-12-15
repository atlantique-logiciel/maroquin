#!/usr/bin/env python3
"""Daily monitoring of Maroquin and the signing server, set up on 2026-10-20 (Maroquin review of 2026-10-19).

Started by maroquin-veille.timer, every day at 07:40. Read-only everywhere: the Maroquin D1 database, and the signing
server's database, over SSH, in a read-only transaction. Five discrepancies, each with its own alert episode
(~/bin/alerte: an email to the issuer, one thread per episode, nothing more while it stays open, ✅ at the first
clean run):
- maroquin/signature-perdue: a signer or a co-signer signed or declined in Documenso more than an hour ago, with
  neither a `signature` row for the document nor a refusal on their page (`refuse_le`): webhook lost, and the
  15-minute catch-up down;
- maroquin/lien-mort: the page of a document still to be signed leads to an envelope that is missing or deleted;
- maroquin/apres-accord: a quote accepted in Maroquin (table `acceptation`) is signed, declined or closed in Documenso,
  on the signer's page or a co-signer's, with nothing in the database: the Worker ignores Documenso after an
  acceptance, the page stays accepted. An accepted page never counts in the two discrepancies above;
- maroquin/avis-epuises: a notification failed five times, it will no longer be sent;
- maroquin/webhook: the team's webhook is disabled, targets an address other than Maroquin, or calls have
  failed since the previous run.
The heartbeat is the last instruction, on the signing server's host, in ~/.config/battements/maroquin-veille:
the sentinel reads it, and alerts if it is more than 30 hours old.
State: ~/.local/state/offre-ecrin/veille.json.

    scripts/monitor.py             one run, alerts and heartbeat included
    scripts/monitor.py --dry-run   the same run, discrepancies on screen, no alert, no heartbeat
"""
import argparse
import datetime as dt
import json
import os
import re
import socket
import subprocess
import sys
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parent.parent
STATE = Path.home() / '.local/state/offre-ecrin/veille.json'
TOKEN = Path.home() / '.config/offre-ecrin/cloudflare-token'
WRANGLER = ROOT / 'node_modules/.bin/wrangler'
ALERT = Path.home() / 'bin/alerte'
sys.path.insert(0, str(ROOT / 'scripts'))
from settings import DB, SITE, ops  # noqa: E402  wrangler.toml and exploitation.toml, out of git

WEBHOOK = f'{SITE}/api/documenso'
# The issuer's team on the signing server: the one whose webhook calls this Worker.
TEAM = f'(SELECT w0."teamId" FROM "Webhook" w0 WHERE w0."webhookUrl" = \'{WEBHOOK}\' ORDER BY w0.id LIMIT 1)'
DELAY = dt.timedelta(hours=1)  # the webhook arrives within seconds, the catch-up within 15 minutes
PARIS = ZoneInfo('Europe/Paris')
SOURCE = f'{socket.gethostname()} · offre-ecrin/scripts/monitor.py'

SIGNING_SERVER_SQL = f'''
BEGIN READ ONLY;
SELECT json_build_object(
  'webhooks', (SELECT coalesce(json_agg(json_build_object('url', w."webhookUrl", 'actif', w.enabled,
                 'evenements', w."eventTriggers")), '[]') FROM "Webhook" w WHERE w."teamId" = {TEAM}),
  'echecs', (SELECT coalesce(json_agg(json_build_object('evenement', c.event, 'code', c."responseCode",
                 'a', c."createdAt") ORDER BY c."createdAt"), '[]')
               FROM "WebhookCall" c JOIN "Webhook" w ON w.id = c."webhookId"
              WHERE w."teamId" = {TEAM} AND c.status = 'FAILED' AND c."createdAt" > now() - interval '8 days'),
  'destinataires', (SELECT coalesce(json_agg(json_build_object('token', r.token, 'statut', r."signingStatus",
                 'signe_le', r."signedAt", 'enveloppe', e.id, 'etat', e.status, 'supprimee', e."deletedAt",
                 'modifiee', e."updatedAt")), '[]')
               FROM "Recipient" r JOIN "Envelope" e ON e.id = r."envelopeId"
              WHERE e."teamId" = {TEAM} AND e.type = 'DOCUMENT')
);
COMMIT;
'''

# The signer's and the co-signers' pages, never a reader's, as in the Worker's 15-minute catch-up. The document's signature
# or refusal and its acceptance (2026-12-15) are read on the signer's page, as in the Worker; the page's own refusal while
# another signer can still sign (refuse_le), on itself. Also run by tests/monitor_bench.py, on schema.sql.
PAGES_SQL = ('SELECT d.jeton, d.nom, d.offre, d.lien, d.lien_securite, d.lien_bi, d.refuse_le, s.statut, x.a AS accepte '
             'FROM destinataire d LEFT JOIN signature s ON s.jeton = COALESCE(d.page_signataire, d.jeton) '
             'LEFT JOIN acceptation x ON x.jeton = COALESCE(d.page_signataire, d.jeton) '
             'WHERE (d.page_signataire IS NULL OR d.cosigne = 1) AND d.retire_le IS NULL')


def now():
    return dt.datetime.now(dt.timezone.utc)


def instant(iso):
    """A UTC instant. The signing server returns its dates without a time zone: they are in UTC."""
    if not iso:
        return None
    x = dt.datetime.fromisoformat(str(iso).replace('Z', '+00:00'))
    return (x if x.tzinfo else x.replace(tzinfo=dt.timezone.utc)).astimezone(dt.timezone.utc)


def fr_date(iso):
    x = instant(iso).astimezone(PARIS)
    return f'{x:%d/%m/%Y} à {x.hour} h {x:%M}'


def expired_docs():
    """The documents whose validity has passed, according to the R2 catalog (scripts/r2.py): their envelope
    may be closed."""
    sys.path.insert(0, str(ROOT / 'scripts'))
    import r2 as R
    data = R.R2().read(R.CATALOG)
    if data is None:
        raise RuntimeError('catalogue.json absent de R2')
    today = dt.datetime.now(PARIS).date()
    output = set()
    for d in json.loads(data)['documents']:
        m = re.fullmatch(r'(\d{2})/(\d{2})/(\d{4})', d['offre'].get('valide') or '')
        if m and dt.date(int(m[3]), int(m[2]), int(m[1])) < today:
            output.add(d['cle'])
    return output


def read_d1(sql):
    env = {**os.environ, 'CLOUDFLARE_API_TOKEN': TOKEN.read_text().strip(), 'WRANGLER_SEND_METRICS': 'false'}
    r = subprocess.run([str(WRANGLER), 'd1', 'execute', DB, '--remote', '--json', '--command', sql],
                       cwd=ROOT, capture_output=True, text=True, env=env, timeout=180)
    if r.returncode:
        raise RuntimeError(f'D1 : {(r.stderr or r.stdout).strip()[-400:]}')
    return json.loads(r.stdout)[0]['results']


def read_signing_server():
    command = ['ssh', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15', ops('signing_server', 'ssh'),
                f'docker exec -i {ops("signing_server", "db_container")} sh -c \'psql -qAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"\'']
    r = subprocess.run(command, input=SIGNING_SERVER_SQL, capture_output=True, text=True, timeout=120)
    if r.returncode:
        raise RuntimeError(f'parapheur : {(r.stderr or r.stdout).strip()[-400:]}')
    line = next((l for l in r.stdout.splitlines() if l.startswith('{')), None)
    if not line:
        raise RuntimeError('parapheur : réponse vide')
    return json.loads(line)


def token_from_link(link):
    m = re.search(r'/sign/([A-Za-z0-9_-]{8,64})$', link or '')
    return m.group(1) if m else None


def discrepancies(pages, notifications, signing_server, since, t, expired=frozenset()):
    """{episode key: (subject, finding, lines, action)} of the day's discrepancies; empty if all is well."""
    output = {}
    by_token = {r['token']: r for r in signing_server['destinataires'] if r.get('token')}
    lost, dead, after = [], [], []
    for p in pages:
        link = p.get('lien') or (p.get('lien_securite') if p.get('offre') == 'securite' else
                                 p.get('lien_bi') if p.get('offre') == 'bi' else None)
        token = token_from_link(link)
        # Recorded in the database: the document's signature or refusal, or the page's own refusal while another signer
        # can still sign. Neither lost nor dead.
        if not token or p.get('statut') or p.get('refuse_le'):
            continue
        name = p.get('nom') or '?'
        r = by_token.get(token)
        if r is None or r.get('supprimee') or r['etat'] in ('CANCELLED', 'DRAFT'):
            # Expired quote: its envelope may be closed, the page says so. Accepted quote: it no longer needs one.
            if p.get('offre') not in expired and not p.get('accepte'):
                state = 'introuvable' if r is None else 'supprimée' if r.get('supprimee') else f"à l’état {r['etat']}"
                dead.append(f"{name} : enveloppe {state}" + (f", {r['enveloppe']}" if r else ''))
            continue
        if r['statut'] == 'SIGNED':
            what = 'signé chez Documenso'
        elif r['statut'] == 'REJECTED':
            what = 'refusé chez Documenso'
        elif r['etat'] in ('COMPLETED', 'REJECTED'):
            what = f"enveloppe close chez Documenso ({r['etat']})"
        else:
            continue
        when = instant(r.get('signe_le')) or instant(r.get('modifiee'))
        if p.get('accepte'):
            # Accepted in Maroquin (2026-12-15): the Worker ignores Documenso from then on, no catch-up to wait for. The
            # acceptance's date: AAAA-MM-JJ, or an instant, read as its day in Paris.
            on = f" le {fr_date(when.isoformat())}" if when else ''
            after.append(f"{name} : {what}{on}, enveloppe {r['enveloppe']}, "
                         f"accord du {instant(p['accepte']).astimezone(PARIS):%d/%m/%Y}")
        elif when and t - when > DELAY:
            lost.append(f"{name} : {what} le {fr_date(when.isoformat())}, enveloppe {r['enveloppe']}")
    if lost:
        output['maroquin/signature-perdue'] = (
            'Maroquin : signature absente de la base',
            'Documenso a recueilli une signature ou un refus que le maroquin ignore : la page reste « à signer », '
            'aucun avis n’est parti.', lost,
            '→ lire les Workers Logs du Worker offre-ecrin, tâche de 15 minutes et webhook')
    if dead:
        output['maroquin/lien-mort'] = (
            'Maroquin : lien de signature mort',
            'La page d’un document encore à signer mène à une enveloppe qui n’existe plus : « Signer ici » échoue.',
            dead, '→ poser le lien de l’enveloppe en cours sur la page, en base')
    if after:
        output['maroquin/apres-accord'] = (
            'Maroquin : signature après l’accord',
            'Documenso a recueilli une signature ou un refus après l’accord noté : le maroquin l’ignore, la page reste acceptée.',
            after, '→ signature à garder : retirer l’accord noté, le maroquin range la signature et ses avis sous 15 minutes. '
                   'Refus avec un accord maintenu : retirer l’accord, puis, l’avis du refus reçu, le noter de nouveau.')
    if notifications:
        output['maroquin/avis-epuises'] = (
            'Maroquin : avis jamais partis',
            'Cinq essais en échec : ces avis ne partiront plus d’eux-mêmes.',
            [f"{a['type']} pour la page {str(a['jeton'])[:4]}…, posé le {fr_date(a['prevu_le'])}" for a in notifications],
            '→ lire les Workers Logs, puis l’état de l’envoi d’e-mails d’OCI')
    problems = []
    hooks = signing_server['webhooks']
    if not any(h['actif'] and h['url'] == WEBHOOK for h in hooks):
        problems.append(f"aucun webhook actif vers {WEBHOOK} : "
                     + (', '.join(f"{h['url']} ({'actif' if h['actif'] else 'coupé'})" for h in hooks) or 'aucun webhook'))
    for e in signing_server['echecs']:
        if instant(e['a']) > since:
            problems.append(f"appel {e['evenement']} du {fr_date(e['a'])} en échec, code {e['code']}")
    if problems:
        output['maroquin/webhook'] = (
            'Maroquin : webhook du parapheur en échec',
            'Le parapheur prévient mal le maroquin : signatures et refus n’arrivent que par le rattrapage de 15 minutes.',
            problems, '→ table WebhookCall du parapheur, puis les Workers Logs du Worker offre-ecrin')
    return output


def alert(key, subject, finding, lines, action):
    body = '\n'.join([finding, '', *[f'- {l}' for l in lines], '', action])
    subprocess.run([str(ALERT), 'envoyer', key, subject, '--corps', body, '--source', SOURCE], check=True,
                   capture_output=True, text=True, timeout=180)


def restore(key):
    subprocess.run([str(ALERT), 'retabli', key, '--source', SOURCE], check=True,
                   capture_output=True, text=True, timeout=180)


def beat():
    command = ('mkdir -p ~/.config/battements && printf "%s 1800 %s\\n" "$(date +%s)" '
               f'"Veille du maroquin ({socket.gethostname().capitalize()})" '
                '> ~/.config/battements/maroquin-veille')
    subprocess.run(['ssh', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15', ops('signing_server', 'ssh'), command],
                   check=True, capture_output=True, text=True, timeout=60)


KEYS = ('maroquin/signature-perdue', 'maroquin/lien-mort', 'maroquin/apres-accord', 'maroquin/avis-epuises', 'maroquin/webhook')


def main():
    a = argparse.ArgumentParser(description='Veille quotidienne du maroquin et du parapheur.')
    a.add_argument('--dry-run', action='store_true', help='écarts à l’écran, ni alerte ni battement')
    args = a.parse_args()
    t = now()
    try:
        previous = json.loads(STATE.read_text())
    except (OSError, ValueError):
        previous = {}
    since = instant(previous.get('passage')) or t - dt.timedelta(hours=26)
    pages = read_d1(PAGES_SQL)
    # A notification abandoned for lack of purpose (abandonne_le, src/notifications.js) is not a failure: the monitoring run ignores it.
    notifications = read_d1('SELECT cle, type, jeton, essais, prevu_le FROM avis WHERE envoye_le IS NULL AND essais >= 5 AND abandonne_le IS NULL')
    signing_server = read_signing_server()
    found = discrepancies(pages, notifications, signing_server, since, t, expired_docs())
    summary = (f"{len(pages)} pages de signataire, {len(signing_server['destinataires'])} destinataires au parapheur, "
             f"{len(notifications)} avis épuisés, {sum(1 for e in signing_server['echecs'] if instant(e['a']) > since)} appels du webhook "
             f"en échec depuis le {fr_date(since.isoformat())}")
    if args.dry_run:
        print(f'À blanc : {summary}.')
        for key, (subject, finding, lines, action) in found.items():
            print(f'\n{key} · {subject}\n{finding}\n' + '\n'.join(f'- {l}' for l in lines) + f'\n{action}')
        if not found:
            print('Aucun écart.')
        return
    for key in KEYS:
        if key in found:
            alert(key, *found[key])
        else:
            restore(key)
    STATE.parent.mkdir(parents=True, exist_ok=True)
    STATE.write_text(json.dumps({'passage': t.isoformat(timespec='seconds'), 'bilan': summary,
                                'ecarts': {k: v[2] for k, v in found.items()}}, ensure_ascii=False, indent=1) + '\n')
    print(f"{summary}. {'Écarts : ' + ', '.join(found) if found else 'Aucun écart.'}")
    beat()  # last instruction: a run that crashes sends no heartbeat


if __name__ == '__main__':
    main()
    sys.exit(0)
