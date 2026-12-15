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


def page(token, name, offer, accepted=None, status=None, refused=None):
    """A signer's or co-signer's page as the run's query returns it: statut, the document's signature or refusal in the
    database; refuse_le, the page's own refusal while another signer can still sign; accepte, the date of the document's
    acceptance."""
    return {'jeton': f'jeton{token}', 'nom': name, 'offre': offer, 'lien': SIGN + token, 'lien_securite': None, 'lien_bi': None,
            'refuse_le': refused, 'statut': status, 'accepte': accepted}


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
check('alerte après l’accord : sujet et constat du design, action avec ses deux sorties, une ligne datée par page',
      subject == 'Maroquin\u202f: signature après l’accord'
      and finding == 'Documenso a recueilli une signature ou un refus après l’accord noté\u202f: le maroquin l’ignore, la page reste acceptée.'
      and action == '→ signature à garder\u202f: retirer l’accord noté, le maroquin range la signature et ses avis sous 15 minutes. '
                    'Refus avec un accord maintenu\u202f: retirer l’accord, puis, l’avis du refus reçu, le noter de nouveau.'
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

# 6. One of several signers declines while another can still sign: the Worker writes the refusal on their page (refuse_le)
# and no row for the document. Neither a lost signature nor a dead link (A1); nor, once an acceptance is noted afterwards,
# a signature after the acceptance (A2). The same pages without their refusal: the two alerts, as a witness.
HUGO = page('hugoclot0001', 'Hugo Bernard — clôture', 'cloture', refused='2026-10-25T07:00:00.000Z')
CLAIRE = page('clairebi0001', 'Claire Durand — BI', 'bi', refused='2026-10-24T16:00:00.000Z')
declined = (recipient('hugoclot0001', 'REJECTED', 'REJECTED', TWO_HOURS_AGO), recipient('clairebi0001', 'REJECTED', 'REJECTED', deleted='2026-10-25T10:00:00'))
out6 = run([HUGO, CLAIRE], *declined)
check('refus d’un signataire, un autre peut encore signer : ni signature perdue ni lien mort', not out6, sorted(out6))
out6b = run([{**HUGO, 'accepte': '2026-10-26'}, {**CLAIRE, 'accepte': '2026-10-26'}], *declined)
check('refus d’un signataire, puis accord noté : aucune alerte après l’accord', not out6b, sorted(out6b))
witness6 = run([{**HUGO, 'refuse_le': None}, {**CLAIRE, 'refuse_le': None}], *declined)
check('les mêmes pages sans leur refus : signature perdue et lien mort, témoin', sorted(witness6) == ['maroquin/lien-mort', 'maroquin/signature-perdue'],
      sorted(witness6))

# 7. The run's own query, on schema.sql: the signers' and the co-signers' pages, never a reader's; the document's signature
# and acceptance read on the signer's page, as in the Worker; the page's own refusal on itself
db = sqlite3.connect(':memory:')
db.row_factory = sqlite3.Row
db.executescript(SCHEMA.read_text())


def insert(table, **c):
    db.execute(f"INSERT INTO {table} ({', '.join(c)}) VALUES ({', '.join('?' for _ in c)})", list(c.values()))


def add(jeton, name, offer, token=None, **c):
    insert('destinataire', jeton=jeton, nom=name, offre=offer, cree_le='2026-10-12T09:00:00Z', lien=SIGN + token if token else None, **c)


# 209902-23, accepted on 24/10: Léa signs, then Olivier, the co-signer, declines, both in Documenso; Yann reads
add('jetonleamarge0000001', 'Léa Martin — marge', 'marge', 'leamarge0001')
add('jetonyannmarge000001', 'Yann Gris — marge', 'marge', page_signataire='jetonleamarge0000001')
add('jetonolivmarge000001', 'Olivier Petit — marge', 'marge', 'olivmarge001', page_signataire='jetonleamarge0000001', cosigne=1)
# 209902-22, declined in Documenso, then accepted over the refusal
add('jetonannecrm00000001', 'Anne Morel — CRM', 'crm', 'annecrm00001')
insert('signature', jeton='jetonannecrm00000001', statut='refuse', a='2026-10-22T08:15:00.000Z', enveloppe='envelope_annecrm00001')
# 209902-21, pending: Rémi, the co-signer, signed in Documenso, the webhook and the catch-up lost
add('jetonpaulplan0000001', 'Paul Martin — planning', 'planning', 'paulplan0001')
add('jetonremiplan0000001', 'Rémi Blanc — planning', 'planning', 'remiplan0001', page_signataire='jetonpaulplan0000001', cosigne=1)
# 209903-32, signed by Marc, the co-signer: the signature stored on the document, the signer's page
add('jetonsararegi0000001', 'Sara Lefèvre — registre', 'registre', 'sararegi0001')
add('jetonmarcregi0000001', 'Marc Dupont — registre', 'registre', 'marcregi0001', page_signataire='jetonsararegi0000001', cosigne=1)
insert('signature', jeton='jetonsararegi0000001', statut='signe', a='2026-10-26T07:00:00.000Z', enveloppe='envelope_marcregi0001',
       par='jetonmarcregi0000001')
# 209901-12, A1: Lou declines, Nina, the co-signer, can still sign
add('jetonloufabrebi00001', 'Lou Fabre — BI', 'bi', 'loufabre0001', refuse_le='2026-10-26T07:00:00.000Z')
add('jetonninarouxbi00001', 'Nina Roux — BI', 'bi', 'ninaroux0001', page_signataire='jetonloufabrebi00001', cosigne=1)
# 209902-24, A2: Hugo declines, Claire, the co-signer, can still sign; then the acceptance noted
add('jetonhugoclot0000001', 'Hugo Bernard — clôture', 'cloture', 'hugoclot0001', refuse_le='2026-10-25T07:00:00.000Z')
add('jetonclaireclot00001', 'Claire Durand — clôture', 'cloture', 'claireclo001', page_signataire='jetonhugoclot0000001', cosigne=1)
for jeton, a in (('jetonleamarge0000001', '2026-10-24'), ('jetonannecrm00000001', '2026-10-23'), ('jetonhugoclot0000001', '2026-10-26')):
    insert('acceptation', jeton=jeton, a=a, moyen='note', origine='reunion', version=1, enregistre_le=f'{a}T15:00:00Z')
rows = [dict(r) for r in db.execute(m.PAGES_SQL)]
out7 = run(rows, recipient('leamarge0001', 'SIGNED', 'COMPLETED', TWO_HOURS_AGO), recipient('olivmarge001', 'REJECTED', 'REJECTED', TEN_MINUTES_AGO),
           recipient('annecrm00001', 'REJECTED', 'REJECTED', '2026-10-22T08:15:00'), recipient('paulplan0001'),
           recipient('remiplan0001', 'SIGNED', 'COMPLETED', TWO_HOURS_AGO), recipient('sararegi0001'),
           recipient('marcregi0001', 'SIGNED', 'COMPLETED', TWO_HOURS_AGO), recipient('loufabre0001', 'REJECTED', 'REJECTED', TWO_HOURS_AGO),
           recipient('ninaroux0001'), recipient('hugoclot0001', 'REJECTED', 'REJECTED', TWO_HOURS_AGO), recipient('claireclo001'))
seen = {r['jeton']: (r.get('accepte'), r.get('statut'), r.get('refuse_le')) for r in rows}
check('requête de la veille : signataires et seconds signataires, jamais un lecteur ; accord et signature du document, refus de la page', seen == {
      'jetonleamarge0000001': ('2026-10-24', None, None), 'jetonolivmarge000001': ('2026-10-24', None, None),
      'jetonannecrm00000001': ('2026-10-23', 'refuse', None),
      'jetonpaulplan0000001': (None, None, None), 'jetonremiplan0000001': (None, None, None),
      'jetonsararegi0000001': (None, 'signe', None), 'jetonmarcregi0000001': (None, 'signe', None),
      'jetonloufabrebi00001': (None, None, '2026-10-26T07:00:00.000Z'), 'jetonninarouxbi00001': (None, None, None),
      'jetonhugoclot0000001': ('2026-10-26', None, '2026-10-25T07:00:00.000Z'), 'jetonclaireclot00001': ('2026-10-26', None, None)}, seen)
check('second signataire après l’accord : alerte à part, comme le signataire',
      sorted(names(out7, 'maroquin/apres-accord')) == ['Léa Martin — marge', 'Olivier Petit — marge'], {k: v[2] for k, v in out7.items()})
check('requête de la veille : signature perdue d’un second signataire ; document signé par lui, refus d’un signataire, accord sur un refus, rien',
      names(out7, 'maroquin/signature-perdue') == ['Rémi Blanc — planning'] and sorted(out7) == ['maroquin/apres-accord', 'maroquin/signature-perdue'],
      {k: v[2] for k, v in out7.items()})

# 8. main alerts, then restores, the keys of KEYS only
check('clé de la veille : maroquin/apres-accord alertée puis rétablie comme les autres', 'maroquin/apres-accord' in m.KEYS
      and set().union(out, out2, witness, out3, out4, out5, out6, out6b, witness6, out7) <= set(m.KEYS), m.KEYS)

print(f'{failures} échec(s)' if failures else 'tous les cas passent')
sys.exit(1 if failures else 0)
