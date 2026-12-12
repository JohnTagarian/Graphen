"""Bounded synchronous readers, gated before any SDK construction."""
from threading import BoundedSemaphore
from .configuration import ConfigurationService
from .models import StudioError
from .sdk_adapter import default_adapter


class CatalogReader:
    def __init__(self,store,adapter_factory=None):
        self.store,self.factory=store,adapter_factory or default_adapter
        self.slots=BoundedSemaphore(4)

    def read(self,operation,**params):
        installation=self.store.installation()
        if installation.setup_state!='ready' or not installation.active_generation:
            raise StudioError('WORKSPACE_NOT_CONFIGURED','Initialize the workspace before reading the corpus',409)
        # A page transition can overlap two sets of three read requests.
        # Allow prior readers to drain without increasing database concurrency.
        if not self.slots.acquire(timeout=0.5):
            raise StudioError('CATALOG_BUSY','Catalog readers are busy; try again',503,retryable=True)
        adapter=None
        try:
            adapter=self.factory(ConfigurationService(self.store).load(installation.active_generation))
            from .api.errors import public_result
            return public_result(adapter.catalog(operation,**params))
        except StudioError:raise
        except Exception as exc:
            from graphen_sdk import VersionNotFound,SnapshotNotFound,ReportNotFound,QuestionSetNotFound
            from graphen_sdk import VersionNotReady
            if isinstance(exc, VersionNotReady):
                raise StudioError('VERSION_NOT_READY', 'Select a ready document version', 409) from exc
            if isinstance(exc,(VersionNotFound,SnapshotNotFound,ReportNotFound,QuestionSetNotFound)):
                raise StudioError('NOT_FOUND','Requested corpus resource does not exist',404) from exc
            if isinstance(exc,ValueError):raise StudioError('VALIDATION_ERROR','Invalid corpus identifier or revision',422) from exc
            raise StudioError('BACKEND_UNAVAILABLE','Corpus catalog is unavailable',503,retryable=True) from exc
        finally:
            try:
                if adapter:adapter.close()
            finally:self.slots.release()
