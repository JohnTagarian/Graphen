"""Bounded uploads and deterministic page-local preparation, without model calls."""
from bisect import bisect_right,bisect_left
import codecs
import hashlib
import json
from io import BytesIO
from pathlib import Path
import re
import unicodedata
from uuid import uuid4
from pypdf import PdfReader
from .models import Upload,PreparedChunk,PreparedManifest,OperationOutcome,ResultRef,StudioError
from .storage import canonical

MAX_UPLOAD_BYTES=20*1024*1024
MAX_PAGES=200
MAX_TEXT=5_000_000
MAX_CHUNKS=1000
CHUNKER_VERSION='page-paragraph-v1'


def normalize(text): return unicodedata.normalize('NFC',text.replace('\r\n','\n').replace('\r','\n'))


def chunk_config(chunk_size,overlap):
    if type(chunk_size) is not int or not 200<=chunk_size<=4000 or type(overlap) is not int or not 0<=overlap<=min(500,chunk_size-1):
        raise StudioError('INVALID_CHUNK_CONFIG','Chunk size must be 200..4000; overlap 0..min(500,size-1)',422)


def _chunks(text,*,chunk_size,overlap,page_number):
    chunk_config(chunk_size,overlap)
    boundaries=[match.end() for match in re.finditer(r'\n{2,}',text)]
    start=0;index=0
    while start<len(text):
        hard_end=min(start+chunk_size,len(text));end=hard_end
        if hard_end<len(text):
            floor=start+max(overlap+1,chunk_size//2)
            candidate=bisect_right(boundaries,hard_end)-1
            if candidate>=0 and boundaries[candidate]>=floor:end=boundaries[candidate]
        chunk=text[start:end]
        if chunk.strip():
            yield PreparedChunk(input_index=index,text=chunk,page_number=page_number,source_start=start,source_end=end)
            index+=1
        if end==len(text):break
        start=end-overlap


def chunk_page(text,*,chunk_size,overlap,page_number):
    return list(_chunks(text,chunk_size=chunk_size,overlap=overlap,page_number=page_number))


class DocumentService:
    def __init__(self,store):self.store=store

    def upload(self,stream,original_name):
        name=unicodedata.normalize('NFC',original_name)
        if not name or len(name)>255 or name in ('.','..') or any(c in name for c in '/\\') or any(ord(c)<32 or ord(c)==127 for c in name):
            raise StudioError('INVALID_FILENAME','Use a filename without paths or control characters',422)
        suffix=Path(name).suffix.lower()
        if suffix not in ('.txt','.md','.pdf'):raise StudioError('UNSUPPORTED_FORMAT','Use UTF-8 TXT/MD or a text PDF',415)
        decoder=codecs.getincrementaldecoder('utf-8-sig')('strict') if suffix!='.pdf' else None
        prefix=bytearray()
        def validate(block,final):
            if len(prefix)<5:prefix.extend(block[:5-len(prefix)])
            if decoder:
                try:
                    text=decoder.decode(block,final=final)
                    if '\x00' in text: raise UnicodeError('binary text')
                except UnicodeError as exc:raise StudioError('INVALID_ENCODING','Text files must contain UTF-8 text',415) from exc
            elif (len(prefix)>=5 or final) and prefix!=b'%PDF-':
                raise StudioError('INVALID_PDF','File does not have a PDF header',415)
        uid=str(uuid4());relative=f'uploads/{uid}/original'
        size,digest=self.store.files.copy_stream(relative,stream,limit=MAX_UPLOAD_BYTES,validate=validate)
        upload=Upload(id=uid,original_name=name,size=size,sha256=digest,relative_path=relative)
        self.store.insert_record('uploads',uid,upload)
        return upload

    def get_upload(self,upload_id):return self.store.record('uploads',upload_id,Upload)

    def get_manifest(self,manifest_id):return self.store.record('prepared_manifests',manifest_id,PreparedManifest)

    def public_manifest(self,manifest_id):
        manifest=self.get_manifest(manifest_id);upload=self.get_upload(manifest.upload_id)
        return {**manifest.model_dump(exclude={'normalized_pages_path','chunks_path'}),
                'name':upload.original_name,'size':upload.size}

    def list_preparations(self,*,limit=50,offset=0):
        if type(limit)is not int or not 1<=limit<=100 or type(offset)is not int or offset<0:
            raise StudioError('INVALID_PAGE','Invalid preparation pagination',422)
        with self.store.connect() as db:
            rows=db.execute('SELECT p.record_json,u.record_json FROM prepared_manifests p JOIN uploads u ON u.id=p.upload_id ORDER BY p.rowid DESC LIMIT ? OFFSET ?',(limit,offset)).fetchall()
        return [dict(manifest_id=(m:=PreparedManifest.model_validate_json(row[0])).manifest_id,
                     upload_id=m.upload_id,chunk_count=m.chunk_count,created_at=m.created_at,
                     name=(u:=Upload.model_validate_json(row[1])).original_name,size=u.size) for row in rows]

    def delete_preparation(self,manifest_id):
        """Remove an unused saved preview, and its upload when no other preview uses it."""
        with self.store.transaction() as db:
            row=db.execute('SELECT upload_id FROM prepared_manifests WHERE id=?',(manifest_id,)).fetchone()
            if row is None:raise StudioError('NOT_FOUND','Preparation not found',404)
            upload_id=row[0]
            pending=[json.loads(r[0]) for r in db.execute("SELECT payload_json FROM jobs WHERE state IN ('queued','running')")]
            if db.execute('SELECT 1 FROM imports WHERE prepared_manifest_id=?',(manifest_id,)).fetchone() or any(
                    p.get('manifest_id')==manifest_id or p.get('upload_id')==upload_id for p in pending):
                raise StudioError('PREPARATION_IN_USE','An import or a queued or running job uses this preview',409)
            db.execute('DELETE FROM prepared_manifests WHERE id=?',(manifest_id,))
            unused=not db.execute('SELECT 1 FROM prepared_manifests WHERE upload_id=?',(upload_id,)).fetchone()
            if unused:db.execute('DELETE FROM uploads WHERE id=?',(upload_id,))
        # Files are removed after commit; a failure leaves only unreferenced files.
        self.store.files.remove(f'prepared/{manifest_id}')
        if unused:self.store.files.remove(f'uploads/{upload_id}')

    def list_chunks(self,manifest_id,*,limit=50,offset=0):
        if type(limit)is not int or not 1<=limit<=1000 or type(offset)is not int or offset<0:
            raise StudioError('INVALID_PAGE','Invalid chunk pagination',422)
        manifest=self.get_manifest(manifest_id)
        values=self.store.files.read_json(manifest.chunks_path)
        return [PreparedChunk.model_validate(value) for value in values[offset:offset+limit]]

    def _pages(self,upload):
        raw=self.store.files.read(upload.relative_path)
        suffix=Path(upload.original_name).suffix.lower()
        if suffix!='.pdf':
            try:yield None,normalize(raw.decode('utf-8-sig'))
            except UnicodeError as exc:raise StudioError('INVALID_ENCODING','Text must be UTF-8',415) from exc
        else:
            try:
                reader=PdfReader(BytesIO(raw))
                if reader.is_encrypted:raise StudioError('PDF_ENCRYPTED','Encrypted PDFs are unsupported; upload an unencrypted copy',415)
                if len(reader.pages)>MAX_PAGES:raise StudioError('PDF_TOO_MANY_PAGES','PDF exceeds 200 pages',413)
                for index,page in enumerate(reader.pages):yield index+1,normalize(page.extract_text() or '')
            except StudioError:raise
            except Exception as exc:raise StudioError('INVALID_PDF','Unable to extract PDF text; use a valid text PDF',415) from exc

    def prepare(self,upload_id,*,chunk_size=1200,overlap=150):
        chunk_config(chunk_size,overlap)
        upload=self.get_upload(upload_id)
        pages=[];chunks=[];warnings=[];total=0
        for page_number,text in self._pages(upload):
            total+=len(text)
            if total>MAX_TEXT:raise StudioError('TEXT_TOO_LARGE','Normalized text exceeds 5,000,000 code points',413)
            pages.append(dict(page_number=page_number,text=text))
            if not text.strip():
                warnings.append(dict(id=f'empty-page:{page_number}',code='EMPTY_PAGE',page_number=page_number,message='No text extracted on this page; OCR is not supported'))
            for chunk in _chunks(text,chunk_size=chunk_size,overlap=overlap,page_number=page_number):
                chunks.append(chunk.model_copy(update={'input_index':len(chunks)}))
                if len(chunks)>MAX_CHUNKS:raise StudioError('TOO_MANY_CHUNKS','Preparation exceeds 1000 chunks; split the document or adjust chunking',413)
        if not chunks:raise StudioError('NO_TEXT','No usable text found; scanned PDFs require OCR outside Studio',422)
        parser='pypdf-v1' if Path(upload.original_name).suffix.lower()=='.pdf' else 'utf8-v1'
        params=dict(chunk_size=chunk_size,overlap=overlap)
        identity=dict(upload_id=upload.id,original_name=upload.original_name,upload_sha256=upload.sha256,parser_version=parser,chunker_version=CHUNKER_VERSION,chunk_params=params,pages_with_normalized_text=pages,chunks_with_offsets=[c.model_dump() for c in chunks])
        mid=hashlib.sha256(canonical(identity).encode()).hexdigest()
        # The single worker serializes preparation. A repeated upload/config reuses the saved record.
        try:return self.get_manifest(mid)
        except StudioError as exc:
            if exc.status!=404:raise
        pages_path=f'prepared/{mid}/pages.json';chunks_path=f'prepared/{mid}/chunks.json'
        for path,value in [(pages_path,pages),(chunks_path,[c.model_dump() for c in chunks])]:
            try:self.store.files.write_json(path,value)
            except StudioError as exc:
                # Crash after immutable file publication may leave an unreferenced, exact file.
                if exc.code!='IMMUTABLE_FILE' or self.store.files.read_json(path)!=value:raise
        manifest=PreparedManifest(manifest_id=mid,upload_id=upload.id,parser_version=parser,chunker_version=CHUNKER_VERSION,config=params,normalized_pages_path=pages_path,chunks_path=chunks_path,warnings=warnings,chunk_count=len(chunks))
        self.store.insert_record('prepared_manifests',mid,manifest,extra={'upload_id':upload.id})
        return manifest

    def source(self,manifest_id):
        manifest=self.get_manifest(manifest_id);upload=self.get_upload(manifest.upload_id)
        return dict(studio_upload_id=upload.id,original_name=upload.original_name,file_sha256=upload.sha256,prepared_manifest_id=manifest.manifest_id,parser_version=manifest.parser_version,chunker_version=manifest.chunker_version)

    def prepare_job(self,job,adapter):
        self.store.jobs.set_stage(job.id,'parsing and preparing')
        manifest=self.prepare(**job.payload)
        return OperationOutcome(result_ref=ResultRef(kind='preparation',id=manifest.manifest_id))

    def submit_import(self,request,idempotency_key,retry_of=None):
        from pydantic import ValidationError
        from graphen_sdk import Engine
        from .api.schemas import ImportInput
        from .configuration import ConfigurationService
        from .jobs import JobService
        from .models import ImportBinding
        try:parsed=ImportInput.model_validate(request)
        except ValidationError as exc:raise StudioError('VALIDATION_ERROR','Invalid import request',422) from exc
        manifest=self.get_manifest(parsed.manifest_id)
        required={w['id'] for w in manifest.warnings}
        if not required.issubset(set(parsed.acknowledged_warning_ids)):
            raise StudioError('WARNINGS_UNACKNOWLEDGED','Acknowledge every preparation warning before import',409,details={'warning_ids':sorted(required)})
        config=ConfigurationService(self.store).load(parsed.config_generation)
        if config.llm is None:raise StudioError('PROVIDER_NOT_CONFIGURED','Document extraction requires a configured provider',409)
        source=self.source(manifest.manifest_id)
        texts=[c.text for c in self.list_chunks(manifest.manifest_id,limit=1000)]
        # Pure public helper: no driver, model or paid call is constructed.
        with Engine(config) as engine:
            expected=engine.document_manifest_id(document_id=parsed.document_id,version=parsed.version,chunks=texts,source=source)
        binding=ImportBinding(document_id=parsed.document_id,version=parsed.version,prepared_manifest_id=manifest.manifest_id,
                              expected_sdk_manifest_id=expected,initial_generation=parsed.config_generation,source=source)
        payload=dict(document_id=parsed.document_id,version=parsed.version,manifest_id=manifest.manifest_id,expected_sdk_manifest_id=expected)
        return JobService(self.store).enqueue('ingest',payload,parsed.config_generation,idempotency_key,retry_of or parsed.retry_of,
                                              reservation=lambda db:self.store.reserve_import(binding,db))

    def ingest_job(self,job,adapter):
        self.store.jobs.set_stage(job.id,'extracting and ingesting')
        binding=self.store.import_binding(job.payload['document_id'],job.payload['version'])
        payload=dict(document_id=binding.document_id,version=binding.version,
                     chunks=[c.text for c in self.list_chunks(binding.prepared_manifest_id,limit=1000)],source=binding.source)
        report=adapter.ingest(payload)
        value=report.model_dump(mode='json')
        # Provider diagnostics are not safe persisted UI output.
        for item in value['version_record']['outcomes']:
            if item.get('error'):item['error']='Extraction or embedding failed; check provider/model and explicitly retry.'
        self.store.files.write_json(f'results/{job.id}.json',value)
        failed=report.failed_count>0 or report.version_record.status!='ready'
        error=StudioError('INGESTION_FAILED','Some chunks failed; version was not activated',409,retryable=True).public() if failed else None
        return OperationOutcome(state='failed' if failed else 'completed',result_ref=ResultRef(kind='ingestion',id=job.id),error=error)
