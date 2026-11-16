"""Neo4j CAS question-set edits; historical revisions are append-only."""
from pydantic import TypeAdapter
from ..retrieval.query import validate_query
from ..versioning.identity import identity
from ..versioning.models import Identifier
from ..versioning.store import require_versioning
from .models import QueryOptions, QuestionSetRevision, QuestionSetConflict, QuestionSetNotFound, validate_questions, validate_revision, validate_page


def _options(config, options):
    options = QueryOptions() if options is None else QueryOptions.model_validate(options)
    options = options.model_copy(update={"retrieval": options.retrieval or config.retrieval})
    query_config = config.model_copy(update={"retrieval": options.retrieval})
    validate_query(query_config, "question", tool=options.tool, agent=options.agent, output="answer", top_k=options.top_k)
    return options


def _open(engine):
    require_versioning(engine.config)
    engine.setup()
    return engine._driver


def _read_revision(tx, set_id, revision):
    row = tx.run("MATCH (r:QuestionSetRevision {id:$id}) RETURN r.record_json AS record", id=identity("question_revision", [set_id, revision])).single()
    if row is None:
        raise QuestionSetNotFound(f"Unknown question set/revision: {set_id}/{revision}")
    return QuestionSetRevision.model_validate_json(row["record"])


def _edit(engine, set_id, *, questions, options=None, name=None, expected_revision=None, create=False):
    require_versioning(engine.config)
    set_id = TypeAdapter(Identifier).validate_python(set_id)
    questions = validate_questions(questions)
    if name is not None:
        name = TypeAdapter(Identifier).validate_python(name)
    if not create:
        expected_revision = validate_revision(expected_revision)
    options = _options(engine.config, options) if create or options is not None else None
    driver = _open(engine)
    def edit(tx):
        if create:
            row = tx.run("MERGE (s:QuestionSet {id:$id}) ON CREATE SET s.latest_revision=0,s.guard=0 SET s.guard=s.guard+1 RETURN s.latest_revision AS revision", id=set_id).single()
        else:
            row = tx.run("MATCH (s:QuestionSet {id:$id}) SET s.guard=s.guard+1 RETURN s.latest_revision AS revision", id=set_id).single()
        if row is None:
            raise QuestionSetNotFound(f"Unknown question set: {set_id}")
        latest = int(row["revision"])
        if not create and latest != expected_revision:
            raise QuestionSetConflict("Question set was replaced; refresh its latest revision")
        old = _read_revision(tx, set_id, latest) if latest else None
        resolved_options = options if options is not None else old.options
        resolved_name = name if name is not None else (old.name if old else set_id)
        payload = {"id": set_id, "name": resolved_name, "questions": [q.model_dump(mode="json") for q in questions], "options": resolved_options.model_dump(mode="json")}
        fingerprint = identity("question_set", payload)
        if create and old:
            if old.fingerprint != fingerprint:
                raise QuestionSetConflict("Question set exists with different content; use replace_question_set")
            return old
        result = QuestionSetRevision(**payload, revision=latest + 1, fingerprint=fingerprint)
        tx.run(
            "MATCH (s:QuestionSet {id:$id}) "
            "CREATE (r:QuestionSetRevision {id:$rid,set_id:$id,revision:$revision,record_json:$record}) "
            "CREATE (s)-[:HAS_REVISION]->(r) SET s.latest_revision=$revision",
            id=set_id, rid=identity("question_revision", [set_id, result.revision]), revision=result.revision, record=result.model_dump_json(),
        ).consume()
        return result
    with driver.session(database=engine.config.database.name) as session:
        return session.execute_write(edit)


def create_question_set(engine, set_id, *, questions, options=None, name=None):
    return _edit(engine, set_id, questions=questions, options=options, name=name, create=True)


def replace_question_set(engine, set_id, *, questions, expected_revision, options=None, name=None):
    return _edit(engine, set_id, questions=questions, expected_revision=expected_revision, options=options, name=name)


def get_question_set(engine, set_id, *, revision=None):
    require_versioning(engine.config)
    set_id = TypeAdapter(Identifier).validate_python(set_id)
    if revision is not None:
        revision = validate_revision(revision)
    driver = _open(engine)
    with driver.session(database=engine.config.database.name) as session:
        if revision is not None:
            return _read_revision(session, set_id, revision)
        row = session.run("MATCH (s:QuestionSet {id:$id})-[:HAS_REVISION]->(r:QuestionSetRevision) WHERE r.revision=s.latest_revision RETURN r.record_json AS record", id=set_id).single()
    if row is None:
        raise QuestionSetNotFound(f"Unknown question set: {set_id}")
    return QuestionSetRevision.model_validate_json(row["record"])


def list_question_sets(engine, *, limit=100, offset=0):
    validate_page(limit, offset)
    driver = _open(engine)
    with driver.session(database=engine.config.database.name) as session:
        rows = session.run("MATCH (s:QuestionSet)-[:HAS_REVISION]->(r:QuestionSetRevision) WHERE r.revision=s.latest_revision RETURN r.record_json AS record ORDER BY s.id SKIP $offset LIMIT $limit", limit=limit, offset=offset)
        return [QuestionSetRevision.model_validate_json(row["record"]) for row in rows]
