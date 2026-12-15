"""Test bench for scripts/monitor.py, outside production (2026-12-15): the day's discrepancies when a quote accepted in
Maroquin is signed, declined or closed in Documenso, next to the lost signatures and dead links of the other pages. Pages
written as the run's query returns them, then read by that query from an in-memory SQLite database on schema.sql;
simulated signing server, fictitious names. No network call and no command: subprocess refuses to run, so neither
wrangler, ssh, the alert tool nor the heartbeat; main never runs, and the state file is neither read nor written.
Usage: python3 -I tests/monitor_bench.py [scripts/monitor.py]. Not part of npm test, which only reads tests/*.test.mjs."""
import datetime as dt, importlib.machinery, importlib.util, os, pathlib, sqlite3, sys, types

SCRIPT = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else pathlib.Path(__file__).resolve().parent.parent / 'scripts/monitor.py').resolve()
SCHEMA = SCRIPT.parent.parent / 'schema.sql'
# The fictitious deployment, given explicitly, and no operator's tools: the bench never reads the real ones.
os.environ['MAROQUIN_CONFIG'] = str(SCRIPT.parent.parent / 'wrangler.example.toml')
os.environ['MAROQUIN_OUTILS'] = os.devnull


def load():
    loader = importlib.machinery.SourceFileLoader('veille_banc', str(SCRIPT))
    spec = importlib.util.spec_from_loader('veille_banc', loader)
    m = importlib.util.module_from_spec(spec)
    loader.exec_module(m)

    def refused(argv, *a, **kw):
        raise AssertionError(f'commande lancée par le banc : {argv[:1]}')
    m.subprocess = types.SimpleNamespace(run=refused)
    return m


m = load()
failures = 0


def check(name, ok, detail=''):
    global failures
    if not ok:
        failures += 1
    print(f"{'ok  ' if ok else 'ÉCHEC'} {name}{' → ' + str(detail) if detail else ''}")


NOW = dt.datetime(2026, 10, 26, 9, 0, tzinfo=dt.timezone.utc)  # 10:00 in Paris, winter time
SINCE = NOW - dt.timedelta(hours=26)
# The signing server's dates: UTC, without a time zone.
TWO_HOURS_AGO, TEN_MINUTES_AGO = '2026-10-26T07:00:00', '2026-10-26T08:50:00'
SIGN = 'https://parapheur.example/sign/'


def page(token, name, offer, accepted=None, status=None):
    """A signer's page as the run's query returns it: statut, its signature or refusal in the database; accepte, the date
    of its acceptance."""
    return {'jeton': f'jeton{token}', 'nom': name, 'offre': offer, 'lien': SIGN + token, 'lien_securite': None, 'lien_bi': None,
            'statut': status, 'accepte': accepted}


def recipient(token, status='NOT_SIGNED', state='PENDING', signed_on=None, deleted=None):
    """A recipient of the signing server, as read_signing_server returns it, with its envelope."""
    return {'token': token, 'statut': status, 'signe_le': signed_on, 'enveloppe': f'envelope_{token}', 'etat': state,
            'supprimee': deleted, 'modifiee': signed_on or '2026-10-25T12:00:00'}


def run(pages, *recipients):
    """The day's discrepancies: the webhook to Maroquin active, no failed call, no exhausted notification."""
    server = {'webhooks': [{'url': m.WEBHOOK, 'actif': True, 'evenements': ['DOCUMENT_COMPLETED']}], 'echecs': [],
              'destinataires': list(recipients)}
    return m.discrepancies(pages, [], server, SINCE, NOW)


def names(out, key):
    """The pages named by the lines of a discrepancy."""
    return [line.split(' : ')[0] for line in out.get(key, (None, None, [], None))[2]]


LEA = page('leamarge0001', 'Léa Martin — marge', 'marge', accepted='2026-10-24')
PAUL = page('paulplan0001', 'Paul Martin — planning', 'planning', accepted='2026-10-21')

# 1. Accepted, then signed in Documenso: an alert of its own, never a lost signature
out = run([LEA], recipient('leamarge0001', 'SIGNED', 'COMPLETED', TWO_HOURS_AGO))
check('accepté puis signé dans Documenso : alerte à part', 'maroquin/apres-accord' in out and 'maroquin/signature-perdue' not in out, sorted(out))
subject, finding, lines, action = out.get('maroquin/apres-accord', (None, None, None, None))
check('alerte après l’accord : sujet, constat et action du design, une ligne datée par page',
      subject == 'Maroquin : signature après l’accord'
      and finding == 'Documenso a recueilli une signature ou un refus après l’accord noté : le maroquin l’ignore, la page reste acceptée.'
      and action == '→ voir avec le client, puis retirer l’accord noté s’il le faut'
      and lines == ['Léa Martin — marge : signé chez Documenso le 26/10/2026 à 8\xa0h\xa000, enveloppe envelope_leamarge0001, accord du 24/10/2026'],
      lines)

# 2. Accepted, its envelope deleted or unknown to the signing server: never a dead link. The same pages without the
# acceptance: dead links, as before.
out2 = run([LEA, PAUL], recipient('leamarge0001', deleted='2026-10-25T10:00:00'))
check('accepté, enveloppe supprimée : pas de lien mort', 'maroquin/lien-mort' not in out2, sorted(out2))
witness = run([{**LEA, 'accepte': None}, {**PAUL, 'accepte': None}], recipient('leamarge0001', deleted='2026-10-25T10:00:00'))
check('non accepté, enveloppe supprimée ou inconnue : lien mort, comme avant, témoin',
      names(witness, 'maroquin/lien-mort') == ['Léa Martin — marge', 'Paul Martin — planning'], sorted(witness))

# 3. Not accepted, signed in Documenso more than an hour ago, nothing in the database
out3 = run([page('annecrm00001', 'Anne Morel — CRM', 'crm')], recipient('annecrm00001', 'SIGNED', 'COMPLETED', TWO_HOURS_AGO))
check('non accepté puis signé : signature perdue, comme avant', 'maroquin/signature-perdue' in out3, sorted(out3))

# 4. Accepted: signed, declined or closed in Documenso, reported at once, the catch-up will not come; pending or cancelled,
# nothing
out4 = run([LEA, PAUL, page('loufabre0001', 'Lou Fabre — BI', 'bi', accepted='2026-10-22'),
            page('marcclot0001', 'Marc Dupont — clôture', 'cloture', accepted='2026-10-23'),
            page('ninaregi0001', 'Nina Roux — registre', 'registre', accepted='2026-10-23')],
           recipient('leamarge0001', 'SIGNED', 'COMPLETED', TWO_HOURS_AGO), recipient('paulplan0001', 'REJECTED', 'REJECTED', TEN_MINUTES_AGO),
           recipient('loufabre0001', state='REJECTED'), recipient('marcclot0001'), recipient('ninaregi0001', state='CANCELLED'))
check('accepté : signé, refusé ou clos dans Documenso, signalé sans attendre ; en attente ou annulé, rien',
      sorted(out4) == ['maroquin/apres-accord'] and names(out4, 'maroquin/apres-accord') == ['Léa Martin — marge', 'Paul Martin — planning', 'Lou Fabre — BI'],
      out4.get('maroquin/apres-accord', (None, None, None))[2])

# 5. Declined in Documenso, then accepted over the refusal, which a noted acceptance may do: the refusal is in the database,
# nothing to report
out5 = run([page('annecrm00001', 'Anne Morel — CRM', 'crm', accepted='2026-10-23', status='refuse')],
           recipient('annecrm00001', 'REJECTED', 'REJECTED', '2026-10-22T08:15:00'))
check('refusé puis accepté : le refus connu de la base, aucun écart', not out5, sorted(out5))

# 6. main alerts, then restores, the keys of KEYS only
check('clé de la veille : maroquin/apres-accord alertée puis rétablie comme les autres', 'maroquin/apres-accord' in m.KEYS
      and set().union(out, out2, witness, out3, out4, out5) <= set(m.KEYS), m.KEYS)

# 7. The run's own query, on schema.sql: the acceptance read on the signer's page; a reader's page left out
db = sqlite3.connect(':memory:')
db.row_factory = sqlite3.Row
db.executescript(SCHEMA.read_text())


def insert(table, **c):
    db.execute(f"INSERT INTO {table} ({', '.join(c)}) VALUES ({', '.join('?' for _ in c)})", list(c.values()))


CREATED = '2026-10-12T09:00:00Z'
insert('destinataire', jeton='jetonleamarge0000001', nom='Léa Martin — marge', offre='marge', cree_le=CREATED, lien=SIGN + 'leamarge0001',
       enveloppe='envelope_leamarge0001')
insert('destinataire', jeton='jetonyannmarge000001', nom='Yann Gris — marge', offre='marge', cree_le=CREATED, enveloppe='envelope_leamarge0001',
       page_signataire='jetonleamarge0000001')
insert('destinataire', jeton='jetonannecrm00000001', nom='Anne Morel — CRM', offre='crm', cree_le=CREATED, lien=SIGN + 'annecrm00001')
insert('destinataire', jeton='jetonpaulplan0000001', nom='Paul Martin — planning', offre='planning', cree_le=CREATED, lien=SIGN + 'paulplan0001')
insert('signature', jeton='jetonannecrm00000001', statut='refuse', a='2026-10-22T08:15:00.000Z', enveloppe='envelope_annecrm00001')
for jeton, a in (('jetonleamarge0000001', '2026-10-24'), ('jetonannecrm00000001', '2026-10-23')):
    insert('acceptation', jeton=jeton, a=a, moyen='note', origine='reunion', version=1, enregistre_le='2026-10-24T15:00:00Z')
rows = [dict(r) for r in db.execute(m.PAGES_SQL)]
out7 = run(rows, recipient('leamarge0001', 'SIGNED', 'COMPLETED', TWO_HOURS_AGO), recipient('annecrm00001', 'REJECTED', 'REJECTED', '2026-10-22T08:15:00'),
           recipient('paulplan0001', 'SIGNED', 'COMPLETED', TWO_HOURS_AGO))
check('requête de la veille : l’accord lu sur la page du signataire, alerte à part',
      {r['jeton']: r.get('accepte') for r in rows} == {'jetonleamarge0000001': '2026-10-24', 'jetonannecrm00000001': '2026-10-23', 'jetonpaulplan0000001': None}
      and names(out7, 'maroquin/apres-accord') == ['Léa Martin — marge'] and names(out7, 'maroquin/signature-perdue') == ['Paul Martin — planning']
      and sorted(out7) == ['maroquin/apres-accord', 'maroquin/signature-perdue'], {k: v[2] for k, v in out7.items()})

print(f'{failures} échec(s)' if failures else 'tous les cas passent')
sys.exit(1 if failures else 0)
