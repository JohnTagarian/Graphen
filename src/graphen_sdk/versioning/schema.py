"""Additive schema for explicitly enabled versioned workspaces only."""


def ensure_versioned_schema(session) -> None:
    for label, fields in (
        ("Document", ["document_id"]),
        ("DocumentVersion", ["id"]),
        ("ChunkOccurrence", ["occurrence_id"]),
        ("CorpusSnapshot", ["snapshot_id"]),
        ("PublicationLease", ["key"]),
        ("QuestionSet", ["id"]),
        ("QuestionSetRevision", ["id"]),
        ("ImpactReport", ["id"]),
    ):
        # Labels/fields are hard-coded, never interpolated from caller data.
        props = ", ".join(f"n.{field}" for field in fields)
        session.run(f"CREATE CONSTRAINT graphen_v3_{label.lower()} IF NOT EXISTS FOR (n:{label}) REQUIRE ({props}) IS UNIQUE").consume()
    session.run("CREATE CONSTRAINT graphen_v3_document_version IF NOT EXISTS FOR (v:DocumentVersion) REQUIRE (v.document_id,v.version) IS UNIQUE").consume()
