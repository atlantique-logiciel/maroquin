#!/usr/bin/env python3
"""The deployment's own settings, which the scripts never write in their code.

- wrangler.toml, out of git (see wrangler.example.toml): the Worker's address, its database, its bucket.
- ~/.config/offre-ecrin/exploitation.toml, the operator's tools, read only by the commands that use them:
      [signing_server]  ssh = "<ssh host>"     db_container = "<Documenso's database container>"
      [documenso]       quote_tool = "<script that creates a quote's envelope>"
                        expiry_tool = "<script that sets an envelope's expiry>"
  The tools' paths are relative to ~/.config/offre-ecrin/documenso-outils.

    MAROQUIN_CONFIG=<file>   another wrangler.toml; the test bench gives wrangler.example.toml
    MAROQUIN_OUTILS=<file>   another exploitation.toml

    scripts/settings.py db     the D1 database's name, for the shell scripts
    scripts/settings.py site   the Worker's address
"""
import os
import sys
import tomllib
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent.parent
CONFIG_FILE = Path(os.environ.get('MAROQUIN_CONFIG') or ROOT / 'wrangler.toml')
OPS_FILE = Path(os.environ.get('MAROQUIN_OUTILS') or Path.home() / '.config/offre-ecrin/exploitation.toml')

CONFIG = tomllib.loads(CONFIG_FILE.read_text())
VARS = CONFIG.get('vars', {})
_sign_in = urlsplit(VARS.get('URL_CONNEXION', ''))
SITE = f'{_sign_in.scheme}://{_sign_in.netloc}' if _sign_in.netloc else ''
DB = CONFIG['d1_databases'][0]['database_name']
ACCOUNT = CONFIG['account_id']
BUCKET = CONFIG['r2_buckets'][0]['bucket_name']
JURISDICTION = CONFIG['r2_buckets'][0].get('jurisdiction')


def ops(*path):
    """A value of exploitation.toml. Missing: the command stops and says which one."""
    try:
        value = tomllib.loads(OPS_FILE.read_text())
        for key in path:
            value = value[key]
        return value
    except (OSError, KeyError, tomllib.TOMLDecodeError) as e:
        sys.exit(f'{OPS_FILE} : {".".join(path)} manquant ({e})')


if __name__ == '__main__':
    print({'db': DB, 'site': SITE}[sys.argv[1]])
