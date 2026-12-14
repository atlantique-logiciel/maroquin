"""Client documents in R2, since December 2026: access, working copy, lock, checks.

The bucket of wrangler.toml, EU jurisdiction, read by the Worker (src/documents.js):
    catalogue.json            entries and sections of all documents, in publication order
    f/<dossier>/<fichier>     files of the pages: PDFs, thumbnails, the issuer's signature
    logos/<clé>.png           client logos

Working copy: ~/.local/state/offre-ecrin/documents/, same keys. scripts/maroquin writes there, then uploads to R2.
At night, scripts/documents pull downloads the missing R2 objects, then checks: the nightly backup includes the copy.
Quote sources, outside R2: ~/.local/state/offre-ecrin/devis/<numéro>/ (publication.json, summary, conditions,
annex, publication state).

The catalog is written under the scripts/deploy lock: two sessions publishing at the same time do not overwrite each other.
Local mode, for wrangler dev: MAROQUIN_R2_LOCAL=<--persist-to folder>.
"""
import hashlib
import json
import os
import re
import sqlite3
import subprocess
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
STATE = Path(os.environ.get('DEPLOYER_ETAT', Path.home() / '.local/state/offre-ecrin'))
DOCUMENTS = Path(os.environ.get('MAROQUIN_DOCUMENTS', STATE / 'documents'))
SOURCES = Path(os.environ.get('MAROQUIN_SOURCES', STATE / 'devis'))
TOKEN = Path.home() / '.config/offre-ecrin/cloudflare-token'
WRANGLER = ROOT / 'node_modules/.bin/wrangler'
CATALOG = 'catalogue.json'
KEY = re.compile(r'^(catalogue\.json|f/[A-Za-z0-9_-]+/[A-Za-z0-9_.-]+|logos/[a-z0-9-]+\.png)$')
TYPES = {'.pdf': 'application/pdf', '.png': 'image/png', '.json': 'application/json'}


from settings import ACCOUNT, BUCKET, JURISDICTION, DB  # noqa: E402  wrangler.toml, out of git


class R2Error(Exception):
    pass


def md5(data):
    return hashlib.md5(data).hexdigest()


def type_of(key):
    return TYPES.get(Path(key).suffix, 'application/octet-stream')


class R2:
    """The bucket, through the Cloudflare API (the deployment's token), or the wrangler dev one (MAROQUIN_R2_LOCAL)."""

    def __init__(self, local=None):
        self.local = local if local is not None else os.environ.get('MAROQUIN_R2_LOCAL')

    # ─── Cloudflare API ───
    def _api(self, method, path, body=None, headers=None, raw=False):
        try:
            token = TOKEN.read_text().strip()
        except OSError:
            raise R2Error(f'jeton Cloudflare illisible : {TOKEN}')
        h = {'Authorization': f'Bearer {token}', **(headers or {})}
        if JURISDICTION:
            h['cf-r2-jurisdiction'] = JURISDICTION
        url = f'https://api.cloudflare.com/client/v4/accounts/{ACCOUNT}/r2/buckets/{BUCKET}{path}'
        req = urllib.request.Request(url, data=body, headers=h, method=method)
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                data = r.read()
        except urllib.error.HTTPError as e:
            if e.code == 404 and method in ('GET', 'HEAD'):
                return None
            raise R2Error(f'R2, {method} {path} : {e.code} {e.read()[:300].decode(errors="replace")}')
        except urllib.error.URLError as e:
            raise R2Error(f'R2, {method} {path} : {e.reason}')
        return data if raw else json.loads(data or b'{}')

    # ─── wrangler dev ───
    def _wrangler(self, *args):
        r = subprocess.run([str(WRANGLER), 'r2', 'object', *args, '--local', '--persist-to', self.local],
                           cwd=ROOT, capture_output=True, text=True, timeout=120,
                           env={**os.environ, 'WRANGLER_SEND_METRICS': 'false'})
        if r.returncode:
            raise R2Error(f'wrangler r2 object {args[0]} : {(r.stderr or r.stdout).strip()[-300:]}')
        return r

    def list_keys(self, prefix=''):
        """{key: {'taille', 'md5'}} of all objects in the bucket."""
        if self.local:
            objects = {}
            for base in Path(self.local).glob('v3/r2/miniflare-R2BucketObject/*.sqlite'):
                with sqlite3.connect(f'file:{base}?mode=ro', uri=True) as db:
                    if not db.execute("SELECT 1 FROM sqlite_master WHERE name = '_mf_objects'").fetchone():
                        continue
                    for key, size, etag in db.execute('SELECT key, size, etag FROM _mf_objects'):
                        if key.startswith(prefix):
                            objects[key] = {'taille': size, 'md5': etag}
            return objects
        objects, cursor = {}, None
        while True:
            q = {'per_page': 1000, **({'prefix': prefix} if prefix else {}), **({'cursor': cursor} if cursor else {})}
            r = self._api('GET', f'/objects?{urllib.parse.urlencode(q)}')
            for o in r.get('result') or []:
                objects[o['key']] = {'taille': o.get('size'), 'md5': (o.get('etag') or '').strip('"')}
            info = r.get('result_info') or {}
            cursor = info.get('cursor')
            if not info.get('is_truncated') or not cursor:
                return objects

    def read(self, key):
        if self.local:
            import tempfile
            with tempfile.TemporaryDirectory() as d:
                f = Path(d) / 'objet'
                try:
                    self._wrangler('get', f'{BUCKET}/{key}', '--file', str(f))
                except R2Error:
                    return None
                return f.read_bytes() if f.exists() else None
        return self._api('GET', f'/objects/{urllib.parse.quote(key)}', raw=True)

    def write(self, key, data):
        if not KEY.match(key):
            raise R2Error(f'clé refusée : {key}')
        if self.local:
            import tempfile
            with tempfile.NamedTemporaryFile() as f:
                f.write(data)
                f.flush()
                self._wrangler('put', f'{BUCKET}/{key}', '--file', f.name, '--content-type', type_of(key))
            return
        self._api('PUT', f'/objects/{urllib.parse.quote(key)}', body=data, headers={'Content-Type': type_of(key)})

    def delete(self, key):
        if self.local:
            self._wrangler('delete', f'{BUCKET}/{key}')
            return
        self._api('DELETE', f'/objects/{urllib.parse.quote(key)}')


# ─── Working copy ────────────────────────────────────────────────────────────
def local_files():
    """{key: path} of the working copy."""
    if not DOCUMENTS.exists():
        return {}
    return {str(f.relative_to(DOCUMENTS)): f for f in sorted(DOCUMENTS.rglob('*')) if f.is_file() and KEY.match(str(f.relative_to(DOCUMENTS)))}


def send(r2, keys, remote=None):
    """Uploads to R2 the working copy objects that are missing or differ there. The catalog always last:
    never a live document with a missing file. Returns the uploaded keys."""
    remote = r2.list_keys() if remote is None else remote
    on_disk = local_files()
    sent = []
    for key in sorted(set(keys), key=lambda k: k == CATALOG):
        f = on_disk.get(key)
        if not f:
            raise R2Error(f'{key} absent de la copie de travail {DOCUMENTS}')
        data = f.read_bytes()
        if remote.get(key, {}).get('md5') == md5(data):
            continue
        r2.write(key, data)
        sent.append(key)
    return sent


def read_catalog(r2):
    """The live catalog, which is authoritative; the working copy is aligned with it."""
    data = r2.read(CATALOG)
    if data is None:
        raise R2Error(f'{CATALOG} absent de R2')
    DOCUMENTS.mkdir(parents=True, exist_ok=True)
    (DOCUMENTS / CATALOG).write_bytes(data)
    return json.loads(data)


def write_catalog(catalog):
    """Writes the catalog to the working copy, in the format src/documents.js reads."""
    text = json.dumps(catalog, ensure_ascii=False, indent=1) + '\n'
    (DOCUMENTS / CATALOG).write_text(text)


def put_document(catalog, document):
    """Replaces the document with the same key, in its place, or appends it to the catalog. Prefix or number already taken
    by another document: refused, like the Worker's installerCatalogue."""
    others = [d for d in catalog['documents'] if d['cle'] != document['cle']]
    n = document['offre'].get('numero')
    if any(d.get('prefixe') and d.get('prefixe') == document.get('prefixe') for d in others) or (n and any(d['offre'].get('numero') == n for d in others)):
        raise R2Error(f"document {n or document['cle']} : préfixe {document.get('prefixe')} ou numéro déjà pris par un autre document")
    docs = catalog['documents']
    i = next((k for k, d in enumerate(docs) if d['cle'] == document['cle']), None)
    if i is None:
        docs.append(document)
    else:
        docs[i] = document
    return catalog


# ─── Checks ──────────────────────────────────────────────────────────────────
AGREEMENT_PATTERN = re.compile(r'^/f/[A-Za-z0-9_-]+/Accord-[A-Za-z0-9-]+\.pdf$')
QUOTE_PATTERN = re.compile(r'^/f/[A-Za-z0-9_-]+/Devis-[\d-]+\.pdf$')


def thumbnail(f):
    return re.sub(r'\.pdf$', '-p1.png', f)


def files_of(source, agreement, versions=()):
    """The files a page serves, mirroring PIECES_PAGE and servirPiece (src/worker.js)."""
    if agreement:
        return {'accord': source, 'vignette de l’accord': thumbnail(source)}
    annex_file = source.replace('Devis-', 'Annexe-', 1)
    return {'devis': source, 'vignette du devis': thumbnail(source), 'annexe': annex_file,
            'vignette de l’annexe': thumbnail(annex_file), 'signature': re.sub(r'[^/]+$', 'signature-bp.png', source),
            **{f'version {n}': re.sub(r'\.pdf$', f'-v{n}.pdf', source) for n in versions}}


def client_key(name):
    """A client's key, the same as cleClient in src/clients.js: "Société Exemple" → "societe-exemple"."""
    import unicodedata
    unaccented = ''.join(c for c in unicodedata.normalize('NFD', name or '') if not unicodedata.combining(c))
    return re.sub(r'[^a-z0-9]+', '-', unaccented.lower()).strip('-')


def logo_of(client):
    if not client:
        return None
    return client.get('logo') or (f"/logos/{client_key(client['nom'])}.png" if client.get('nom') else None)


def pdf_pages(path):
    r = subprocess.run(['pdfinfo', str(path)], capture_output=True, text=True)
    m = re.search(r'^Pages:\s+(\d+)', r.stdout, re.M)
    return int(m.group(1)) if m else None


def check(r2, pages_in_db):
    """Discrepancies between the database, the live catalog, R2 and the working copy. Empty list: everything matches.
    pages_en_base: rows of destinataire (jeton, nom, offre, pdf, pdf_securite, pdf_bi), pages not withdrawn."""
    discrepancies = []
    remote = r2.list_keys()
    on_disk = local_files()
    if CATALOG not in remote:
        return [f'{CATALOG} absent de R2']
    catalog = json.loads(r2.read(CATALOG))
    docs = {d['cle']: d['offre'] for d in catalog['documents']}
    # Working copy and R2: same objects, same bytes
    for key, f in on_disk.items():
        if key not in remote:
            discrepancies.append(f'{key} : dans la copie de travail, absent de R2')
        elif remote[key]['md5'] != md5(f.read_bytes()):
            discrepancies.append(f'{key} : diffère entre la copie de travail et R2')
    for key in remote:
        if key not in on_disk:
            discrepancies.append(f'{key} : dans R2, absent de la copie de travail')
    # Client logos
    for k, o in docs.items():
        logo = logo_of(o.get('client') or catalog.get('client_defaut'))
        if k != 'tout' and (not logo or logo.lstrip('/') not in remote):
            discrepancies.append(f'{k} : logo du client absent de R2 ({logo})')
    # Pages in the database: their document in the catalog, their files in R2, the PDF page counts as announced
    seen = set()
    for p in pages_in_db:
        offer = p.get('offre')
        source = p.get('pdf') or (p.get('pdf_securite') if offer == 'securite' else p.get('pdf_bi') if offer == 'bi' else None)
        who = f"{p.get('nom')} ({(p.get('jeton') or '')[:4]}…)"
        doc = docs.get(offer)
        if not doc:
            discrepancies.append(f'{who} : document {offer} absent du catalogue, la page répondrait 404')
            continue
        if not source:
            continue
        agreement = doc.get('type') == 'accord'
        if not (AGREEMENT_PATTERN if agreement else QUOTE_PATTERN).match(source):
            discrepancies.append(f'{who} : source « {source} » hors du motif que la garde sert, ses pièces répondraient 404')
            continue
        if not agreement and doc.get('numero') and not source.endswith(f"/Devis-{doc['numero']}.pdf"):
            discrepancies.append(f"{who} : pièce {source.rsplit('/', 1)[-1]} pour le devis {doc['numero']}")
        for role, path in files_of(source, agreement, [v['version'] for v in doc.get('versions') or []]).items():
            key = path.lstrip('/')
            if key in seen:
                continue
            seen.add(key)
            if key not in remote:
                discrepancies.append(f'{who}, {role} : {key} absent de R2')
                continue
            expected = (doc.get('pages') or {}).get({'accord': 'accord', 'devis': 'devis', 'annexe': 'annexe'}.get(role, ''))
            if expected and key in on_disk:
                n = pdf_pages(on_disk[key])
                if n is not None and n != expected:
                    discrepancies.append(f'{key} : {n} page(s), le catalogue en annonce {expected}')
    return discrepancies


def read_db(sql):
    """Rows of the D1 database, the live one or the wrangler dev one (MAROQUIN_R2_LOCAL, same --persist-to folder)."""
    local = os.environ.get('MAROQUIN_R2_LOCAL')
    args = [str(WRANGLER), 'd1', 'execute', DB, '--json', '--command', sql]
    args += ['--local', '--persist-to', local] if local else ['--remote']
    env = {**os.environ, 'WRANGLER_SEND_METRICS': 'false'}
    if not local:
        try:
            env['CLOUDFLARE_API_TOKEN'] = TOKEN.read_text().strip()
        except OSError:
            raise R2Error(f'jeton Cloudflare illisible : {TOKEN}')
    r = subprocess.run(args, cwd=ROOT, capture_output=True, text=True, timeout=120, env=env)
    if r.returncode:
        raise R2Error(f'lecture de la base : {(r.stderr or r.stdout).strip()[-300:]}')
    return json.loads(r.stdout)[0]['results']


PAGES_SQL = 'SELECT jeton, nom, offre, pdf, pdf_securite, pdf_bi FROM destinataire WHERE retire_le IS NULL'
