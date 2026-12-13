"""Short SQLite transactions and immutable, root-bounded files."""
from contextlib import contextmanager
import json
import os
from pathlib import Path, PurePosixPath
import sqlite3
import stat
from uuid import uuid4
from .models import StudioError, Installation


def canonical(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':'), allow_nan=False)


class FileStore:
    def __init__(self, root: Path):
        self.root = root

    @contextmanager
    def parent(self, relative, *, create=False):
        path = PurePosixPath(relative)
        if path.is_absolute() or not path.parts or any(p in ('.','..') for p in path.parts):
            raise StudioError('INVALID_PATH','Invalid storage reference')
        fd = os.open(self.root, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
        try:
            for part in path.parts[:-1]:
                if create:
                    try: os.mkdir(part, 0o700, dir_fd=fd)
                    except FileExistsError: pass
                child = os.open(part, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=fd)
                os.close(fd); fd = child
            yield fd, path.name
        except OSError as exc:
            raise StudioError('FILE_UNAVAILABLE','Stored file is unavailable',404) from exc
        finally:
            os.close(fd)

    def write(self, relative: str, data: bytes, *, mode=0o600):
        with self.parent(relative, create=True) as (parent, name):
            temp = '.tmp-' + str(uuid4())
            fd = os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, mode, dir_fd=parent)
            try:
                with os.fdopen(fd,'wb') as stream:
                    stream.write(data); stream.flush(); os.fsync(stream.fileno())
                try:
                    os.link(temp,name,src_dir_fd=parent,dst_dir_fd=parent,follow_symlinks=False)
                except FileExistsError as exc:
                    raise StudioError('IMMUTABLE_FILE','Stored file already exists',409) from exc
                os.fsync(parent)
            finally:
                os.unlink(temp,dir_fd=parent)
        return relative

    def copy_stream(self, relative, stream, *, limit, validate=None):
        import hashlib
        size=0;digest=hashlib.sha256()
        with self.parent(relative,create=True) as (parent,name):
            temp='.tmp-'+str(uuid4())
            fd=os.open(temp,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600,dir_fd=parent)
            try:
                with os.fdopen(fd,'wb') as output:
                    while True:
                        block=stream.read(65536)
                        if not block: break
                        size+=len(block)
                        if size>limit: raise StudioError('UPLOAD_TOO_LARGE','File exceeds the 20 MiB limit',413)
                        if validate: validate(block,False)
                        output.write(block);digest.update(block)
                    if validate: validate(b'',True)
                    output.flush();os.fsync(output.fileno())
                try: os.link(temp,name,src_dir_fd=parent,dst_dir_fd=parent,follow_symlinks=False)
                except FileExistsError as exc: raise StudioError('IMMUTABLE_FILE','Stored file already exists',409) from exc
                os.fsync(parent)
            finally: os.unlink(temp,dir_fd=parent)
        return size,digest.hexdigest()

    def read(self, relative: str) -> bytes:
        with self.parent(relative) as (parent,name):
            fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW, dir_fd=parent)
            with os.fdopen(fd,'rb') as stream: return stream.read()

    def remove(self, relative):
        """Best effort, symlink-safe removal of a stored file or directory tree."""
        try:
            with self.parent(relative) as (parent, name): _remove_at(parent, name)
        except StudioError: pass

    def write_json(self, relative, value):
        return self.write(relative, canonical(value).encode())

    def read_json(self, relative):
        return json.loads(self.read(relative))


def _remove_at(parent, name):
    try: info = os.stat(name, dir_fd=parent, follow_symlinks=False)
    except FileNotFoundError: return
    if not stat.S_ISDIR(info.st_mode):
        os.unlink(name, dir_fd=parent); return
    fd = os.open(name, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=parent)
    try:
        for child in os.listdir(fd): _remove_at(fd, child)
    finally: os.close(fd)
    os.rmdir(name, dir_fd=parent)


SCHEMA = '''
CREATE TABLE installation(singleton INTEGER PRIMARY KEY CHECK(singleton=1), workspace_id TEXT UNIQUE NOT NULL,
 name TEXT NOT NULL, active_generation TEXT REFERENCES config_generations(id),
 pinned_embedding_fingerprint TEXT, setup_state TEXT NOT NULL, bootstrap_version INTEGER NOT NULL);
CREATE TABLE config_generations(id TEXT PRIMARY KEY, record_json TEXT NOT NULL);
CREATE TABLE uploads(id TEXT PRIMARY KEY, record_json TEXT NOT NULL);
CREATE TABLE prepared_manifests(id TEXT PRIMARY KEY, upload_id TEXT NOT NULL REFERENCES uploads(id), record_json TEXT NOT NULL);
CREATE TABLE imports(document_id TEXT NOT NULL, version TEXT NOT NULL, prepared_manifest_id TEXT NOT NULL REFERENCES prepared_manifests(id),
 initial_generation TEXT NOT NULL REFERENCES config_generations(id), record_json TEXT NOT NULL, PRIMARY KEY(document_id,version));
CREATE TABLE jobs(enqueue_seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL,
 kind TEXT NOT NULL, state TEXT NOT NULL, stage TEXT NOT NULL, config_generation TEXT REFERENCES config_generations(id),
 idempotency_key TEXT UNIQUE NOT NULL, canonical_request_hash TEXT NOT NULL, payload_json TEXT NOT NULL,
 result_ref_json TEXT, report_id TEXT, error_json TEXT, retry_of TEXT REFERENCES jobs(id),
 created_at TEXT NOT NULL, started_at TEXT, finished_at TEXT);
CREATE TABLE query_runs(id TEXT PRIMARY KEY, job_id TEXT UNIQUE NOT NULL REFERENCES jobs(id), config_generation TEXT NOT NULL REFERENCES config_generations(id),
 snapshot_id TEXT NOT NULL, elapsed_ms INTEGER NOT NULL, result_relative_path TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE snapshot_labels(snapshot_id TEXT PRIMARY KEY,label TEXT NOT NULL,observed_at TEXT NOT NULL);
CREATE TABLE checks(name TEXT PRIMARY KEY,record_json TEXT NOT NULL);
PRAGMA user_version=1;
'''


class StudioStore:
    def __init__(self, root: Path):
        self.root = Path(root).absolute()
        self.root.mkdir(parents=True,exist_ok=True,mode=0o700)
        if self.root.is_symlink(): raise StudioError('INVALID_ROOT','Installation root cannot be a symlink')
        self.path = self.root / 'studio.sqlite3'
        if self.path.is_symlink(): raise StudioError('INVALID_ROOT','Database cannot be a symlink')
        self.files = FileStore(self.root)
        with self.connect() as db:
            version = db.execute('PRAGMA user_version').fetchone()[0]
            if version not in (0,1):
                raise StudioError('SCHEMA_UNSUPPORTED','Unsupported Studio schema; preserve data and use a compatible release',503)
            if version == 0:
                if db.execute("SELECT count(*) FROM sqlite_master WHERE type='table'").fetchone()[0]:
                    raise StudioError('SCHEMA_UNSUPPORTED','Unknown existing Studio schema',503)
                db.executescript(SCHEMA)
        from .jobs import JobRepository
        self.jobs = JobRepository(self)

    @contextmanager
    def connect(self):
        db = sqlite3.connect(self.path,timeout=5,isolation_level=None)
        db.row_factory = sqlite3.Row
        try:
            db.execute('PRAGMA journal_mode=WAL'); db.execute('PRAGMA foreign_keys=ON')
            db.execute('PRAGMA synchronous=FULL'); db.execute('PRAGMA busy_timeout=5000')
            yield db
        finally: db.close()

    @contextmanager
    def transaction(self):
        with self.connect() as db:
            db.execute('BEGIN IMMEDIATE')
            try:
                yield db
                db.commit()
            except BaseException:
                db.rollback(); raise

    def installation(self, db=None):
        if db is None:
            with self.connect() as connection: return self.installation(connection)
        row = db.execute('SELECT * FROM installation WHERE singleton=1').fetchone()
        return Installation.model_validate({k:row[k] for k in row.keys() if k!='singleton'}) if row else None

    def save_installation(self, value: Installation, db):
        data = value.model_dump()
        columns = ','.join(data)
        db.execute(f"INSERT INTO installation(singleton,{columns}) VALUES(1,{','.join('?' for _ in data)}) ON CONFLICT(singleton) DO UPDATE SET " + ','.join(f'{k}=excluded.{k}' for k in data),tuple(data.values()))

    def record(self, table, record_id, model=None, db=None):
        self._table(table)
        if db is None:
            with self.connect() as connection: return self.record(table,record_id,model,connection)
        row = db.execute(f'SELECT record_json FROM {table} WHERE id=?',(record_id,)).fetchone()
        if row is None: raise StudioError('NOT_FOUND','Resource not found',404)
        data = json.loads(row[0])
        return model.model_validate(data) if model else data

    @staticmethod
    def _table(table):
        if table not in {'uploads','config_generations','prepared_manifests'}: raise ValueError('unsupported repository')

    def insert_record(self,table,record_id,record,*,extra=None,db=None):
        self._table(table)
        if db is None:
            with self.transaction() as connection: return self.insert_record(table,record_id,record,extra=extra,db=connection)
        fields={'id':record_id,'record_json':canonical(record.model_dump(mode='json')) ,**(extra or {})}
        db.execute(f"INSERT INTO {table}({','.join(fields)}) VALUES({','.join('?' for _ in fields)})",tuple(fields.values()))

    def reserve_import(self, binding, db=None):
        from .models import ImportBinding
        if db is None:
            with self.transaction() as connection: return self.reserve_import(binding,connection)
        row=db.execute('SELECT record_json FROM imports WHERE document_id=? AND version=?',(binding.document_id,binding.version)).fetchone()
        if row:
            existing=ImportBinding.model_validate_json(row[0])
            if existing.model_dump(exclude={'initial_generation'})!=binding.model_dump(exclude={'initial_generation'}):
                raise StudioError('IMPORT_CONFLICT','This version is bound to different input or pipeline; choose a new version',409)
            return existing
        db.execute('INSERT INTO imports(document_id,version,prepared_manifest_id,initial_generation,record_json) VALUES(?,?,?,?,?)',
                   (binding.document_id,binding.version,binding.prepared_manifest_id,binding.initial_generation,canonical(binding.model_dump())))
        return binding

    def import_binding(self,document_id,version):
        from .models import ImportBinding
        with self.connect() as db:
            row=db.execute('SELECT record_json FROM imports WHERE document_id=? AND version=?',(document_id,version)).fetchone()
        if row is None: raise StudioError('NOT_FOUND','Import binding not found',404)
        return ImportBinding.model_validate_json(row[0])
