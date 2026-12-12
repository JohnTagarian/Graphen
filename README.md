# Graphen SDK

Graphen is a Python GraphRAG SDK on Neo4j for teams building enterprise RAG applications. Your application prepares document chunks; Graphen extracts entities and assertions, stores immutable document versions, retrieves evidence, and compares answers across corpus snapshots.

The graph backbone uses HippoRAG-inspired retrieval with GDS Personalized PageRank. Vector retrieval and the existing Agent modes remain available. Sprint 1 adds **version-aware retrieval** and **Answer Impact Reports**. The SDK remains the domain engine; optional Studio adds local document parsing and a browser workflow. Hosted service, enterprise access control, notifications and automatic question selection remain out of scope.

## Local Studio alpha

From this checkout, with Linux Docker Engine and Compose v2:

```bash
docker compose -f studio.compose.yaml up -d --build
```

Open **http://127.0.0.1:17300**. Setup → upload/preview/import → activate a version → ask and inspect evidence → compare chosen questions across snapshots → export for SDK use. No new host Python/Node environment required. [Hands-on quickstart](docs/studio-quickstart.md) · [Validation and limits](docs/sprint-02-validation.md) · [Test reports and footage](docs/evidence/sprint-02/README.md).

## Install and prepare a workspace

Requirements: Python 3.11+, Docker Engine with Compose v2 for a managed database, and an LLM API for extraction and generated answers. The ingestion extra includes Sentence Transformers/PyTorch; model downloads require internet and disk space.

From this repository:

```bash
python -m pip install -e '.[ingestion]'
# Optional for agent="deepagent":
python -m pip install -e '.[ingestion,deepagents]'
graphen init ./hr-workspace
```

Package version: `0.1.0a0`. This repository is an alpha; the instructions do not assume it has been published to a package index.

`graphen init` creates `graphen.yaml`, `compose.yaml`, `.env`, and `.gitignore`. New workspaces enable `versioning.enabled: true`. Default HTTP/Bolt ports are 17474/17687; use `--http-port` and `--bolt-port` with available ports if needed.

Before the first setup, choose `embedding.model`, `embedding.revision`, and matching `embedding.dimension` in `graphen.yaml`. The default is `BAAI/bge-base-en-v1.5`, 768 dimensions. Choose an appropriate multilingual model for multilingual data. The embedding fingerprint is fixed for a workspace.

Add an LLM configuration using your provider's model ID:

```yaml
llm:
  provider: openai  # openai | openai-compatible | openrouter
  model: YOUR_MODEL_ID
  api_key_key: OPENAI_API_KEY
  # base_url: https://your-provider.example/v1
```

For `openai-compatible` or `openrouter`, supply `base_url`. Add `OPENAI_API_KEY=your-secret` to the workspace `.env`; keep it out of Git. Never embed credentials in the base URL. Start the database:

```bash
graphen db up --workspace ./hr-workspace
```

This checks Neo4j/APOC/GDS and waits for required indexes. For an existing dedicated Neo4j database, configure `database.uri`, `database.name`, `database.user`, and `database.password_key`, then run `graphen db setup --workspace ./hr-workspace`. The database must be empty or carry matching SDK metadata and provide APOC/GDS; setup does not create a Neo4j database.

## Versioned document lifecycle

This is a **hypothetical HR policy**, not an actual employment policy. Your application supplies chunks, document IDs, version labels, and JSON source metadata. Labels such as `v1` have no ordering semantics.

```python
from graphen_sdk import Engine, Question, QueryOptions

with Engine.from_config("./hr-workspace/graphen.yaml") as engine:
    prepared = engine.ingest_document(
        document_id="hr-policy", version="v1",
        chunks=["Annual leave allowance is 10 days."],
        source={"uri": "hr-policy/v1.txt"},
    )
    if prepared.version_record.status != "ready":
        raise RuntimeError(prepared.to_dict())
    engine.activate_document("hr-policy", "v1", expected_current=None)

    engine.create_question_set(
        "hr-core", name="Core HR questions",
        questions=[Question(id="annual-leave", text="How many days of annual leave are allowed?")],
        options=QueryOptions(tool="graph", agent="none", top_k=5),
    )
    prepared = engine.ingest_document(
        document_id="hr-policy", version="v2",
        chunks=["Annual leave allowance is 15 days."],
        source={"uri": "hr-policy/v2.txt"},
    )
    if prepared.version_record.status != "ready":
        raise RuntimeError(prepared.to_dict())

    # Ingesting v2 alone has not changed current retrieval: this still uses v1.
    old = engine.query("Annual leave allowance?", tool="graph")
    receipt = engine.activate_document("hr-policy", "v2", expected_current="v1")
    current = engine.query("Annual leave allowance?", tool="graph", output="answer")
    historical = engine.query(
        "Annual leave allowance?", tool="graph", snapshot_id=receipt.before_snapshot_id,
    )
    report = engine.impact_report(
        question_set_id="hr-core",
        before_snapshot=receipt.before_snapshot_id,
        after_snapshot=receipt.after_snapshot_id,
    )
    print(report.id, report.state, report.counters)
    for item in report.items:
        print(item.question.id, item.evidence_changed, item.answer_text_changed,
              item.semantic_change, item.execution_status)
```

The complete runnable example is [examples/versioned_hr.py](examples/versioned_hr.py):

```bash
python examples/versioned_hr.py ./hr-workspace
```

Use a dedicated demo workspace. The example selects v1 and then v2 explicitly. It consumes LLM calls for extraction, answer generation, and semantic comparison when answer text differs.

A document version is immutable: retrying the same manifest is idempotent; changing its text, source, or pipeline identity requires a new version label. Inspect `prepared.version_record.outcomes` for failures. Retry the same input after fixing a transient failure; saved extraction can be reused. A failed/incomplete version cannot activate and leaves the current pointer intact. A conflicting `expected_current` raises `VersionConflict`; refresh the current snapshot and decide which version the application intends to activate. Versioning is manual, with no effective-date selection or temporal reasoning.

## Retrieval and source references

`engine.query(question, tool="vector", agent="none", output="chunks", top_k=10)` is the default. Select `tool="graph"` for graph retrieval. Agent choices are `none`, `task_specific`, and `deepagent`; answer generation uses `output="answer"`. Agent modes require `top_k >= retrieval.agent.max_planned_tasks` (default 3). Chunk-only direct retrieval does not call an LLM; it still encodes the query locally.

Queries capture current document versions once. `versions={"hr-policy": "v1"}` overrides selected documents and pins the current versions of the others. `snapshot_id=...` selects a complete historical corpus; it cannot be combined with `versions`. Unknown or incomplete versions raise typed errors, with no fallback to current data. An empty selected corpus returns `no_evidence`.

Inspect `result.snapshot_id`, `result.settings_fingerprint`, and `chunk.sources`. Each source includes `occurrence_id`, `document_id`, `version`, `input_index`, and the supplied metadata. Identical text from two documents may share one retrieval artifact while retaining both source occurrences. Generated citations refer to IDs in `result.chunks`; source references let the application map those IDs back to a version. No evidence returns `status="no_evidence"` and answer `"Do not Answer"`.

Versioned vector ranking computes exact cosine similarity over eligible artifacts before applying top-k. Graph seeds, relation hints, and PPR projections use the same selected corpus. Projections are cached per Engine with bounded capacity (`versioning.projection_cache_size`, default 4). A query needing another snapshot raises `WorkspaceBusy` when every cache slot is in use; retry after existing queries finish. Full eligible scans and snapshot graph projections have costs that grow with corpus size; this alpha does not promise a production scale or latency SLA.

## Question sets and reports

The application team chooses questions worth tracking: critical policies, frequently asked questions, or prior failures. The SDK checks exactly the registered questions; it does not discover every possible impacted question.

`create_question_set` is idempotent for identical content. Use `replace_question_set("hr-core", questions=[...], expected_revision=1)` to create a new immutable revision. Omitted name/options preserve the previous values. `get_question_set(id, revision=1)` reads history; `list_question_sets(limit=100, offset=0)` pages through latest revisions. Retrieval options are frozen in each revision.

`impact_report` is blocking and sequential. It pins the question revision (latest by default, or `question_set_revision=1`), both snapshots, and one query/model configuration; it reruns both sides. Budget for up to two answer runs per question plus a semantic verifier call when text differs, and extra Agent calls if enabled. `impact.max_questions` defaults to 1000; oversized sets fail before execution and are never silently truncated.

Each item separates evidence, ranking, answer text, availability, and semantic changes. The semantic verifier returns `changed`, `equivalent`, or `uncertain`; it is an LLM judgment, not causal proof or a calibrated confidence score. Identical normalized answer text skips the verifier. A source/version change still counts as an evidence change even if the answer stays identical. Query failures and malformed/failed verifier calls are execution errors, not unaffected answers. Counters use mutually exclusive affected/unaffected/uncertain/errors categories, with errors taking precedence; inspect individual flags for all observed changes.

Report states: `complete` means every item executed successfully (valid semantic uncertainty is allowed), `partial` means some execution errors, and `failed` means all items failed. Each item is persisted before the next question. Interrupted processes can leave a readable `running` report; there is no automatic resume. A fresh call creates a new report ID. `ReportPersistenceError.report_id` identifies an execution whose storage failed; inspect persisted state after recovery.

```python
with Engine.from_config("./hr-workspace/graphen.yaml") as engine:
    saved = engine.get_report(report_id)  # use an ID returned by impact_report
    summaries = engine.list_reports(question_set_id="hr-core", limit=20, offset=0)
```

Reports preserve their questions, options, source snapshots, actual answers, and settings after Engine restart and question-set edits. They compare fresh executions; LLM variation is possible even for the same snapshot. They neither update old chat messages nor send notifications. Applications decide how to show or act on the result.

## Existing legacy workspaces

Existing configs with no `versioning` section retain legacy schema v2 and `engine.ingest(["text chunk", ...])`, followed by `engine.query(...)`. Legacy queries require a finalized searchable revision. Versioned APIs require schema v3 and explicitly enabled versioning. Do not toggle the flag on an existing populated workspace: schema/mode mismatches are rejected. Automatic migration, deletion, and version garbage collection are outside Sprint 1; create a separate versioned workspace and reingest instead.

Custom ingestion adapters remain supported. When passing a custom extractor to `ingest_document`, provide a stable `extraction_identity` that changes when extraction behavior changes; embeddings must match the workspace dimension. Check per-item outcomes rather than assuming every input succeeded.

## Validation and database lifecycle

Run SDK tests with `PYTHONPATH=src python -m pytest tests -q`. Disposable Neo4j integration and installed-wheel acceptance require Docker: `PYTHONPATH=src python -m pytest tests/integration --run-neo4j -q`. Tests use deterministic external model doubles; live paid-model evaluation is separate. The existing SemiGraph retrieval benchmark is the user-confirmed baseline and is not rerun by this Sprint's SDK acceptance tests.

Stop a managed database with `graphen db down --workspace ./hr-workspace`; its volume is retained. Restart with `graphen db up --workspace ./hr-workspace`.

See the [approved design](docs/superpowers/specs/2026-11-16-graphen-sprint-01-design.md) and [Sprint scope](docs/sprint-01-scope.md) for requirements and exclusions.

## Explore stored knowledge (Sprint 3)

After setup, import and activate a version. In Studio open **Graph Explorer** to
search by name or entity type, choose a snapshot, filter relationships, and
follow a neighbor. **Inspect source** opens the exact document version and
chunk. Documents → Versions → Inspect also works before activation for ready
versions. Select a fact to highlight its verified quote.

```python
from graphen_sdk import Engine

with Engine.from_config("./hr-workspace/graphen.yaml") as engine:
    # Pin all reads to the same saved snapshot when comparing results.
    scope = {}  # or {"snapshot_id": saved_id}
    print(engine.graph_statistics(**scope))
    page = engine.explore_graph(q="leave", limit=20, **scope)
    if page["focus"]:
        entity = page["focus"]
        links = engine.explore_graph(name=entity["name"], kind=entity["type"], **scope)
        for edge in links["edges"][:1]:
            source = engine.inspect_document(
                edge["document_id"], edge["version"], offset=edge["input_index"], limit=1
            )
            print(source["items"][0]["text"])
```

These reads require an initialized, versioned workspace and do not call a model.
Search matches a case-insensitive substring. Use `entity_type` for the result
list and `relation` for the focused neighborhood. Page entities or chunks with
`limit` (1–100) and `offset`. Each focus returns at most 40 assertion sources.
One assertion may have several occurrences. UI chunk numbers start at 1 and
SDK input indices start at 0. [Architecture](docs/architecture/graphen-studio/sprint-03/design.md)
· [Sprint 3 evidence](docs/evidence/sprint-03/index.html)
