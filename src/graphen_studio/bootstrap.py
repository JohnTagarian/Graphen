"""Once-only bootstrap; interrupted starts preserve already generated credentials."""
import fcntl
import json
import os
from pathlib import Path
import secrets
from uuid import uuid4
from .storage import StudioStore
from .models import Installation, StudioError


def guard_existing_database(root: Path, data: Path) -> None:
    """Do not create a new identity over a retained Neo4j database."""
    populated = (Path(data) / 'databases').exists() and any((Path(data) / 'databases').iterdir())
    if populated and any(not (Path(root) / 'private' / name).is_file()
                         for name in ('identity.json', 'database-password', 'session-key')):
        raise StudioError('BOOTSTRAP_INCOMPLETE',
                          'Retained database has missing Studio identity or credentials; restore the matching Studio volume', 503)


def bootstrap(root: Path) -> Installation:
    root=Path(root)
    root.mkdir(parents=True,exist_ok=True,mode=0o700)
    with (root/'.bootstrap.lock').open('a+b') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX)
        store=StudioStore(root)
        existing=store.installation()
        if existing is None and (root/'private/bootstrap-complete').exists():
            raise StudioError('BOOTSTRAP_INCOMPLETE','Completed installation metadata is missing; restore the matching Studio volume',503)
        def ensure(path,create):
            try: return store.files.read(path)
            except StudioError as exc:
                if exc.status!=404: raise
                if existing: raise StudioError('BOOTSTRAP_INCOMPLETE','Installation identity or credentials missing; preserve data for manual repair',503)
                data=create(); store.files.write(path,data); return data
        identity=json.loads(ensure('private/identity.json',lambda:json.dumps({'workspace_id':'graphensdk-'+uuid4().hex[:12]}).encode()))
        ensure('private/database-password',lambda:('g_'+secrets.token_urlsafe(32)).encode())
        ensure('private/session-key',lambda:secrets.token_bytes(32))
        if existing and existing.workspace_id!=identity['workspace_id']:
            raise StudioError('BOOTSTRAP_CONFLICT','Installation identity disagrees with metadata',503)
        if existing is None:
            existing=Installation(workspace_id=identity['workspace_id'])
            with store.transaction() as db: store.save_installation(existing,db)
        try: store.files.read('private/bootstrap-complete')
        except StudioError as exc:
            if exc.status!=404: raise
            store.files.write('private/bootstrap-complete',b'1\n')
        return existing


def main():
    root=Path(os.environ.get('GRAPHEN_STUDIO_ROOT','/data'))
    data=os.environ.get('GRAPHEN_STUDIO_NEO4J_DATA')
    if data:guard_existing_database(root,Path(data))
    bootstrap(root)
    if os.geteuid()==0:
        for parent,dirs,files in os.walk(root):
            os.chown(parent,10001,10001)
            for name in files: os.chown(Path(parent)/name,10001,10001,follow_symlinks=False)


if __name__=='__main__': main()
