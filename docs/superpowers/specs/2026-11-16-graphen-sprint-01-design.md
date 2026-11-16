# Graphen Sprint 1 — Version-aware Retrieval และ Answer Impact Report

วันที่: 2026-11-16
สถานะ: ผู้ใช้อนุมัติ Design และเลือก Native execution; Tasks 1–9 พร้อม whole-branch review/fixes ผ่าน 147 tests ไม่มี skips และรวมกลับ `main` ในโฟลเดอร์ Graphen หลักแล้ววันที่ 2026-11-17 ดู [ผล validation](../../sprint-01-validation.md) ยังไม่ push/publish

## 1. Intent และผู้ใช้

Graphen เป็น Python GraphRAG SDK บน Neo4j ที่ทีมพัฒนาองค์กรใช้สร้างแอป RAG ต่อ ผู้เรียกเตรียมเอกสารและแบ่ง chunks เอง SDK จัดการ extraction, graph/vector retrieval, version selection และ Answer Impact Report

ผู้ใช้ SDK คือทีมพัฒนาแอป ส่วนพนักงานหรือผู้ใช้ปลายทางใช้งานแอปขององค์กร การลงทะเบียนชุดคำถามและการขอรายงานเป็นการเรียก SDK โดยแอป ไม่มีหน้าลงทะเบียนหรือ notification service ใน Sprint นี้

เหตุผลของ feature: แยกการนำเข้าเอกสารใหม่ออกจากการเลือกฉบับที่ใช้ตอบ และทำให้ทีมพัฒนาตรวจได้ว่าหลักฐานหรือคำตอบของชุดคำถามสำคัญเปลี่ยนอย่างไร

## 2. Decisions และ Approaches

### สิ่งที่ผู้ใช้เลือกแล้ว

1. Sprint นี้ทำ GraphRAG SDK บน Neo4j พร้อม Version-aware retrieval และ Answer Impact Report
2. แอปเลือกฉบับปัจจุบันเอง: นำเข้า v2 ได้โดย v1 ยังเป็นฉบับปัจจุบันจนกว่าแอปจะสั่งเปลี่ยน
3. SDK เก็บชุดคำถามถาวร: ลงทะเบียนด้วยชื่อ/ID ครั้งแรก แล้วเรียกรายงานด้วย ID ได้ภายหลัง
4. Graph เป็น backbone โดยยึดชุดประเมินและผลเดิมที่ผู้ใช้ยืนยันสำหรับเป้าหมาย recall สูงกว่า Vector ตามข้อ 5
5. ใช้ชุดทดสอบและเกณฑ์วัดเดิมจาก SemiGraph ผู้ใช้ยืนยันว่าทดสอบแล้วและสั่งไม่ให้ย้อนตรวจ ให้ใช้ผลเดิมเป็น baseline ในขั้น requirements นี้

### ทางเลือกที่พิจารณา

| เรื่อง | ทางเลือก | Trade-off และผลการเลือก |
| --- | --- | --- |
| ฉบับปัจจุบัน | แอปสั่งเลือก / เลือกตามวันมีผล | ผู้ใช้เลือกแอปสั่งเลือก เพื่อให้ activation ชัดเจน; ไม่เพิ่ม effective-time scheduling |
| Question sets | แอปเก็บและส่งทุกครั้ง / SDK เก็บถาวร | ผู้ใช้เลือก SDK เก็บ เพื่อเรียกชุดเดิมซ้ำง่ายขึ้น แลกกับการดูแล question-set revisions และ persistence |
| แกนผลิตภัณฑ์จาก research | Version + impact / Evidence API / Access-scoped retrieval | ผู้ใช้จำกัด Sprint ไว้ที่ Version + impact อีกสอง track ไม่อยู่ใน Sprint นี้ |

### รายละเอียดที่ AI เสนอและรวมอยู่ใน Design ที่อนุมัติแล้ว

- เก็บ documents, version manifests, snapshots, question sets และ report records ใน Neo4j ของ workspace เดียวกัน
- เวอร์ชันที่พร้อมใช้มีเนื้อหา immutable; แก้เนื้อหาโดยใช้ version ID ใหม่
- ใช้ immutable corpus snapshot ซึ่งระบุ document→version ทั้งชุด เป็นขอบเขตของ query และ report
- Report เป็น blocking SDK call ที่ caller เรียกเอง และเก็บผลเพื่ออ่านภายหลังได้ ไม่มี scheduler
- เก็บ question-set revisions แบบ immutable เพื่อให้รู้ว่ารายงานเก่าใช้คำถามชุดใด
- ทดสอบทุกคำถามใน revision ที่เลือก ไม่ใช้ cited sources เป็นตัวกรองข้ามคำถามโดยเงียบ ๆ
- แยก deterministic evidence/text diff ออกจากการประเมิน semantic change ด้วย LLM

ข้อเหล่านี้มีที่มาจากข้อเสนอของ AI และได้รับการยอมรับพร้อมการอนุมัติ Design ทั้งฉบับ ไม่ถือว่าเป็นคำตอบที่ผู้ใช้ระบุเองก่อนการเสนอร่าง

## 3. Goals, non-goals และ anti-goals

Goals:

- ผู้เรียกนำเข้า document versions เลือกฉบับปัจจุบัน ค้นฉบับที่กำหนด และตรวจ source/version ของหลักฐานได้
- ชุดคำถามและรายงานยังอ่านได้เมื่อปิดแล้วเปิด Engine ใหม่
- Report เทียบผลก่อน/หลังภายใต้ snapshots และ query settings ที่ระบุชัด พร้อม errors และ uncertainty
- มี benchmark ของ Graph กับ Vector ที่เปรียบเทียบได้จริง

Non-goals: document parsers/chunkers/connectors ใหม่, UI/hosted service, notification, automatic temporal activation, full bitemporal reasoning, multi-tenant access control, Agent mode ใหม่, การค้นทุกคำถามที่อาจได้รับผลกระทบในอนาคต, source purge และการแก้ประวัติคำตอบในแอป

Anti-goals:

- คืนผลว่าเป็น v1 ทั้งที่ใช้ v2 ช่วยเลือก seed, PPR หรือ Agent hints
- เปลี่ยน current version เพียงเพราะอัปโหลดฉบับใหม่หรือชื่อ version เรียงมากกว่า
- overwrite เนื้อหาฉบับเก่าหรือรายงานเก่าจนตรวจย้อนหลังไม่ได้
- ถือว่า errors หรือ verifier ที่ตัดสินไม่ได้แปลว่าไม่มีผลกระทบ
- อ้าง recall ของ HippoRAG 2 หรือ SemiGraph เป็นผลของ Graphen

## 4. Domain contracts

### Document และ DocumentVersion

- `document_id`: caller-defined ID ของเอกสารหนึ่งเรื่องภายใน workspace
- `version`: caller-defined opaque string มีความหมายเฉพาะใน document นั้น ไม่เรียงลำดับเชิงธุรกิจจาก string
- Input เป็น chunks ที่ caller เตรียมแล้ว พร้อม source reference/metadata แบบ JSON ที่ serializable
- DocumentVersion ผูกกับ ordered input manifest, source occurrences และ extraction/embedding artifact identities
- เวอร์ชันเริ่มจาก `ingesting`; เป็น `ready` เมื่อ chunks ที่จำเป็นทั้งหมดและ retrieval artifacts พร้อม หากล้มเหลวเป็น `failed` พร้อม item outcomes
- เวอร์ชันที่ยังไม่ ready activate/query/report ไม่ได้ การ retry input และ pipeline เดิม reuse checkpoints ได้
- นำเข้าซ้ำ document/version ที่ ready และมี manifest เดิมเป็น idempotent; ส่งเนื้อหาหรือ source manifest ต่างกันภายใต้ ID เดิมให้ typed conflict
- ข้อความเดียวกันหลาย source/version มี source occurrences แยกกัน แม้ implementation reuse text/embeddings ได้
- Source occurrence identity ต้องเก็บ document, version และตำแหน่ง chunk ใน manifest เพื่อไม่ทำหลักฐานหลายแหล่งหาย
- Extraction ที่ใช้ใน ready versions ต้องไม่ถูก overwrite โดยการประมวลผลใหม่จน query snapshot เก่าเปลี่ยน corpus artifacts

### Current selection และ CorpusSnapshot

- Document ที่เพิ่งสร้างยังไม่มี current version; caller ต้อง activate อย่างชัดเจน
- Documents ที่ไม่มี current versionไม่อยู่ใน default corpus view แต่เลือก ready version แบบ explicit ได้
- Activation รับ document/version และ expected current เพื่อป้องกันการเขียนทับการเปลี่ยนที่ caller ไม่ทราบ
- Activation สำเร็จเป็น atomic metadata change พร้อม snapshot IDs ก่อนและหลัง ไม่มี partial current selection
- Snapshot บันทึก document→ready version ทั้งชุดและ artifact identities เป็น immutable manifest โดยยังไม่คัดลอก text/embedding ทั้ง corpus ทุกครั้ง
- Query ปกติ capture current snapshot ครั้งเดียวตอนเริ่ม
- Query แบบ explicit versions ใช้ current manifest ณ จุดเริ่ม แล้ว override document IDs ที่ caller ระบุ; เอกสารอื่นคงเวอร์ชันที่ capture ไว้
- Query ที่ระบุ snapshot ID ใช้ manifest นั้นโดยตรง; ส่ง snapshot และ version overrides พร้อมกันเป็น input error
- Unknown version/snapshot เป็น typed error ไม่ fallback ไป current โดยเงียบ ๆ
- `corpus_revision` ของ storage/pipeline กับ snapshot ID เป็นคนละตัวต้องแยก fields
- Snapshot ไม่รวม generated answers; แต่ละ query/report เป็นการรันใหม่และอาจมี LLM variation ซึ่งต้องบันทึก settings

### QuestionSet และ revision

- `question_set_id`: caller-defined ID เช่น `hr-policy`; `name` เป็นชื่อแสดงผล
- แต่ละคำถามมี stable `question_id` และ `text`; กำหนดคำถามเอง ไม่มีระบบเลือก business importance ให้อัตโนมัติ
- Set ต้องไม่ว่าง ไม่มี duplicate IDs และทุก question text ต้อง valid ก่อนทำ paid calls
- Create ด้วย ID เดิมและ payload เดิมคืน revision เดิม; payload ต่างกันให้ conflict เพื่อให้ caller ใช้ replace อย่างชัดเจน
- Replace สร้าง revision ใหม่แบบ immutable พร้อม expected revision; การนำคำถามออกทำผ่าน replace ได้ ไม่ hard-delete revision ที่ report อ้าง
- Query options ผูกกับ set revision: tool, agent, top_k และ retrieval settings ที่มีผลต่อผลลัพธ์ ใช้ options เดียวกันสองฝั่ง report
- ค่าแนะนำของชุดใหม่คือ `tool="graph"`, `agent="none"`, `top_k=10`, output answers พร้อม evidence ทั้งนี้ Engine.query modes เดิมยังมีอยู่
- อ่าน/list sets และ revisions ได้หลัง restart

### ImpactReport

- รับ question-set ID/revision และ before/after snapshot IDs ที่ immutable
- หากไม่ระบุ revision ใช้ latest set revision ตอนเริ่ม แล้ว pin ค่านั้นตลอด report
- รันทุกคำถามบนทั้งสอง snapshots ด้วย query/LLM settings ชุดเดียวกัน เปรียบเทียบ corpus snapshots ไม่ใช่เปรียบเทียบข้อความที่ผู้ใช้เห็นใน chat เก่าโดยอัตโนมัติ
- เก็บผล query ที่รันจริงของทั้งสองฝั่ง ได้แก่ answer, evidence/source occurrences, snapshot, settings fingerprints และ traces ที่จำเป็นต่อการอธิบาย report
- ทั้งสองฝั่งต้องพร้อมใช้และ configuration ใช้งานได้ก่อนสร้าง execution; failure กลางงานเก็บเป็น per-question outcome
- `evidence_changed` เปรียบเทียบ source occurrences, versions และ supporting assertions เป็น set; แยก `ranking_changed` เพื่อไม่ให้เพียงสลับอันดับกลายเป็น evidence replacement
- `answer_text_changed` เป็น deterministic text comparison ภายใต้ normalization ที่กำหนด
- `semantic_change` มี `changed`, `equivalent`, `uncertain`, `not_evaluated`; ส่ง answer/question/evidence ทั้งสองฝั่งให้ configured LLM ประเมินแบบ structured output ไม่ใช่ proof of truth
- ถ้า answer text เหมือนกันแน่นอน semantic comparison เป็น equivalent ได้โดยไม่เรียก LLM; evidence change ยังรายงานแยก
- แยก evidence availability transition เช่น `no_evidence→ok`, `ok→no_evidence`, `no_evidence→no_evidence` ออกจาก semantic labels
- มี execution/error status แยกต่างหากเพื่อให้ query error ไม่กลายเป็น semantic equivalence; verifier error ทำ semantic result เป็น uncertain พร้อม error reason
- รายงานรวมมี complete/partial/failed และ counters ที่นับ error/uncertain แยกจาก affected/unaffected: complete หมายถึง execution ครบทุกข้อ (semantic uncertain ที่ comparer คืนอย่างถูก contract ยังเป็น complete ได้); partial เมื่อบาง query/comparer execution ล้มเหลว; failed เมื่อ execution ที่เริ่มแล้วไม่มีข้อใดประเมินสำเร็จ
- การลงรายละเอียดใน implementation plan: input/config/snapshot preflight errors เป็น typed exception ก่อนสร้าง execution ส่วน report-store failure หลังเริ่มงานคืน typed exception พร้อม report ID ไม่แสดงผล complete ที่ยังบันทึกไม่สำเร็จแทน persistent state
- เก็บ report ใน Neo4j และคืน JSON-serializable typed result; ทุกครั้งที่เรียกใหม่สร้าง execution ID ใหม่ รายงานเก่าไม่ถูกแก้
- SDK เก็บผลรายข้อระหว่าง blocking call หาก process หยุด รายงานอาจค้าง running; `get_report` แสดงว่ายังไม่ complete และ caller รันใหม่ได้ การ resume งานเดิมอัตโนมัติไม่อยู่ใน Sprint
- ใช้ bounded execution และ configurable maximum; ถ้าชุดเกิน limit ให้ error ก่อนรัน ไม่ truncate คำถาม จำนวน calls และเวลาที่ใช้เก็บเท่าที่ backend instrumentation วัดได้ ค่าที่ไม่มีให้เป็น unknown ไม่แต่งตัวเลข

## 5. ตัวอย่าง public API ที่เสนอ

ชื่อและ signatures ในส่วนนี้เป็น public API design ที่อนุมัติแล้ว และ implement ใน Sprint branch; ดู README สำหรับตัวอย่าง consumer ปัจจุบัน

```python
from graphen_sdk import Engine, Question, QueryOptions

with Engine.from_config("./hr/graphen.yaml") as engine:
    engine.ingest_document(
        document_id="leave-policy",
        version="v1",
        chunks=["Employees have 10 annual leave days."],
        source={"uri": "policy/leave-v1.txt"},
    )
    engine.activate_document(
        "leave-policy", "v1", expected_current=None,
    )

    engine.create_question_set(
        "hr",
        questions=[Question(id="annual-leave", text="How many annual leave days?")],
        options=QueryOptions(tool="graph", agent="none", top_k=10),
    )

    engine.ingest_document(
        document_id="leave-policy",
        version="v2",
        chunks=["Employees have 15 annual leave days."],
        source={"uri": "policy/leave-v2.txt"},
    )
    # v1 is still current until this explicit activation.
    change = engine.activate_document(
        "leave-policy", "v2", expected_current="v1",
    )

    report = engine.impact_report(
        question_set_id="hr",
        before_snapshot=change.before_snapshot_id,
        after_snapshot=change.after_snapshot_id,
    )
    print(report.to_dict())

    current = engine.query("How many annual leave days?", tool="graph")
    previous = engine.query(
        "How many annual leave days?",
        tool="graph",
        versions={"leave-policy": "v1"},
    )
```

Additional proposed operations: `get_question_set`, `list_question_sets`, `replace_question_set(expected_revision=...)`, `get_report`, `list_reports`, และ `snapshot()` สำหรับ capture current manifest โดยไม่ activation

Report ไม่สั่ง activation เอง และ activation ไม่เรียก LLM/report เอง แอปจึงควบคุมค่าใช้จ่ายและจังหวะทำงานได้

## 6. Architecture และ integration boundaries

- **Engine facade:** รับ explicit config และ dispatch ไป document lifecycle, scoped retrieval, question-set persistence และ report orchestration
- **Version store:** ดูแล immutable manifests/source occurrences/current pointers/snapshots และ concurrency preconditions
- **Ingestion:** reuse extraction validation/checkpoints/embeddings จากฐานเดิม โดยไม่เปลี่ยน ready artifacts ที่ snapshots อ้าง
- **Corpus view resolver:** resolve current หรือ explicit input เป็น snapshot manifest ครั้งเดียว
- **Scoped retrieval:** ทั้ง Vector, Graph seeds, triple cache, entity/chunk selection, PPR projection, relation hints และ evidence hydration ใช้ corpus view เดียวกัน
- **Question-set store:** persistence และ immutable revisions ใน workspace
- **Impact runner:** pin set/settings/snapshots แล้วเรียก query facade สองฝั่ง เก็บผลและเรียก semantic comparer

GDS projection/cache keys ต้องรวม corpus view และ artifact/config identities ที่เกี่ยวข้อง การเก็บ old/new documents ในฐานเดียวแล้ว filter เฉพาะ output ไม่ผ่าน requirement

การคำนวณ similarity/top-k ต้องเกิดภายใน eligible view หรือมีกลยุทธ์ที่ให้ผลตาม eligible view ได้จริง ไม่ใช่ global top-k แล้วทิ้งรายการนอก version จนสูญเสีย eligible evidence ทั้งที่ยังมีอยู่

Scoped specificity/observed relation hints ต้องอิง eligible evidence; future version ที่ยังไม่ activate ต้องไม่เปลี่ยน query เก่าผ่าน metadata ร่วม ส่วน shared entities ใช้ได้เมื่อไม่ทำให้ excluded assertions หรือ context เข้ามา

Projection reuse มีขอบเขต memory ที่กำหนดและ evict unused views ได้; historical data เป็น persistent manifests/artifacts จึง rebuild projection ได้ ไม่เก็บ projection ทุก version ถาวร

Sprint นี้ไม่รับประกัน online ingestion พร้อม query แบบไม่มี downtime หาก mutation ทำให้ view ยังไม่พร้อมให้ typed busy/not-ready error แทนผลผสม การ activate หรือ report ต้องใช้ snapshot ที่ ready และป้องกัน concurrent mutation ที่ทำ invariants เสีย วิธี locking และ lease expiry เป็นรายละเอียดของ builder

### Compatibility boundary ที่อนุมัติพร้อม Design

- versioning เป็น workspace capability ที่ explicit; workspace ใหม่จาก CLI ใช้ capability นี้
- configs/workspaces เดิมที่ไม่มี capability ยังคงใช้ legacy APIs และ schema เดิมได้
- versioned operations บน legacy workspace คืน actionable migration-required error โดยไม่เขียน schema/data เพิ่มเงียบ ๆ
- การย้าย anonymous legacy chunks เป็น document versions ไม่อยู่ใน Sprint นี้ เพราะไม่มี source identity ให้เดาแทนผู้ใช้
- `Engine.ingest(list[str])` ยังรองรับ legacy workspaces; บน versioned workspace แนะนำให้ใช้ `ingest_document` และปฏิเสธ anonymous ingest เพื่อไม่สร้างข้อมูลนอก version contract
- query modes/defaults เดิมไม่เปลี่ยนโดยเงียบ ๆ; ตัวอย่างผลิตภัณฑ์และ question-set defaults ใช้ Graph เป็นเส้นทางหลักอย่าง explicit

## 7. Acceptance scenarios

| Scenario | ผลที่ต้องได้ |
| --- | --- |
| นำเข้า v2 แต่ยังไม่ activate | current query ยังค้น corpus view v1; v2 ไม่เปลี่ยน seeds/ranks/hints ของ v1 |
| activate v2 ที่ ready | current pointer และ snapshot receipt ตรงกัน; query ใหม่ใช้ v2 |
| activate version ที่ failed/incomplete | typed error และ current pointer เดิมไม่เปลี่ยน |
| query explicit v1 หลัง activate v2 | evidence และ derivations อยู่ใน view v1 ที่เลือก; เอกสารอื่นใช้ versions ที่ capture ไว้ |
| document/version เดิมแต่เนื้อหาต่าง | conflict; v1 ที่เคย ready ไม่เปลี่ยน |
| ข้อความเหมือนกันสองเอกสาร/versions | content reuse ทำได้ แต่ valid source occurrences ทุกแหล่งยังแยกได้ |
| ชุดคำถามชื่อ hr หลัง restart | อ่านและใช้ชุด/revision เดิมได้ |
| replace ชุด hr แล้วอ่าน report เก่า | report ยังอ้าง revision และคำถามเดิม |
| เหมือนคำตอบ แต่ evidence ต่าง | answer text equivalent และ evidence changed แยกกัน |
| คำตอบเปลี่ยนจาก 10 เป็น 15 วัน | เก็บ before/after answers และ supporting versions พร้อม semantic assessment |
| เปลี่ยนสำนวนแต่ความหมายเดิม | text changed; semantic equivalent หรือ uncertain ตามผล comparer |
| no evidence กลายเป็นมีคำตอบ | แสดง availability transition แม้ไม่มี old citation ให้ตาม |
| query/comparer ล้มเหลวบางข้อ | report partial พร้อม per-item reasons; ไม่จัดเป็น unaffected |
| Report ระหว่างแอปเปลี่ยน current อีกครั้ง | pinned snapshots และ set revision ไม่เปลี่ยนตาม current ใหม่ |
| ชุดเกิน configured execution limit | reject ก่อน LLM calls ไม่เลือกบางข้อเอง |
| read report หลัง Engine restart | report ID, snapshots, settings และ outcomes ที่บันทึกไว้ยังอ่านได้ |

ต้องมี integration test บน disposable Neo4j+APOC+GDS สำหรับ version isolation และ old/new corpus views จริง ส่วน semantic comparer ต้องทดสอบ structured contract และ failure behavior ด้วย deterministic doubles และทำ live pilot แยกที่ระบุ model/settings

## 8. ชุดประเมินเดิมที่ผู้ใช้เลือก

ผู้ใช้เลือก **ชุดทดสอบจาก SemiGraph ที่ทำและทดสอบไว้แล้ว** และยืนยันว่าไม่ต้องตรวจซ้ำ ให้ใช้ corpus, questions, gold evidence, metrics และผลเดิมเป็น baseline สำหรับ Sprint นี้

- ไม่เปลี่ยนชุดประเมินเป็น MuSiQue หรือ public pilot ใหม่
- ไม่ตั้งค่า k, เกณฑ์ improvement หรือ statistical gate ใหม่แทน protocol เดิมโดย AI
- ผลเดิมมีสถานะเป็นผลที่ผู้ใช้ยืนยัน ไม่อ้างว่าได้ rerun หรือพิสูจน์กับ implementation ใหม่แล้วในแชตนี้
- การค้นหา/ตรวจชุดเดิมยุติตามคำสั่งผู้ใช้ ไม่ต้องนำเรื่องเลือก dataset กลับมาถามซ้ำ
- การตรวจพฤติกรรมใหม่ของ Version-aware retrieval และ Answer Impact Report อ้าง acceptance scenarios ในข้อ 7 แยกจาก benchmark เดิม

ยังไม่มี customer SLA หรือ budget เพิ่มเติมที่ผู้ใช้ระบุ จึงไม่สร้างตัวเลข SLA ขึ้นแทน และไม่ใช้ประเด็นนี้เป็น blocker ของการทำ requirements/design

## 9. สิ่งที่ builder ตัดสินใจได้

หลัง domain/public contracts ได้รับการยืนยัน builder เลือกชื่อ internal modules, Neo4j labels/relationship representation, constraint/index layout, occurrence IDs, cache eviction implementation, transaction boundaries, report persistence layout และ test helpers ได้ โดยต้องรักษา invariants ด้าน snapshot scope, artifact immutability, concurrency และ failure visibility

ต้องเปิด design decision ใหม่หากพบว่าจำเป็นต้องเปลี่ยน public behavior, เลิกเก็บประวัติ, เปลี่ยน compatibility boundary หรือเพิ่ม infrastructure/service ภายนอก

## Builder check

Reviewer ตรวจร่างแยกจากผู้เขียนแล้ว พบประเด็นสำคัญสามเรื่อง: acceptance dataset/gold evidence, workload/resource constraints และเกณฑ์ยืนยัน recall improvement

- Dataset ปิดการตัดสินใจแล้ว: ใช้ชุด SemiGraph เดิมและผลที่ผู้ใช้ยืนยัน โดยไม่ตรวจซ้ำตามคำสั่งล่าสุด
- ไม่มี customer SLA/budget จากการสนทนา จึงระบุ resource baseline และ conservative execution เป็นข้อเสนอของ AI ไม่สร้าง SLA ขึ้นแทนผู้ใช้
- เกณฑ์ recall ใช้ protocol เดิมของผู้ใช้ ข้อเสนอ 95% interval และ public pilot จากร่างก่อนหน้าถูกถอน ไม่ถือเป็น requirement ใหม่

## 10. Sources

- [Scope ที่ผู้ใช้ยืนยัน](../../sprint-01-scope.md)
- [Literature review และ primary-source references](../../research/2026-11-16-killer-feature-review.md)
- [Engine](../../../src/graphen_sdk/engine.py), [schema/setup](../../../src/graphen_sdk/database.py), [store](../../../src/graphen_sdk/ingestion/store.py)
- [query facade](../../../src/graphen_sdk/retrieval/query.py), [projection](../../../src/graphen_sdk/retrieval/projection.py), [seeds](../../../src/graphen_sdk/retrieval/seeds.py), [triple cache](../../../src/graphen_sdk/retrieval/triple_cache.py)

Source links ด้านบนใช้ relative paths จากโฟลเดอร์ของเอกสารนี้ การมี design ไม่ได้แปลว่า API หรือ feature เหล่านี้ implement แล้ว
