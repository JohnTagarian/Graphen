from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4
import pytest
from graphen_studio.storage import StudioStore
from graphen_studio.jobs import JobService
from graphen_studio.models import StudioError, ResultRef


def enqueue(store, key=None, request=None):
    return JobService(store).enqueue('prepare', request or {'upload_id':'one'}, None, key or str(uuid4()))


def test_two_connections_same_key_enqueue_one_job(tmp_path):
    stores = [StudioStore(tmp_path), StudioStore(tmp_path)]
    key = str(uuid4())
    with ThreadPoolExecutor(2) as pool:
        results = list(pool.map(lambda s: enqueue(s, key), stores))
    assert results[0].job_id == results[1].job_id
    assert stores[0].jobs.count_pending() == 1


def test_same_key_changed_payload_conflicts(tmp_path):
    store = StudioStore(tmp_path); key = str(uuid4())
    enqueue(store, key)
    with pytest.raises(StudioError) as error: enqueue(store, key, {'upload_id':'different'})
    assert error.value.status == 409


def test_queue_rejects_21st_pending(tmp_path):
    store = StudioStore(tmp_path)
    for _ in range(20): enqueue(store)
    with pytest.raises(StudioError) as error: enqueue(store)
    assert error.value.status == 429
    store.jobs.claim_next()
    enqueue(store)  # running excluded from queued capacity
    assert store.jobs.count_pending() == 21


def test_claim_is_fifo_and_exclusive(tmp_path):
    a,b = StudioStore(tmp_path),StudioStore(tmp_path)
    first,second = enqueue(a),enqueue(a)
    with ThreadPoolExecutor(2) as pool:
        claimed = list(pool.map(lambda s:s.jobs.claim_next(), [a,b]))
    assert sum(j is not None for j in claimed) == 1
    job = next(j for j in claimed if j is not None)
    assert job.id == first.job_id
    a.jobs.finish(job.id, ResultRef(kind='prepared',id='manifest'), 'completed')
    assert b.jobs.claim_next().id == second.job_id


def test_restart_preserves_terminal_and_interrupts_pending(tmp_path):
    store=StudioStore(tmp_path)
    done=enqueue(store); store.jobs.claim_next(); store.jobs.finish(done.job_id,None,'completed')
    running=enqueue(store); store.jobs.claim_next(); queued=enqueue(store)
    reopened=StudioStore(tmp_path)
    assert reopened.jobs.interrupt_pending() == 2
    assert reopened.jobs.get(done.job_id).state == 'completed'
    assert reopened.jobs.get(running.job_id).state == 'interrupted'
    assert reopened.jobs.get(queued.job_id).state == 'interrupted'
    with pytest.raises(StudioError): reopened.jobs.finish(done.job_id,None,'failed')


def test_unconfigured_generation_rejected_and_invalid_key(tmp_path):
    service=JobService(StudioStore(tmp_path))
    with pytest.raises(StudioError) as error: service.enqueue('query',{},str(uuid4()),str(uuid4()))
    assert error.value.code == 'WORKSPACE_NOT_CONFIGURED'
    with pytest.raises(StudioError): service.enqueue('prepare',{},None,'not-uuid')
