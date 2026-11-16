> Historical document: references to `library/` describe the SDK location before it became a separate repository.
> Sprint 1 versioning and impact reports are defined by the [approved Graphen design](superpowers/specs/2026-11-16-graphen-sprint-01-design.md). This historical design is retained for context.

# SemiGraph Library — design

Status: staged SDK design. Agent compatibility copies, isolated database setup and Free Ontology ingestion are implemented; retrieval kernels and the unified query facade remain planned.

## Decisions from the five-question session

| Concern | Accepted choice |
|---|---|
| Input domain | Arbitrary text; Free Ontology extracted from content |
| Database setup | Docker first; existing dedicated Neo4j also supported |
| Input shape | `list[str]`; IDs derived from content |
| Runtime scope | One configuration per Python program |
| Ingestion | One blocking call through search readiness, with item-level report |

Additional instruction: copy and patch incompatible code in new files only. Write Spec and Plan before implementing each remaining part; finish the Agent copies already started.

## Intended user interface — ingestion available; unified query proposed

```python
from semigraph_sdk import Engine

with Engine.from_config("knowledge/semigraph.yaml") as engine:
    engine.setup()
    report = engine.ingest([
        "ปั๊ม P7 ใช้ซีลเซรามิก",
        "ซีลเซรามิกทนต่อการสึกหรอ",
    ])
    result = engine.query(
        "ปั๊ม P7 ใช้ซีลอะไร และซีลนั้นมีคุณสมบัติอะไร",
        tool="graph",          # vector | graph
        agent="task_specific", # none | task_specific | deepagent
        output="chunks",       # chunks | answer
        top_k=10,
    )
    for chunk in result.chunks:
        print(chunk.id, chunk.text)
```

`output="answer"` returns the same result shape with `answer` populated. Each mode is independent: 2 tools × 3 controllers × 2 outputs. `top_k` is the final evidence limit; per-call retrieval size and Agent attempts have separate settings. Retrieve Only with an Agent still uses the LLM.

Database bootstrap and `Engine.ingest` are available now; the `Engine.query` API below remains proposed:

```bash
semigraph-sdk init ./knowledge
semigraph-sdk db up --workspace ./knowledge
```

`init` creates configuration and a dedicated Compose file in the chosen workspace. `db up` provisions the server/plugins and waits for health; `engine.setup()` prepares/checks the application schema and indexes. Existing Neo4j users supply connection settings and call `setup()` without Docker provisioning.

## Internal boundaries

```mermaid
flowchart LR
    User[Python caller] --> Engine[Engine: explicit config]
    Engine --> Setup[Database setup]
    Engine --> Ingest[Free Ontology ingestion]
    Engine --> Query[Query routing]
    Ingest --> DB[(Dedicated Neo4j)]
    Query --> Direct[Single retrieval]
    Query --> Task[Copied Task-specific Agent]
    Query --> Deep[Copied DeepAgent]
    Direct --> Tools[Configured Vector / Graph kernels]
    Task --> Tools
    Deep --> Tools
    Tools --> DB
```

Current and planned folder layout:

```text
library/
  pyproject.toml
  README.md
  CONTEXT.md
  src/semigraph_sdk/
    engine.py          # setup and ingest implemented; query planned
    config.py          # implemented explicit config and workspace-local secrets
    database.py        # implemented setup and readiness checks
    cli.py             # implemented workspace init and database commands
    deployment/        # packaged dedicated Compose template
    ingestion/         # extract / validate / checkpoint / store / embed / finalize
    retrieval/         # GDS projection lifecycle; Vector/Graph kernels planned
    agents/            # implemented copies + injected runtime
  tests/
  docs/
    design.md
    plan.md
    specs/
    adr/
```

## Reuse and compatibility

| Existing component | Library treatment |
|---|---|
| Task-specific graph / evidence loop | Copied; dependency injection and generic prompts added |
| DeepAgent tool/subagent loop | Copied; generic document prompts and injected dependencies |
| Agent contracts / state / synthesis helpers | Local copies to keep imports independent of the original package |
| Vector / Graph / seed / PPR logic | Preserve algorithms in minimal copies where globals prevent explicit config |
| Fixed ontology extractor and filing storage | New extraction and text-chunk storage contracts |
| Financial query expansion / metadata reranking | Off by default; no finance assumptions in generic retrieval |
| Specificity / triple embedding | Dynamic observed relation types passed explicitly, never a frozen original catalog |
| Old synonymy and filing repair | Not mandatory in v1; their domain/language assumptions need separate validation |

The original retrievers currently load a global embedding model and PPR relationship list. Task-specific planning consults the fixed relationship catalog. Therefore simply passing a different `cfg` is insufficient. Copies receive their actual dependencies explicitly; no monkey-patching or rewriting original runtime globals is part of this design.

Graph extraction already produces head–relation–tail assertions. Triple embedding encodes those assertions; it is not a second independent extraction that might disagree with the graph.

Free Ontology remains a constrained data format: valid endpoints, source chunk and exact evidence span, stable identity rules, safe relationship identifiers. The discovered relation catalog is output of ingestion and a retrieval hint, not a whitelist supplied by the user. Do not automatically merge semantically similar relations or entities merely because their embeddings are close.

The embedding model must match between indexing and searching, including revision/dimensions/normalization. A multilingual model will need validation before claiming Thai retrieval quality. Arbitrary subjects do not imply proven accuracy for every language or domain.

## Database setup available now

Install the package, create a workspace and start its own Neo4j:

```bash
python -m pip install -e ./library
semigraph-sdk init ./knowledge
semigraph-sdk db up --workspace ./knowledge
```

`db up` validates APOC/GDS, creates the SDK constraints/indexes and waits for vector indexes to become ONLINE. The first setup reports `search_ready=false`; a successful `Engine.ingest()` publishes data and marks it ready. Stop the container without deleting its data with `semigraph-sdk db down --workspace ./knowledge`.

For an existing empty, dedicated Neo4j database, set its URI, user, database name and password key in `semigraph.yaml`, put the password in the referenced `.env`, then run:

```bash
semigraph-sdk db setup --config ./knowledge/semigraph.yaml
```

The selected database must be empty or already carry matching SDK metadata. Neo4j Community users select an existing database; the SDK does not create another database.

Python callers can prepare or re-check that database with a context manager:

```python
from semigraph_sdk import Engine

with Engine.from_config("knowledge/semigraph.yaml") as engine:
    report = engine.setup()
    print(report)
```

## Current delivery boundary

The Agent copies can be exercised with caller-provided retriever callbacks and an LLM. `Engine.setup()` prepares a dedicated database and `Engine.ingest()` extracts, embeds and publishes plain text. `Engine.query()` and its configured Vector/Graph kernels are the next stage. Stage 02 has 36 passing SDK tests and live RAGTEST Neo4j smoke runs, including one OpenRouter extraction call through a temporary SDK config. The workspace config and secret files were left unchanged.

See [plan.md](plan.md) for staged work and [specs/04-agent-compatibility.md](specs/04-agent-compatibility.md) for the completed Agent slice and its validation limits.
