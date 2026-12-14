"""Lock shared by Maroquin's deployments and R2 writes, for all sessions on the operations machine.

Several simultaneous deployments could overwrite one another: a flock, in its holder's name, 10 minutes
of waiting at most. Since December 2026, publishing a document takes it too, to write the R2 catalog.
"""
import datetime as dt
import fcntl
import json
import os
import time
from pathlib import Path
from zoneinfo import ZoneInfo

STATE = Path(os.environ.get('DEPLOYER_ETAT', Path.home() / '.local/state/offre-ecrin'))
LOCK = STATE / 'deploiement.lock'
HOLDER = STATE / 'deploiement.detenteur'
WAIT = int(os.environ.get('DEPLOYER_ATTENTE', '600'))  # seconds; the tests shorten it
PARIS = ZoneInfo('Europe/Paris')


def say(text):
    print(f"[{dt.datetime.now(PARIS):%H:%M:%S}] {text}", flush=True)


class Refusal(Exception):
    def __init__(self, text, code=1):
        super().__init__(text)
        self.code = code


def session():
    return {
        'session': os.environ.get('DEPLOYER_SESSION') or os.environ.get('CLAUDE_CODE_SESSION_ID') or '',
        'messagerie': os.environ.get('CLAUDE_CODE_MESSAGING_SOCKET') or '',
        'pid': os.getpid(),
        'utilisateur': os.environ.get('USER', ''),
    }


def short(sid):
    return sid[:8] if sid else 'hors session Claude'


# ─── Lock ────────────────────────────────────────────────────────────────────
def read_holder():
    try:
        d = json.loads(HOLDER.read_text())
    except (OSError, ValueError):
        return 'un détenteur inconnu (fichier du détenteur illisible)'
    text = f"la session {short(d.get('session'))}, pid {d.get('pid')}, depuis {d.get('heure')}, commit {d.get('commit') or '?'}"
    if d.get('messagerie'):
        text += f" (message : uds:{d['messagerie']})"
    return text


def acquire(commit, reason):
    STATE.mkdir(parents=True, exist_ok=True)
    fd = os.open(LOCK, os.O_RDWR | os.O_CREAT, 0o600)
    start, reported = time.monotonic(), None
    while True:
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
            break
        except BlockingIOError:
            elapsed = time.monotonic() - start
            if elapsed >= WAIT:
                os.close(fd)
                raise Refusal(f'verrou tenu depuis plus de {WAIT // 60 or 1} min par {read_holder()}. '
                            'Lui écrire, ou attendre la fin de sa mise en ligne.', code=2)
            if reported is None or elapsed - reported >= 60:
                remaining = max(1, round((WAIT - elapsed) / 60))
                say(f'verrou tenu par {read_holder()} : attente, {remaining} min au plus')
                reported = elapsed
            time.sleep(min(5, max(0.2, WAIT / 20)))
    d = {**session(), 'heure': dt.datetime.now(PARIS).strftime('%d/%m %H:%M:%S'), 'commit': commit, 'motif': reason}
    HOLDER.write_text(json.dumps(d, ensure_ascii=False) + '\n')
    os.chmod(HOLDER, 0o600)
    return fd


def release(fd):
    if fd is None:
        return
    try:
        HOLDER.write_text('')
    except OSError:
        pass
    fcntl.flock(fd, fcntl.LOCK_UN)
    os.close(fd)


def state():
    """For --check: free, or the holder. A --check run never takes the lock."""
    STATE.mkdir(parents=True, exist_ok=True)
    fd = os.open(LOCK, os.O_RDWR | os.O_CREAT, 0o600)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        fcntl.flock(fd, fcntl.LOCK_UN)
        return 'libre'
    except BlockingIOError:
        return f'tenu par {read_holder()}'
    finally:
        os.close(fd)
