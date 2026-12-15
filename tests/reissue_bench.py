"""Test bench for scripts/maroquin reissue, outside production (2026-12-04): in-memory SQLite database on schema.sql,
simulated Documenso, Indy, R2 upload and PDF tools, fictitious names. Failures injected at each step, then resumed by the
same command. Since 2026-12-15, reissue and cosign on an accepted quote too. No network call: d1, read_quote, pdf_of_quote,
documenso, put_online, live_offer and subprocess are replaced.
Usage: python3 -I tests/reissue_bench.py [scripts/maroquin]. Not part of npm test, which only reads tests/*.test.mjs."""
import argparse, atexit, copy, hashlib, importlib.machinery, importlib.util, itertools, json, os, pathlib, shutil, sqlite3, sys, tempfile, types

SCRIPT = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else pathlib.Path(__file__).resolve().parent.parent / 'scripts/maroquin').resolve()
SCHEMA = SCRIPT.parent.parent / 'schema.sql'
# The fictitious deployment and the fictitious operator's tools, given explicitly: the bench never reads the real ones.
QUOTE_TOOL, EXPIRY_TOOL = 'outil-devis-essai.py', 'outil-echeance-essai.py'
os.environ['MAROQUIN_CONFIG'] = str(SCRIPT.parent.parent / 'wrangler.example.toml')
_tools = tempfile.NamedTemporaryFile('w', suffix='.toml', delete=False)
_tools.write(f'[signing_server]\nssh = "serveur-essai"\ndb_container = "base-essai"\n[documenso]\nentity = "essai"\n'
             f'quote_tool = "{QUOTE_TOOL}"\nexpiry_tool = "{EXPIRY_TOOL}"\n')
_tools.close()
os.environ['MAROQUIN_OUTILS'] = _tools.name
atexit.register(os.unlink, _tools.name)
EXEC = []


def load(home):
    loader = importlib.machinery.SourceFileLoader('maroquin_banc', str(SCRIPT))
    spec = importlib.util.spec_from_loader('maroquin_banc', loader)
    m = importlib.util.module_from_spec(spec)
    loader.exec_module(m)

    class P(type(pathlib.Path())):
        @classmethod
        def home(cls):
            return P(home)
    m.Path = P
    return m


class Fault(Exception):
    pass


class World:
    """Everything reissue and cosign touch outside their folder: database, envelopes, Indy, R2."""
    def __init__(self, root, number, cosigners, readers, refusal=None):
        self.root, self.number = root, number
        self.db = sqlite3.connect(':memory:')
        self.db.row_factory = sqlite3.Row
        self.db.executescript(SCHEMA.read_text())
        self.envs = {}           # id -> {'pdf': hash, 'annexe': hash, 'nom', 'email', 'echeance', 'supprimee'}
        self.counter = itertools.count(1)
        self.failures = {}         # step name -> number of failures left
        self.publications = []  # documents sent to the R2 catalog
        self.d1_requetes = []
        key = 'essai'
        # Live files, version 2 of the quote
        f = root / 'documents/f/DOSSIERESSAI00001'
        f.mkdir(parents=True)
        (f / f'Devis-{number}.pdf').write_bytes(b'%PDF ancien {{s1|signature}}')
        (f / f'Annexe-{number}.pdf').write_bytes(b'%PDF annexe ancienne')
        d = root / 'devis' / number
        d.mkdir(parents=True)
        (d / 'annexe.pdf').write_bytes(b'%PDF annexe ancienne')
        (d / 'resume.html').write_text('<p>Résumé.</p>')
        (d / 'conditions.html').write_text('<ul><li>Conditions.</li></ul>')
        p = {'key': key, 'prefix': 'es', 'label': 'tableaux d’essai', 'title': 'Essai', 'kicker': 'Groupe', 'annex_title': 'annexe',
             'signer': 'Alice Signataire', 'email': 'alice@example.com', 'role': 'Directrice', 'service': 'Direction', 'folder': 'DOSSIERESSAI00001',
             'readers': [[n, e] for n, e in readers], 'test': False, 'client_name': 'Société Exemple', 'versions': [{'version': 1, 'emis': '05/10/2026'}], 'version': 2,
             'emis': '05/10/2026', 'version_du': '20/11/2026', 'cosigners': [[n, e, 'Fonction', 'Service'] for n, e in cosigners]}
        (d / 'publication.json').write_text(json.dumps(p, ensure_ascii=False, indent=1))
        (d / 'etat.json').write_text(json.dumps({'enveloppe': {'id': 'envelope_publicationinit', 'lien': 'x'}, 'echeance': '04/11/2026',
                                                 'cosign': {e: {'enveloppe': {'id': f'envelope_ancien{i}', 'lien': 'x'}, 'echeance': '04/12/2026', 'page': True}
                                                            for i, (_, e) in enumerate(cosigners)}}))
        # Database: signer, co-signers, readers, a page of another document
        def page(**c):
            k = list(c)
            self.db.execute(f"INSERT INTO destinataire ({', '.join(k)}) VALUES ({', '.join('?' for _ in k)})", list(c.values()))
        self.sig = 'jetonsignataire00001'
        self.envs['envelope_anciensig'] = {'nom': 'Alice', 'supprimee': False}
        page(jeton=self.sig, nom='Alice Signataire — tableaux d’essai', offre=key, cree_le='2026-11-02T10:00:00Z', email='alice@example.com',
             enveloppe='envelope_anciensig', lien='https://parapheur.example/sign/anciensig0001', pdf=f'/f/DOSSIERESSAI00001/Devis-{number}.pdf', acces_verifie=1)
        self.seconds = {}
        for i, (n, e) in enumerate(cosigners):
            j = f'jetonsecond{i:09d}'
            self.seconds[e] = j
            self.envs[f'envelope_ancien{i}'] = {'nom': n, 'supprimee': False}
            page(jeton=j, nom=f'{n} — tableaux d’essai', offre=key, cree_le='2026-10-05T10:00:00Z', email=e, page_signataire=self.sig, cosigne=1,
                 enveloppe=f'envelope_ancien{i}', lien=f'https://parapheur.example/sign/ancien{i:07d}', acces_verifie=1,
                 refuse_le=(refusal if refusal and refusal[0] == e else None) and refusal[1])
        self.readers = []
        for i, (n, e) in enumerate(readers):
            j = f'jetonlecteur{i:08d}'
            self.readers.append(j)
            page(jeton=j, nom=f'{n} — tableaux d’essai', offre=key, cree_le='2026-11-02T10:00:00Z', email=e, page_signataire=self.sig,
                 enveloppe='envelope_anciensig', acces_verifie=1)
        page(jeton='jetonautredocument01', nom='Autre — x', offre='autre', cree_le='2026-11-02T10:00:00Z', email='zed@example.com',
             enveloppe='envelope_autre', lien='https://parapheur.example/sign/autre0000001')
        self.db.commit()
        self.q = {'id': 'indy-q', 'fullNumber': number, 'status': 'PENDING', 'issuanceDate': '2026-10-05', 'expirationDate': '2027-01-15',
                  'totalHT': 150000, 'totalTTC': 180000, 'title': 'Groupe – Essai', 'introductionText': '<p>Intro</p>', 'autresConditionsDePaiement': 'C',
                  'client': {'siret': '00000000000000', 'companyName': 'SOCIETE EXEMPLE', 'billingAddress': {}},
                  'lines': [{'name': 'Ligne', 'description': '<p>D</p>', 'quantity': 1, 'unitPriceHTInCents': 150000, 'vatRate': 20, 'optionalStatus': None,
                             'totals': {'totalHTWithAllDiscounts': 150000}}]}
        self.new_pdf = b'%PDF neuf {{s1|signature}} 15/01/2027'

    def fault(self, step):
        if self.failures.get(step, 0) > 0:
            self.failures[step] -= 1
            return True
        return False

    # ── simulations plugged into the module ──
    def d1(self, sql, args=()):
        self.d1_requetes.append(sql)
        if sql.lstrip().upper().startswith('UPDATE') and self.fault('d1-update') and 'cosigne = 1' in sql:
            raise Fault('D1 injoignable pendant la bascule')
        cur = self.db.execute(sql)
        lines = [dict(r) for r in cur.fetchall()]
        self.db.commit()
        return lines

    def run(self, argv, **kw):
        a = [str(x) for x in argv]
        R = types.SimpleNamespace(returncode=0, stdout='', stderr='')
        if a[0] == 'pdftotext':
            R.stdout = pathlib.Path(a[1]).read_bytes().decode('latin-1')
        elif a[0] == 'pdfinfo':
            R.stdout = 'Pages:          1\n'
        elif a[0] == 'pdftoppm':
            pathlib.Path(a[-1] + '.png').write_bytes(b'png')
        elif a[0] == 'node':
            R.returncode = 0
        elif a[0] == 'git':
            self.git.append(a[3:])
            if a[3] == 'add':
                self.index = hashlib.sha256(b''.join(pathlib.Path(x).read_bytes() for x in a[5:] if pathlib.Path(x).exists())).hexdigest()
            elif a[3:5] == ['diff', '--cached']:
                R.returncode = 1 if getattr(self, 'index', None) != getattr(self, 'head', None) else 0
            elif a[3] == 'commit':
                self.head = self.index
        elif a[0].endswith('scripts/deploy'):
            R.returncode = 3 if self.fault('deployer') else 0
        elif a[0] == 'python3' and a[1].endswith(QUOTE_TOOL):
            if self.fault('enveloppe:' + a[6]):
                R.returncode, R.stderr = 1, 'Documenso : 503'
                return R
            n = next(self.counter)
            env = f'envelope_neuve{n:04d}'
            self.envs[env] = {'pdf': hashlib.sha256(pathlib.Path(a[3]).read_bytes()).hexdigest(),
                              'annexe': hashlib.sha256(pathlib.Path(a[4]).read_bytes()).hexdigest(), 'nom': a[5], 'email': a[6],
                              'echeance': None, 'supprimee': False, 'titre': a[2]}
            R.stdout = f'enveloppe {env}\nstatut PENDING | envoi SENT | lien https://parapheur.example/sign/neuve{n:08d}\n{{"fields": []}}\n'
        elif a[0] == 'python3' and a[1].endswith(EXPIRY_TOOL):
            if self.fault('echeance:' + a[2]) or self.fault('echeance'):
                R.returncode, R.stdout = 1, 'psql : connexion refusée'
                return R
            self.envs[a[2]]['echeance'] = a[3]
            R.stdout = 'signataires mis à jour : 1\n'
        else:
            raise AssertionError(f'commande inattendue : {a}')
        return R

    def documenso(self):
        world = self
        class D:
            @staticmethod
            def get(i):
                e = world.envs.get(i)
                if not e or e['supprimee']:
                    raise Exception('404')
                return {'documentMeta': {'emailSettings': {'documentDeleted': False}}, 'recipients': [{'readStatus': 'NOT_OPENED'}]}
            @staticmethod
            def _api(meth, path, json=None):
                assert (meth, path) == ('POST', '/envelope/delete')
                if world.fault('suppression:' + json['envelopeId']):
                    raise Fault('Documenso 503 à la suppression')
                world.envs[json['envelopeId']]['supprimee'] = True
        return D

    def put_online(self, m, doc, keys):
        if self.fault('r2'):
            m.stop('R2 : 503. La même commande reprend.')
        missing = [c for c in keys if not (self.root / 'documents' / c).exists()]
        assert not missing, f'pièces absentes de la copie de travail : {missing}'
        self.publications.append(doc)

    def plug(self, m):
        m.QUOTES, m.DOCS = self.root / 'devis', self.root / 'documents'
        m.put_online = lambda doc, keys: self.put_online(m, doc, keys)
        m.live_offer = lambda p: {'emis': '05/10/2026', 'valide': '15/01/2027'}
        m.d1 = self.d1
        m.read_quote = lambda number: copy.deepcopy(self.q)
        m.pdf_of_quote = lambda q: self.new_pdf
        m.documenso = self.documenso
        m.subprocess = types.SimpleNamespace(run=self.run)


def args(number, annex=None):
    return argparse.Namespace(number=number, annex=annex, same_version=False, version_date='04/12/2026')


def launch(m, world, number, annex):
    try:
        m.reissue(args(number, annex))
        return 'fini'
    except SystemExit as e:
        return f'arrêt : {e.code}'
    except Fault as e:
        return f'panne : {e}'


def verify(world, m, cosigners, readers, title):
    ok = True
    def expect(cond, text):
        nonlocal ok
        if not cond:
            ok = False
            print(f'   ✗ {text}')
    rows = {r['jeton']: dict(r) for r in world.db.execute('SELECT * FROM destinataire')}
    new_envelopes = {k: v for k, v in world.envs.items() if k.startswith('envelope_neuve')}
    expect(len(new_envelopes) == 1 + len(cosigners), f'{len(new_envelopes)} enveloppes neuves, {1 + len(cosigners)} attendues')
    new_pdf = hashlib.sha256(world.new_pdf).hexdigest()
    annex_file = hashlib.sha256((world.root / 'devis' / world.number / 'annexe.pdf').read_bytes()).hexdigest()
    for k, v in new_envelopes.items():
        expect(v['pdf'] == new_pdf and v['annexe'] == annex_file, f'{k} : pièces différentes')
        expect(v['echeance'] == '15/01/2027', f'{k} : échéance {v["echeance"]}')
        expect(not v['supprimee'], f'{k} supprimée')
    s = rows[world.sig]
    env_sig = [k for k, v in new_envelopes.items() if v['email'] == 'alice@example.com']
    expect(len(env_sig) == 1 and s['enveloppe'] == env_sig[0], f'signataire : enveloppe {s["enveloppe"]}')
    expect(s['lien'] and 'neuve' in s['lien'], f'signataire : lien {s["lien"]}')
    for n, e in cosigners:
        r = rows[world.seconds[e]]
        env = [k for k, v in new_envelopes.items() if v['email'] == e]
        expect(len(env) == 1 and r['enveloppe'] == env[0], f'{e} : enveloppe {r["enveloppe"]}, attendue {env}')
        expect(new_envelopes[env[0]]['nom'] == n if env else False, f'{e} : nom sur l’enveloppe')
        expect(r['lien'] and r['lien'].endswith(r['lien'][-12:]) and 'neuve' in r['lien'] and r['lien'] != s['lien'], f'{e} : lien {r["lien"]}')
        expect(r['cosigne'] == 1, f'{e} : cosigne')
    for j in world.readers:
        expect(rows[j]['enveloppe'] == s['enveloppe'] and rows[j]['lien'] is None, f'lecteur {j} : {rows[j]["enveloppe"]}')
    expect(rows['jetonautredocument01']['enveloppe'] == 'envelope_autre', 'autre document touché')
    old_envelopes = ['envelope_anciensig'] + [f'envelope_ancien{i}' for i in range(len(cosigners))]
    for a in old_envelopes:
        expect(world.envs[a]['supprimee'], f'{a} pas supprimée')
    state = json.loads((world.root / 'devis' / world.number / 'etat.json').read_text())
    expect('reemission' not in state, 'reemission restée dans etat.json')
    expect(state['enveloppe']['id'] == s['enveloppe'] and state['echeance'] == '15/01/2027', f'etat.json, enveloppe : {state["enveloppe"]}')
    for n, e in cosigners:
        expect(state['cosign'][e]['enveloppe']['id'] == rows[world.seconds[e]]['enveloppe'] and state['cosign'][e]['echeance'] == '15/01/2027',
                 f'etat.json, cosign {e}')
    p = json.loads((world.root / 'devis' / world.number / 'publication.json').read_text())
    expect(p['version'] == 3 and p['version_du'] == '04/12/2026' and p['versions'][-1] == {'version': 2, 'emis': '20/11/2026'}, f'publication.json : {p["version"]}')
    expect(len(world.publications) == 1 and world.publications[0]['offre']['version'] == 3, f'mises en ligne : {len(world.publications)}')
    print(f"{'✓' if ok else '✗'} {title}")
    return ok


def scenario(title, cosigners, readers, faults=(), refusal=None, publication_cos=None, expected_stop=None, signature=False):
    with tempfile.TemporaryDirectory() as t:
        t = pathlib.Path(t)
        root, home = t / 'repo', t / 'home'
        root.mkdir(); home.mkdir()
        number = '209912-99'
        world = World(root, number, cosigners, readers, refusal=refusal)
        if publication_cos is not None:
            pf = root / 'devis' / number / 'publication.json'
            p = json.loads(pf.read_text()); p['cosigners'] = [[n, e, 'F', 'S'] for n, e in publication_cos]; pf.write_text(json.dumps(p))
        if signature:
            world.db.execute("INSERT INTO signature (jeton, statut, a) VALUES (?, 'signe', '2026-12-01T10:00:00Z')", (world.sig,)); world.db.commit()
        annex = t / 'annexe-neuve.pdf'
        annex.write_bytes(b'%PDF annexe neuve')
        for p_, n in faults:
            world.failures[p_] = n
        m = load(home)
        world.plug(m)
        outcomes = []
        for _ in range(8):
            r = launch(m, world, number, str(annex))
            outcomes.append(r)
            if r == 'fini' or (expected_stop and expected_stop in r):
                break
        if expected_stop:
            new_envelopes = [k for k in world.envs if k.startswith('envelope_neuve')]
            ok = expected_stop in outcomes[-1] and not new_envelopes and not any(u.lstrip().upper().startswith('UPDATE') for u in world.d1_requetes)
            print(f"{'✓' if ok else '✗'} {title} : {outcomes[-1][:150]} ; enveloppes créées : {len(new_envelopes)}")
            return ok
        print(f'   passages : {" → ".join(x[:90] for x in outcomes)}')
        return verify(world, m, cosigners, readers, title) and outcomes[-1] == 'fini'


def check(name, ok, detail=''):
    """One check of a scenario, printed like the scenarios: ✓ or ✗, its name, then what happened. Returns ok."""
    print(f"{'✓' if ok else '✗'} {name}{' : ' + detail if detail else ''}")
    return ok


def attempt(world, command, a):
    """One command on the bench's quote: how it ended, the envelopes it created, and whether it left everything as it was,
    nothing written to the database and nothing recorded in etat.json: the same command then checks everything again."""
    state_file = world.root / 'devis' / world.number / 'etat.json'
    state, queries, known = state_file.read_bytes(), len(world.d1_requetes), set(world.envs)
    try:
        command(a)
        message = 'fini'
    except SystemExit as e:
        message = f'arrêt : {e.code}'
    writes = [u for u in world.d1_requetes[queries:] if not u.lstrip().upper().startswith('SELECT')]
    return message, [k for k in world.envs if k not in known], not writes and state_file.read_bytes() == state


def accepted_quote(cosigners, readers):
    """Scenario `accepte` (2026-12-15): an acceptance noted on the signer's page freezes the quote. reissue, then cosign
    with a new address: each one stops on the acceptance before any envelope."""
    with tempfile.TemporaryDirectory() as t:
        t = pathlib.Path(t)
        root, home = t / 'repo', t / 'home'
        root.mkdir(); home.mkdir()
        number = '209912-99'
        world = World(root, number, cosigners, readers)
        world.db.execute("INSERT INTO acceptation (jeton, a, moyen, origine, version, enregistre_le) VALUES (?, '2026-10-20', 'note', 'reunion', 2, "
                         "'2026-10-21T08:30:00Z')", (world.sig,))
        world.db.commit()
        annex = t / 'annexe-neuve.pdf'
        annex.write_bytes(b'%PDF annexe neuve')
        m = load(home)
        world.plug(m)
        message, envelopes, untouched = attempt(world, m.reissue, args(number, str(annex)))
        stopped = message.startswith('arrêt') and untouched
        first = check('réémission : refusée sur un devis accepté, aucune enveloppe', stopped and 'accepté le 20/10/2026' in message and not envelopes,
                      f'{message} ; enveloppes créées : {len(envelopes)}')
        message, envelopes, untouched = attempt(world, m.cosign, argparse.Namespace(number=number, signer='Fanny Tierce', email='fanny@example.com',
                                                                                     role='Directrice financière', service='Finances'))
        # On the acceptance itself: from 16/01/2027, the bench's validity date would stop cosign too, without an envelope.
        stopped_cosign = message.startswith('arrêt') and untouched and 'accepté le 20/10/2026, aucun second signataire' in message
        second = check('second signataire : refusé sur un devis accepté', stopped_cosign and not envelopes, f'{message} ; enveloppes créées : {len(envelopes)}')
        return first and second


def after_ordinary_stop(title, cosigners, readers, table, row, expected):
    """A first run stops on "rien à réémettre" (nothing to reissue), after the guards: etat.json keeps them as passed
    (2026-12-15). Then a row lands on the signer's page, an acceptance or a signature, and the quote is edited in Indy:
    the next run checks the guards again and stops on that row, before any envelope."""
    with tempfile.TemporaryDirectory() as t:
        t = pathlib.Path(t)
        root, home = t / 'repo', t / 'home'
        root.mkdir(); home.mkdir()
        number = '209912-99'
        world = World(root, number, cosigners, readers)
        m = load(home)
        world.plug(m)
        edited, world.new_pdf = world.new_pdf, (root / 'documents/f/DOSSIERESSAI00001' / f'Devis-{number}.pdf').read_bytes()
        first, _, _ = attempt(world, m.reissue, args(number))
        row = {'jeton': world.sig, **row}
        world.db.execute(f"INSERT INTO {table} ({', '.join(row)}) VALUES ({', '.join('?' for _ in row)})", list(row.values()))
        world.db.commit()
        world.new_pdf = edited
        message, envelopes, untouched = attempt(world, m.reissue, args(number))
        ok = 'rien à réémettre' in first and message.startswith('arrêt') and untouched and expected in message and not envelopes
        return check(title, ok, f'{first[:90]} → {message} ; enveloppes créées : {len(envelopes)}')


COS2 = [('Bob Second', 'bob@example.com'), ('Carole Seconde', 'carole@example.com')]
READERS = [('Dan Lecteur', 'dan@example.com'), ('Eve Lectrice', 'eve@example.com')]
results = [
    scenario('deux seconds signataires, deux lecteurs, sans panne', COS2, READERS),
    scenario('un signataire seul, comme avant', [], READERS),
    scenario('un seul second signataire', COS2[:1], READERS),
    scenario('échéance du signataire en panne une fois', COS2, READERS, faults=[('echeance', 1)]),
    scenario('enveloppe du second signataire en panne une fois', COS2, READERS, faults=[('enveloppe:carole@example.com', 1)]),
    scenario('échéance d’un second signataire en panne deux fois', COS2, READERS, faults=[('echeance:envelope_neuve0003', 2)]),
    scenario('mise en ligne dans R2 en échec une fois, après le déplacement du PDF neuf', COS2, READERS, faults=[('r2', 1)]),
    scenario('base en panne pendant la bascule des seconds signataires', COS2, READERS, faults=[('d1-update', 1)]),
    scenario('suppression d’une ancienne enveloppe de second signataire en panne', COS2, READERS, faults=[('suppression:envelope_ancien1', 1)]),
    scenario('publication.json et base en écart', COS2, READERS, publication_cos=COS2[:1], expected_stop='différents'),
    scenario('refus d’un second signataire en base', COS2, READERS, refusal=('bob@example.com', '2026-12-01T10:00:00Z'), expected_stop='refus de bob@example.com'),
    scenario('devis déjà signé', COS2, READERS, signature=True, expected_stop='signature ou refus en base'),
    accepted_quote(COS2, READERS),
    after_ordinary_stop('devis inchangé, puis accord noté : réémission refusée, aucune enveloppe', COS2, READERS, 'acceptation',
                        {'a': '2026-12-02', 'moyen': 'note', 'origine': 'email', 'version': 2, 'enregistre_le': '2026-12-02T16:00:00Z'},
                        'devis accepté le 02/12/2026'),
    after_ordinary_stop('devis inchangé, puis signé : réémission refusée, aucune enveloppe', COS2, READERS, 'signature',
                        {'statut': 'signe', 'a': '2026-12-02T10:00:00Z'}, 'signature ou refus en base'),
]
print(f'{sum(results)} sur {len(results)} scénarios bons')
sys.exit(0 if all(results) else 1)
