from concurrent.futures import ThreadPoolExecutor
import json
from uuid import uuid4
import pytest
from graphen_studio.bootstrap import bootstrap
from graphen_studio.storage import StudioStore
from graphen_studio.configuration import ConfigurationService
from graphen_studio.jobs import JobService
from graphen_studio.models import StudioError


def settings(key='secret-test-value'):
    return dict(name='HR workspace',embedding=dict(model='test/model',revision='fixed',dimension=2,normalize=True,device='cpu'),llm=dict(provider='openrouter',model='test/model',api_key=key))


@pytest.fixture
def service(tmp_path):
    bootstrap(tmp_path)
    return ConfigurationService(StudioStore(tmp_path))


def test_key_never_in_db_response_and_rotation_preserves_identity(service):
    first=service.create_candidate(settings())
    assert 'secret-test-value' not in first.model_dump_json()
    assert b'secret-test-value' not in service.store.path.read_bytes()
    config=service.load(first.id)
    assert config.llm_api_key()=='secret-test-value'
    assert config.llm.api_key_key=='LLM_API_KEY'
    assert (service.store.root/first.config_relative_path).stat().st_mode&0o777==0o600
    service.pin_embedding(first.id,config.embedding.fingerprint)
    service.promote(first.id)
    rotated=service.create_candidate(settings('rotated'))
    assert service.load(rotated.id).llm==config.llm
    changed=settings();changed['embedding']['dimension']=3
    with pytest.raises(StudioError) as error: service.create_candidate(changed)
    assert error.value.code=='EMBEDDING_PINNED'


def test_candidate_and_enqueue_race_freezes_one_generation(service):
    generation=service.create_candidate(settings());service.pin_embedding(generation.id,service.load(generation.id).embedding.fingerprint);service.promote(generation.id)
    def candidate():
        try:return service.create_candidate(settings('new'))
        except StudioError as e:return e
    def enqueue():return JobService(service.store).enqueue('query',{'question':'hi'},generation.id,str(uuid4()))
    with ThreadPoolExecutor(2) as pool:
        a=pool.submit(candidate);b=pool.submit(enqueue);result=a.result();job=b.result()
    assert service.store.jobs.get(job.job_id).config_generation==generation.id
    with pytest.raises(StudioError) as error: service.create_candidate(settings())
    assert error.value.code=='WORKSPACE_BUSY'


def test_reuse_requires_explicit_generation_and_safe_key_url(service):
    first=service.create_candidate(settings())
    request=settings();request['llm'].pop('api_key');request['llm']['reuse_key_from_generation']=first.id
    second=service.create_candidate(request)
    assert service.load(second.id).llm_api_key()=='secret-test-value'
    for llm in [dict(provider='openrouter',model='m',api_key='x\nNEO4J_PASSWORD=bad'),dict(provider='openrouter',model='m',api_key='x',base_url='https://user:password@example.com/api')]:
        with pytest.raises(StudioError): service.create_candidate({**settings(),'llm':llm})
