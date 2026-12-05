"""Immutable config generations; SQLite is the only active pointer."""
import hashlib
import hmac
import json
import os
from urllib.parse import urlsplit
from uuid import uuid4
from pydantic import ValidationError
import yaml
from graphen_sdk.config import SDKConfig
from .api.schemas import CandidateInput
from .models import ConfigGeneration,StudioError,utcnow
from .storage import canonical


class ConfigurationService:
    def __init__(self,store): self.store=store

    def load(self,generation_id):
        generation=self.store.record('config_generations',generation_id,ConfigGeneration)
        # FileStore validates every path component before SDK resolves this known path.
        self.store.files.read(generation.config_relative_path)
        return SDKConfig.from_file(self.store.root/generation.config_relative_path)

    def create_candidate(self,request):
        try: parsed=CandidateInput.model_validate(request)
        except ValidationError as exc: raise StudioError('VALIDATION_ERROR','Invalid settings fields',422) from exc
        if parsed.embedding.device!='cpu': raise StudioError('VALIDATION_ERROR','Studio supports CPU embeddings',422)
        llm=parsed.llm
        key=None;llm_config=None
        if llm:
            base=llm.base_url or ('https://openrouter.ai/api/v1' if llm.provider=='openrouter' else None)
            if llm.provider=='openai-compatible' and base is None: raise StudioError('VALIDATION_ERROR','Compatible provider requires a base URL',422)
            if base:
                url=urlsplit(base)
                if url.scheme not in ('http','https') or not url.hostname or url.username or url.password or url.fragment or url.query:
                    raise StudioError('VALIDATION_ERROR','Provider URL must be HTTP(S) without credentials, query or fragment',422)
            if llm.api_key is not None: key=llm.api_key.get_secret_value()
            else: key=self.load(llm.reuse_key_from_generation).llm_api_key()
            if not key or key!=key.strip() or any(c in key for c in '\n\r\x00\'"'):
                raise StudioError('VALIDATION_ERROR','API key must be one nonblank secret value',422)
            llm_config=dict(provider=llm.provider,model=llm.model,base_url=base,api_key_key='LLM_API_KEY')
        public=dict(name=parsed.name,embedding=parsed.embedding.model_dump(mode='json'),llm=None if not llm else dict(provider=llm_config['provider'],model=llm_config['model'],base_url=llm_config['base_url'],key_configured=True))
        digest_input={**public,'secret_hmac':hmac.new(self.store.files.read('private/session-key'),(key or '').encode(),hashlib.sha256).hexdigest()}
        digest=hashlib.sha256(canonical(digest_input).encode()).hexdigest()
        generation_id=str(uuid4());relative=f'generations/{generation_id}/graphen.yaml'
        with self.store.transaction() as db:
            if db.execute("SELECT 1 FROM jobs WHERE state IN ('queued','running')").fetchone():
                raise StudioError('WORKSPACE_BUSY','Wait for queued and running jobs before editing settings',409)
            installation=self.store.installation(db)
            pin=installation.pinned_embedding_fingerprint
            if pin and pin!=parsed.embedding.fingerprint:
                raise StudioError('EMBEDDING_PINNED','Embedding identity is pinned; create a new installation to change it',409)
            raw=dict(workspace_id=installation.workspace_id,versioning={'enabled':True},database=dict(uri=os.environ.get('GRAPHEN_STUDIO_DATABASE_URI','bolt://neo4j:7687'),user='neo4j',name='neo4j',password_key='NEO4J_PASSWORD'),embedding=parsed.embedding.model_dump(mode='json'),secrets_file='secrets.env',llm=llm_config)
            # Complete private files before exposing their immutable metadata row.
            self.store.files.write(relative,yaml.safe_dump(raw,allow_unicode=True).encode())
            password=self.store.files.read('private/database-password').decode()
            secret='NEO4J_PASSWORD='+password+'\n'+('LLM_API_KEY='+key+'\n' if key else '')
            self.store.files.write(f'generations/{generation_id}/secrets.env',secret.encode())
            generation=ConfigGeneration(id=generation_id,config_relative_path=relative,public_settings=public)
            self.store.insert_record('config_generations',generation_id,generation,db=db)
            db.execute('INSERT INTO checks(name,record_json) VALUES(?,?)',(f'candidate-digest:{generation_id}',canonical({'digest':digest})))
            if installation.active_generation is None:
                self.store.save_installation(installation.model_copy(update={'setup_state':'configured','name':parsed.name}),db)
        return generation

    def pin_embedding(self,generation_id,fingerprint):
        config=self.load(generation_id)
        if fingerprint!=config.embedding.fingerprint: raise StudioError('EMBEDDING_MISMATCH','Loaded embedding identity differs from candidate',409)
        with self.store.transaction() as db:
            installation=self.store.installation(db)
            if installation.pinned_embedding_fingerprint not in (None,fingerprint):
                raise StudioError('EMBEDDING_PINNED','Embedding identity differs from installation pin',409)
            self.store.save_installation(installation.model_copy(update={'pinned_embedding_fingerprint':fingerprint,'setup_state':'initializing'}),db)

    def promote(self,generation_id):
        with self.store.transaction() as db:
            installation=self.store.installation(db)
            generation=self.store.record('config_generations',generation_id,ConfigGeneration,db)
            if installation.active_generation and installation.active_generation!=generation_id:
                prior=self.store.record('config_generations',installation.active_generation,ConfigGeneration,db)
                db.execute('UPDATE config_generations SET record_json=? WHERE id=?',(canonical(prior.model_copy(update={'state':'retired'}).model_dump()),prior.id))
            db.execute('UPDATE config_generations SET record_json=? WHERE id=?',(canonical(generation.model_copy(update={'state':'active'}).model_dump()),generation_id))
            self.store.save_installation(installation.model_copy(update={'active_generation':generation_id,'setup_state':'ready','name':generation.public_settings['name']}),db)

    def check(self,name,state,message=None):
        value=dict(name=name,state=state,checked_at=utcnow(),message=message)
        with self.store.transaction() as db:
            db.execute('INSERT INTO checks(name,record_json) VALUES(?,?) ON CONFLICT(name) DO UPDATE SET record_json=excluded.record_json',(name,canonical(value)))

    def provider_passed(self,generation_id):
        with self.store.connect() as db:
            row=db.execute('SELECT record_json FROM checks WHERE name=?',(f'provider-test:{generation_id}',)).fetchone()
        return row is not None and json.loads(row[0])['state']=='ready'

    def degraded(self):
        with self.store.transaction() as db:
            installation=self.store.installation(db)
            self.store.save_installation(installation.model_copy(update={'setup_state':'degraded'}),db)
