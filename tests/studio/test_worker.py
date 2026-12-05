from pathlib import Path
import time
from uuid import uuid4
import pytest
from graphen_studio.bootstrap import bootstrap
from graphen_studio.storage import StudioStore
from graphen_studio.configuration import ConfigurationService
from graphen_studio.worker import Worker,Supervisor
from graphen_studio.jobs import JobService
from graphen_studio.models import StudioError
from test_configuration import settings


class FakeAdapter:
    def __init__(self,config): self.config=config
    def validate_embedding(self): pass
    def setup(self):
        if 'fail-setup' in self.config.llm.model: raise RuntimeError('private provider detail')
        return {'database':'ready','plugins':'ready','indexes':'ready'}
    def provider_test(self):
        if 'fail-provider' in self.config.llm.model: raise RuntimeError('private key detail')
    def close(self): pass


def fake_adapter(config): return FakeAdapter(config)


def wait_for(condition):
    end=time.monotonic()+10
    while time.monotonic()<end:
        if condition():return
        time.sleep(.05)
    raise AssertionError('Timed out waiting for process state')


def create(tmp_path,model='test/model'):
    bootstrap(tmp_path);store=StudioStore(tmp_path);service=ConfigurationService(store)
    request=settings();request['llm']['model']=model
    generation=service.create_candidate(request)
    return store,service,generation


def test_failed_provider_test_does_not_pin_schema(tmp_path):
    store,service,generation=create(tmp_path,'fail-provider')
    ref=JobService(store).enqueue('provider_test',{'candidate_id':generation.id},generation.id,str(uuid4()))
    job=store.jobs.claim_next();Worker(store,fake_adapter).execute(job)
    assert store.jobs.get(ref.job_id).state=='failed'
    assert store.installation().pinned_embedding_fingerprint is None
    assert store.installation().active_generation is None
    assert 'private key' not in store.jobs.get(ref.job_id).model_dump_json()


def test_embedding_pinned_before_setup_failure(tmp_path):
    store,service,generation=create(tmp_path,'fail-setup')
    # explicit provider test succeeds before setup
    ref=JobService(store).enqueue('provider_test',{'candidate_id':generation.id},generation.id,str(uuid4()))
    Worker(store,fake_adapter).execute(store.jobs.claim_next())
    ref=JobService(store).enqueue('setup',{'candidate_id':generation.id},generation.id,str(uuid4()))
    Worker(store,fake_adapter).execute(store.jobs.claim_next())
    assert store.jobs.get(ref.job_id).state=='failed'
    installation=store.installation()
    assert installation.pinned_embedding_fingerprint==service.load(generation.id).embedding.fingerprint
    assert installation.active_generation is None and installation.setup_state=='degraded'


def test_worker_death_interrupts_without_replay(tmp_path):
    store,service,generation=create(tmp_path)
    supervisor=Supervisor(store,fake_adapter);supervisor.start()
    try:
        wait_for(lambda:supervisor.alive)
        # SIGSTOP proves an unresponsive live worker is not replaced.
        import os,signal
        old=supervisor.process.pid;os.kill(old,signal.SIGSTOP)
        ref=JobService(store).enqueue('provider_test',{'candidate_id':generation.id},generation.id,str(uuid4()))
        time.sleep(.3);assert supervisor.process.pid==old and supervisor.process.is_alive()
        supervisor.process.kill();supervisor.process.join(5)
        wait_for(lambda:store.jobs.get(ref.job_id).state=='interrupted')
        wait_for(lambda:supervisor.process.pid!=old and supervisor.alive)
        assert store.jobs.get(ref.job_id).state=='interrupted'
    finally:supervisor.stop(grace_seconds=1)


def test_supervisor_never_overlaps_live_worker(tmp_path):
    store,_,_=create(tmp_path)
    first=Supervisor(store,fake_adapter);second=Supervisor(StudioStore(tmp_path),fake_adapter)
    first.start()
    try:
        with pytest.raises(StudioError):second.start()
        assert first.alive
    finally:first.stop(grace_seconds=1)


class SlowAdapter(FakeAdapter):
    def provider_test(self):time.sleep(2)


def slow_adapter(config):return SlowAdapter(config)


def test_failure_before_pin_preserves_previous_active_state(tmp_path):
    store,service,first=create(tmp_path)
    service.pin_embedding(first.id,service.load(first.id).embedding.fingerprint);service.promote(first.id)
    candidate=service.create_candidate(settings('new-key'))
    ref=JobService(store).enqueue('setup',{'candidate_id':candidate.id},candidate.id,str(uuid4()))
    Worker(store,fake_adapter).execute(store.jobs.claim_next())  # no provider test for this candidate
    assert store.jobs.get(ref.job_id).state=='failed'
    assert store.installation().setup_state=='ready'
    assert store.installation().active_generation==first.id
