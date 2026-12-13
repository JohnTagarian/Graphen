"""Caller-visible lifecycle and concurrency failures."""


class VersioningError(RuntimeError):
    """Base error for versioned workspaces."""


class VersioningRequired(VersioningError):
    """Use a new versioned workspace; legacy data is not automatically migrated."""


class VersionConflict(VersioningError):
    """An immutable manifest or expected current version differs."""


class VersionIsCurrent(VersionConflict):
    """The current version cannot be deleted; activate another or deactivate first."""


class VersionNotFound(VersioningError):
    """The requested document version does not exist."""


class VersionNotReady(VersioningError):
    """The requested document version has not completed ingestion."""


class SnapshotNotFound(VersioningError):
    """The requested immutable corpus view does not exist."""


class WorkspaceBusy(VersioningError):
    """A bounded resource or publication lock is in use."""


class LeaseLost(WorkspaceBusy):
    """A stale writer cannot publish after its lease expires."""
