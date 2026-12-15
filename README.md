![Graphen — Versioned GraphRAG. Trace answers to their sources. See what changed between versions.](docs/assets/graphen.svg)

# Graphen

**Which answers change when a document changes?** Graphen lets you run the same questions against two versions of your knowledge base, compare the answers, and open the passages behind each result.

Use **Graphen Studio** to explore documents and test questions in a browser. Use the **Python SDK** to build those workflows into your application. Both use Neo4j and support graph and vector retrieval.

[Quickstart](#quickstart) · [Use cases](#use-cases) · [Demo footage](#demo-footage) · [Hands-on tutorial](#hands-on-tutorial) · [Python SDK](#python-sdk) · [Deployment](#deployment)

**Tags** &nbsp; `GraphRAG` `Knowledge Graph` `Neo4j` `Python 3.11+` `Document Versioning` `Answer Evaluation`

> **Alpha · 0.1.0a0** — Studio runs locally on Linux with Docker Compose. Use a dedicated workspace and sample data for your first evaluation.

## Use cases

| When you need to… | Try this in Graphen | What to check |
| --- | --- | --- |
| Review a contract amendment | Run an **Impact** report on the original and revised terms. | Which amounts or required approvals changed? |
| Investigate a support answer | Open a **Playground** citation in **Document Inspector**. | Does the quoted passage support the answer? Which version supplied it? |
| Connect records across teams | Expand a vehicle, vendor or customer in **Graph Explorer**. | Which documents mention the same entity? |
| Publish a policy revision | Import a new version in **Documents** and inspect it before activation. | Does the old policy stay current until you switch versions? |

## Demo footage

### Explore a knowledge graph

Select an entity under **Most connected**, drag its node to pin it, then switch to **Community** to see how the graph groups related entities.

[![Graph Explorer walkthrough showing how to select, pin and color a node by community](docs/assets/explore.gif)](docs/evidence/sprint-04/footage/graph-explorer.webm)

### Follow an answer back to the source

Open a saved answer and click a citation to highlight its passage. Switch between **Facts** and **Sources** to see the extracted relationships and the document versions behind them.

[![Playground walkthrough showing how to follow a citation and review facts and source versions](docs/assets/evidence.gif)](docs/evidence/sprint-04/footage/playground.webm)

Click either animation for the full recording. The zoom panels and pointer highlights are editing overlays. The local demo uses fictional data and deterministic model substitutes. Download the WebM files if your browser does not preview them.

| Workflow | Recording | Still image |
| --- | --- | --- |
| Edit metadata, manage versions and capture snapshots | [Documents](docs/evidence/sprint-04/footage/documents-crud.webm) | [Snapshot labels](docs/evidence/sprint-04/after/documents-crud-13-snapshot-label.png) |
| Reuse IDs, suggest versions and add tags | [Field suggestions](docs/evidence/sprint-04/footage/suggestions.webm) | [Version suggestion](docs/evidence/sprint-04/after/suggestions-03-import-auto-version.png) |
| Discover connected entities | [Graph Explorer](docs/evidence/sprint-04/footage/graph-explorer.webm) | [Communities](docs/evidence/sprint-04/after/graph-explorer-05-communities.png) |
| Review answers and evidence | [Playground](docs/evidence/sprint-04/footage/playground.webm) | [Citation](docs/evidence/sprint-04/after/playground-03-citation.png) |
| Check a passage in context | [Document Inspector](docs/evidence/sprint-04/footage/document-inspector.webm) | [Source chunk](docs/evidence/sprint-04/after/document-inspector-01-chunk.png) |

## Quickstart

Install Docker Engine and Compose v2 on Linux. The Studio containers include the Python and frontend dependencies. The first build and embedding model download require internet access and disk space.

```bash
git clone https://github.com/JohnTagarian/Graphen.git
cd Graphen
docker compose -f studio.compose.yaml up -d --build
docker compose -f studio.compose.yaml ps
```

Open [Graphen Studio](http://127.0.0.1:17300) and go to [Setup](docs/evidence/sprint-04/after/console-pages-04-setup.png).

1. Choose a provider and enter your model ID and API key. The default English embedding model fits the sample documents. Choose your embedding model before initialization because it stays fixed for the workspace.
2. Select **Save candidate**, allow the test request, then select **Test provider**.
3. Select **Initialize workspace**. Wait for the workspace to become ready. Check [Activity](docs/evidence/sprint-04/after/console-pages-02-activity.png) if a job fails.

**Data and cost** — Provider tests, extraction, generated answers and comparisons can incur charges. A remote provider may receive document text and questions. Use data you have permission to share. Direct chunk retrieval uses local embeddings.

## Hands-on tutorial

### Compare two service agreements

Meridian Quay is a fictional logistics company. Its service agreement changes the credit for a temperature excursion. You can check the calculation against the source documents.

1. In **Documents**, import the [master agreement](examples/meridian-corpus/documents/MQL-AGR-014__v1.txt), [service terms v1](examples/meridian-corpus/documents/MQL-SLA-009__v1.txt) and [approval rules v1](examples/meridian-corpus/documents/MQL-APM-002__v1.txt) one at a time. Select **Upload file** → **Prepare preview**, then review the chunks.
2. Split each filename at `__`. For `MQL-SLA-009__v1.txt`, enter document ID `MQL-SLA-009` and version `v1`. Allow extraction and select **Import document**. When each version is **Ready**, activate it. Capture a snapshot labeled `Original terms` after all three are current.
3. Open **Playground**, select **Graph** and **Answer**, and run the question below. Inspect the citations for the monthly fee, credit rate and approval threshold.

   > For one new eligible SFD temperature excursion with no other credits this month, how much is the service credit in THB and who must approve it?

4. Import [service terms v2](examples/meridian-corpus/documents/MQL-SLA-009__v2.txt) and [approval rules v2](examples/meridian-corpus/documents/MQL-APM-002__v2.txt) using the same IDs. Check the suggested versions. Activate both and capture `Revised terms`.
5. In [Impact](docs/evidence/sprint-04/after/console-pages-03-impact.png), create a question set with the same question. Select the original and revised snapshots as **Before** and **After**, allow comparisons and run the report.

| Reference answer | Original terms | Revised terms |
| --- | --- | --- |
| Service credit | THB 2,400,000 × 5% = **120,000** | THB 2,400,000 × 7.5% = **180,000** |
| Approval | COO Natthaya Boonsri | COO and Pichit Wongsawat jointly |

These are expected answers from the documents. Model output can vary. Check the evidence even if the amount looks right. Impact reruns only the questions you select and reports changes in evidence, wording and meaning separately.

### Organize documents with tags

In **Documents** → **Edit details**, give the agreement a readable title and add tags such as `logistics` and `contracts`. Studio suggests existing tags as you type. Search by title or ID. Editing the title keeps the document ID stable across versions.

### Investigate an incident

Import and activate the [asset register](examples/meridian-corpus/documents/MQL-REG-001__v1.txt) and [vendor notes](examples/meridian-corpus/documents/MQL-VND-018__v1.txt). Search **Graph Explorer** for `RF-17`. Follow the maintenance vendor and look for a second truck. Check the source for **RF-12** and distinguish a promised inspection from a completed one.

[All sample files](examples/meridian-corpus/documents/) · [More questions and answer keys (Thai)](examples/meridian-corpus/README.md)

## Python SDK

For a standalone application, use Python 3.11+ and supply your own chunks. From the repository root, create a separate demo workspace.

```bash
python -m venv .venv
source .venv/bin/activate
python -m pip install -e '.[ingestion]'
graphen init ./hr-workspace --http-port 18474 --bolt-port 18687
```

[Configure the embedding model and LLM](docs/sdk-guide.md#install-and-prepare-a-workspace) in `hr-workspace/graphen.yaml` and store your key in the workspace `.env`. The example uses a separate Bolt port so Studio can stay running.

```bash
graphen db up --workspace ./hr-workspace
python examples/versioned_hr.py ./hr-workspace
```

The [example](examples/versioned_hr.py) changes a fictional leave allowance from 10 to 15 days and prints the source versions and report counters. To inspect the current evidence afterward, run this in Python.

```python
from graphen_sdk import Engine

with Engine.from_config("./hr-workspace/graphen.yaml") as engine:
    result = engine.query("Annual leave allowance?", tool="graph", output="chunks")
    for chunk in result.chunks:
        for source in chunk.sources:
            print(source.document_id, source.version, source.input_index)
```

[SDK guide](docs/sdk-guide.md) · [Retrieval options](docs/sdk-guide.md#retrieval-and-source-references) · [Report semantics](docs/sdk-guide.md#question-sets-and-reports) · [Legacy workspaces](docs/sdk-guide.md#existing-legacy-workspaces)

## Deployment

- **Access** — Studio serves one local workspace on loopback. Keep it private. The alpha has no multi-user access controls or production latency guarantees.
- **Retention** — Deactivate a document to preserve history. Permanent deletion also removes snapshots that selected the deleted version. Saved reports may then point to unavailable sources.
- **Ports** — Studio uses HTTP `17300` and Bolt `17687`. Override them with `GRAPHEN_STUDIO_PORT` and `GRAPHEN_STUDIO_BOLT_PORT`. See the [Studio setup guide (Thai)](docs/studio-quickstart.md) for examples.
- **Shutdown** — Run the relevant command from the repository root. Both keep the database volumes.

```bash
docker compose -f studio.compose.yaml down
graphen db down --workspace ./hr-workspace
```

[Validation instructions](docs/sdk-guide.md#validation-and-database-lifecycle) · [Browser results](docs/evidence/sprint-04/results.json) · [Studio design](docs/architecture/graphen-studio/sprint-04/design.md) · [Glossary](GLOSSARY.md)
