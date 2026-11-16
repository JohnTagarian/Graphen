# Graphen: Literature Review และข้อเสนอ Killer Feature

วันที่ตรวจแหล่งข้อมูล: 2026-11-16
สถานะ: ผลวิจัยและข้อเสนอของ AI สำหรับหารือ ยังไม่ใช่ scope หรือ design ที่ผู้ใช้เลือก
ฐานโค้ดที่ตรวจ: Graphen commit `9cda9e7` บน `main`

**การตัดสินใจภายหลังในวันเดียวกัน:** ผู้ใช้เลือก GraphRAG SDK บน Neo4j พร้อม Version-aware retrieval และ Answer Impact Report เป็น Sprint 1 โดยให้ Graph recall ที่ดีกว่า Vector เป็นเป้าหมายของ backbone ดู [Sprint 1 scope](../sprint-01-scope.md) สำหรับขอบเขตล่าสุด การจัดอันดับและข้อเสนอใน review ด้านล่างคงไว้เป็นเหตุผลประกอบ ไม่ใช่การอนุมัติ API หรือ implementation design

## 1. ข้อเสนอหลัก

แนะนำให้ทดสอบ proposition นี้กับผู้ใช้เป้าหมาย:

> Graphen เป็น GraphRAG SDK บน Neo4j สำหรับเอกสารองค์กรที่เปลี่ยนเวอร์ชัน ช่วยค้นหลักฐานตามเวอร์ชันและช่วงเวลาที่กำหนด พร้อมรายงานว่าการเปลี่ยนเอกสารทำให้หลักฐานและคำตอบของชุดคำถามที่ติดตามเปลี่ยนอย่างไร

แกน feature คือ **จัดการเวอร์ชันเอกสารและตรวจผลกระทบต่อคำตอบ**: document lifecycle → retrieval ตามเวอร์ชัน/เวลา → evidence diff → ทดสอบคำถามที่ลงทะเบียนซ้ำ

นี่เป็น **สมมติฐานด้านผลิตภัณฑ์ที่มีหลักฐานทางเทคนิครองรับ** ยังไม่มี customer interview หรือหลักฐาน willingness to adopt มายืนยันว่าเป็น killer feature ในตลาดจริง การค้นครั้งนี้ไม่พิสูจน์ว่าไม่มีคู่แข่งทำ workflow เดียวกัน และ temporal/version-aware GraphRAG มีงานเดิมอยู่แล้ว รวมถึง implementation บน Neo4j

เหตุผลที่เลือกเป็นสมมติฐานแรก:

- มีผลลัพธ์ที่ผู้ใช้สังเกตได้: รู้ว่าคำตอบใช้เอกสารฉบับไหน และอะไรเปลี่ยนหลังอัปเดต
- ต่อจาก checkpoint, source chunk assertions และ corpus revision ที่ Graphen มีแล้วได้
- มีงานวิจัยด้าน versioned documents, temporal retrieval, provenance และ dynamic query maintenance รองรับองค์ประกอบของแนวทางนี้
- ทำขอบเขตแรกให้ชัดได้ด้วยเอกสารที่มี document ID, version และวันมีผล ซึ่งผู้เรียก SDK ส่งให้เอง

เหมาะกับผู้ใช้ที่มี SOP, นโยบาย, คู่มือผลิตภัณฑ์ หรือข้อกำหนดหลายฉบับ หาก corpus ของลูกค้าแทบไม่เปลี่ยนและไม่มีคำถามตามเวอร์ชัน คุณค่าของข้อเสนอนี้จะลดลง ต้องตรวจประเด็นนี้กับผู้ใช้เป้าหมายก่อนล็อก scope

## 2. โจทย์และวิธีทบทวน

บริบทที่ผู้ใช้ยืนยัน:

- ผลิตภัณฑ์เป็น SDK ที่องค์กรนำไปพัฒนาต่อบน Neo4j
- ผู้ใช้เตรียมเอกสาร แล้วเรียก extraction และ RAG retrieval
- ปัจจุบันฐานวิธีเป็น HippoRAG 2 ที่นำมา implement บน Neo4j และเพิ่ม Agent
- ต้องการหาความต่างที่มีคุณค่ามากพอจะพัฒนาเป็น software เผยแพร่ให้คนอื่นใช้

วิธีค้น: semantic paper search ผ่าน Firecrawl Research Index, ขยายด้วย citation graph และอ่าน passages ในเนื้อหาของงานที่ใช้ตัดสินใจสำคัญ จากนั้นตรวจเอกสารหรือ repository ของผู้พัฒนาโดยตรง

ขอบเขต: ผลค้น 54 records, 53 paper IDs ที่ไม่ซ้ำกัน คัด 13 งานที่เกี่ยวข้องเข้าตารางด้านล่าง อ่าน passages ในเนื้อหา 10 งาน ส่วน LightRAG, Adaptive-RAG และ Self-RAG ใช้ abstract ประกอบการจัดกลุ่มวิธี พร้อมตรวจ implementation ของ LightRAG แยกต่างหาก ตรวจหน้า official ที่อ่านสำเร็จ 7 หน้า ครอบคลุม 5 ระบบ: Neo4j GraphRAG, HippoRAG, LightRAG, Graphiti และ VersionRAG

นี่เป็น focused literature review ไม่ใช่ systematic review ที่ครอบคลุมงานทั้งหมด ไม่ได้ rerun benchmark ของ paper และไม่ได้ตรวจ implementation ของคู่แข่งทุกไฟล์ งานใหม่ใน arXiv บางงานมีหลักฐานจำกัดอยู่ที่การทดลองของผู้เขียน จึงไม่ใช้แทนหลักฐาน production deployment

## 3. สิ่งที่มีอยู่ใน Graphen

| สิ่งที่ตรวจพบ | ผลต่อการเลือก feature |
| --- | --- |
| `Engine.setup()`, `ingest(list[str])`, `query()` และ CLI จัด workspace | มี core SDK ให้ต่อยอด ไม่ต้องเริ่ม pipeline ใหม่ |
| Free Ontology, evidence quotes และตำแหน่งข้อความใน extraction | มีพื้นฐาน provenance ระดับ assertion/chunk |
| content-derived chunk IDs | ทำซ้ำได้ง่าย แต่ข้อความเหมือนกันจากหลายเอกสารยังแยก source occurrence ไม่ได้จาก input contract |
| checkpoints, `search_ready`, `corpus_revision` และตรวจ revision เปลี่ยนระหว่าง query | มีการควบคุม readiness; revision number ยังไม่ใช่ประวัติเอกสารหรือ snapshot ที่ query ย้อนกลับได้ |
| Vector retrieval และ graph seed → GDS PPR → chunks | นำไปใช้เป็น retrieval kernel ต่อได้ |
| Task-specific Agent และ DeepAgent | มี orchestration อยู่แล้ว; การเพิ่ม Agent อีกชนิดมีต้นทุนและต้องแสดงประโยชน์เพิ่ม |
| citation filtering ตรวจว่า cited ID อยู่ใน evidence ที่คืน | ยังไม่ใช่การยืนยันว่าแต่ละ claim มีหลักฐานสนับสนุนทางความหมาย |
| projection และ triple cache ผูกกับ workspace/revision | ยังไม่มีขอบเขตเวลา เวอร์ชัน หรือ permission ใน retrieval contract |
| finalization refresh metadata และ rebuild GDS projection | การ reuse extraction ไม่ได้แปลว่า maintenance ทั้งกราฟเป็น incremental |

Source ที่ตรวจ: [Engine](../../src/graphen_sdk/engine.py), [ingestion models](../../src/graphen_sdk/ingestion/models.py), [identity](../../src/graphen_sdk/ingestion/identity.py), [store](../../src/graphen_sdk/ingestion/store.py), [finalize](../../src/graphen_sdk/ingestion/finalize.py), [query](../../src/graphen_sdk/retrieval/query.py), [projection](../../src/graphen_sdk/retrieval/projection.py), [triple cache](../../src/graphen_sdk/retrieval/triple_cache.py)

ข้อควรระบุเวลาเทียบกับ paper: Graphen ใช้แนวทาง HippoRAG 2 แต่ไม่ใช่การยืนยันว่าเหมือน paper ทุกส่วน ตัวอย่างเช่น direct graph retrieval ปัจจุบันไม่มี recognition-memory LLM filter แบบใน paper และยังไม่มีขั้นตอนสร้าง semantic synonym edges แบบต้นฉบับ จึงห้ามนำคะแนน HippoRAG 2 มาอ้างเป็นคะแนนของ Graphen

ชุดทดสอบในฐานโค้ดนี้ผ่าน 69 tests บน Python 3.12 ในรอบ audit ก่อนหน้าในแชตเดียวกัน ผลนั้นเป็นหลักฐานของ tests ที่มีอยู่ ยังไม่ยืนยัน clean installation, live LLM/Neo4j หรือ feature ใหม่ในเอกสารนี้

## 4. Literature map

ตัวเลขด้านล่างเป็นผลที่ผู้เขียนรายงานในเงื่อนไขของแต่ละงาน ห้ามนำมาเรียงอันดับข้ามงานโดยไม่ควบคุม corpus, model, retrieval budget และวิธีประเมิน

| งาน | วิธีหรือข้อค้นพบที่เกี่ยวข้อง | นัยต่อ Graphen และขอบเขตหลักฐาน |
| --- | --- | --- |
| [HippoRAG 2 — From RAG to Memory (2025)](https://arxiv.org/abs/2502.14802) | OpenIE triples, phrase/passage graph, query-to-triple/passage linking, LLM recognition filtering และ PPR | เป็นฐาน retrieval ที่ชัดเจนอยู่แล้ว การย้าย database backend ต้องแสดงคุณค่าจากการใช้งานหรือผลวัดเพิ่ม อ่านเนื้อหา |
| [LightRAG (2024; implementation ตรวจปัจจุบัน)](https://arxiv.org/abs/2410.05779) | dual-level graph/vector retrieval และ incremental updates | graph+vector และ incremental insert มี prior art; implementation มี Neo4j และ selective document deletion ด้วย อ่าน abstract และ official repo |
| [Adaptive-RAG (2024)](https://arxiv.org/abs/2403.14403) | classifier เลือก no retrieval, single-step หรือ iterative retrieval ตามความซับซ้อน | adaptive routing มีฐานวิจัยแล้ว; Graphen อาจใช้เป็น feature สนับสนุนเรื่องต้นทุน ต้องประเมินบนข้อมูลเป้าหมาย อ่าน abstract |
| [Self-RAG (2023)](https://arxiv.org/abs/2310.11511) | ฝึกโมเดลให้ retrieve/generate/critique ด้วย reflection tokens | retrieval พร้อม self-reflection มี prior art และวิธีนี้ไม่เท่ากับเพิ่ม prompt reflection ให้ Agent ทั่วไป อ่าน abstract |
| [Beyond Static Retrieval / BDTR (2025)](https://arxiv.org/abs/2509.25530) | iterative GraphRAG ช่วยบาง multi-hop queries แต่ naive expansion เพิ่ม noise และ bridge evidence อาจยังไม่อยู่ต้นอันดับ | ต้องวัดคุณภาพหลักฐานและบริบทสุดท้าย ไม่ใช้จำนวนรอบ Agent เป็นตัวแทนความสามารถ อ่านเนื้อหา |
| [Zep / Graphiti (2025)](https://arxiv.org/abs/2501.13956) | bitemporal facts, temporal extraction, invalidation และ historical memory | temporal graph กับ contradiction handling มีทั้ง paper และ framework แล้ว; evaluation เน้น agent/conversation memory ไม่ใช่ policy-document QA ของลูกค้า Graphen อ่านเนื้อหา |
| [VersionRAG (2025)](https://arxiv.org/abs/2510.08109) | Document → Version → Content/Change graph, intent routing และ version filtering | VersionQA มี 100 คำถามจาก 34 technical-document files; รายงาน accuracy 90% เทียบ naive RAG 58% และ baseline GraphRAG 64% ใน setup ของงาน baseline GraphRAG ใช้ Neo4j HybridCypherRetriever ไม่ใช่ HippoRAG 2 ผลไม่ใช่หลักฐานทั่วไปว่า GraphRAG ทุกแบบได้ 64% อ่านเนื้อหา |
| [TG-RAG — RAG Meets Temporal Graphs (2025)](https://arxiv.org/abs/2510.13590) | timestamped facts, hierarchical temporal summaries และ incremental updates เฉพาะ time nodes/ancestors ที่เกี่ยวข้อง | รองรับการวัดทั้ง temporal QA, update cost และความเสถียรของคำถามเก่า ECT-QA ใช้ earnings-call transcripts การย้ายผลไปยัง SOP ต้องทดสอบใหม่ อ่านเนื้อหา |
| [HUKA — How and Why Is an Answer (Still) Correct? (2020)](https://arxiv.org/abs/2007.14864) | ดูแล how-provenance ของผล standing conjunctive SPARQL queries เมื่อ facts ถูกเพิ่มหรือลบ | เป็นฐานแนวคิดเรื่อง dependency และ tracked-query maintenance; ไม่ใช่ proof ว่า LLM answers หรือ PPR rankings จะ update ได้ด้วยวิธีเดียวกัน อ่านเนื้อหา |
| [PAGE-RAG (2026)](https://arxiv.org/abs/2608.29753) | ใช้ query-local graph เลือก support-bearing evidence ภายใต้งบ reader เท่ากัน แยก connectivity ออกจาก support | มีที่ว่างให้ทำ evidence selection ที่ตรวจได้ แต่ path ที่เชื่อมกันไม่ได้พิสูจน์ว่าข้อความสนับสนุนคำตอบ งานแยก support F1 กับ answer F1 และเตือนเรื่องการเทียบ output granularity อ่านเนื้อหา |
| [GraphRAGProv (2026)](https://arxiv.org/abs/2610.37237) | source-grounded statement occurrences, SPARQL answers และ how-provenance ย้อนกลับถึง text spans | auditability ต้องตรวจได้ทั้ง extraction และการประกอบผล query; demo ตรวจ 400 cases จากสอง multi-hop benchmarks การมี derivation ยังไม่ยืนยัน semantic correctness ของ extraction และระบบนี้ใช้ RDF/SPARQL ไม่ใช่ PPR อ่านเนื้อหา |
| [Lightfoot (2026)](https://arxiv.org/abs/2611.11010) | per-passage provenance ที่ออกแบบให้ลบ source แล้วได้ derived graph เท่ากับ rebuild จากข้อมูลที่เหลือ | ทดสอบลบ 10% จาก MuSiQue 11,402 passages แล้ว fingerprints ของ derived tables ตรงกับ fresh build จาก cached extractions; results เทียบ HippoRAG 2 มีทั้งดีขึ้นและแย่ลงตาม dataset ห้ามอ้างชนะทุก benchmark อ่านเนื้อหา |
| [Retrieval Pivot Attacks in Hybrid RAG (2026)](https://arxiv.org/abs/2602.08668) | seed ที่มีสิทธิ์เข้าถึงอาจพา graph expansion ไปยังข้อมูลที่ไม่มีสิทธิ์ ผ่าน entity ที่ใช้ร่วมกัน | authorization ต้องครอบคลุม transition และ expanded context; งานทดลอง BFS บน chunk–entity topology ไม่ใช่การพิสูจน์ความปลอดภัยของ GDS PPR ทุกแบบ อ่านเนื้อหา |

ข้อสรุปจาก literature:

1. ความสามารถ graph/vector, Agent, self-reflection, temporal memory และ incremental updates มี prior art ชัดเจนแล้ว
2. ปัญหาที่น่าสนใจสำหรับ SDK องค์กรอยู่ที่การทำข้อมูลที่เปลี่ยนให้ตรวจสอบได้: source identity, เวอร์ชันที่ถูกต้อง, การถอนข้อมูล, หลักฐานที่ยังใช้ได้ และการตรวจผลลัพธ์หลังอัปเดต
3. งาน benchmark หลายชิ้นยังเป็น public QA หรือ agent memory จึงยังต้องสร้าง evaluation ที่ตรงกับเอกสารและขอบเขตการใช้งานของลูกค้า
4. Literature ช่วยประเมิน feasibility และข้อจำกัด ส่วน adoption ต้องตรวจจากผู้ใช้เป้าหมายแยกกัน

## 5. ตรวจความสามารถที่มีในระบบอื่นแล้ว

| ระบบและ primary source | ความสามารถที่ยืนยันจาก source | ผลต่อ proposition |
| --- | --- | --- |
| [Neo4j GraphRAG: retrievers](https://neo4j.com/docs/neo4j-graphrag-python/current/user_guide_rag.html) และ [KG builder](https://neo4j.com/docs/neo4j-graphrag-python/current/user_guide_kg_builder.html) | Vector/Hybrid, Cypher expansion, ToolsRetriever ที่ใช้ LLM เลือก tools, Text2Cypher, graph building, schema modes รวม FREE และ entity resolution | คำว่า SDK บน Neo4j ที่ extract/retrieve ได้ทับซ้อนกับ first-party toolkit โดยตรง |
| [HippoRAG official repository](https://github.com/OSU-NLP-Group/HippoRAG) | README ของ MCP tools รองรับ index inputs ที่มี `text`, `source_id`, `metadata`, การ skip passages ที่มีแล้ว และ delete ตาม source ID/exact text | source metadata และ delete เป็นช่องว่างใน Graphen ปัจจุบัน แต่ไม่ใช่ feature ที่ไม่มีใน upstream ปัจจุบัน |
| [LightRAG official repository](https://github.com/HKUDS/LightRAG) | Neo4j storage, incremental updates, selective deletion ที่ rebuild affected entities/relations โดยใช้ cache และ citations | Neo4j + incremental updates + citations เพียงสามข้อนี้ยังไม่แสดงความต่างชัดเจน หน้า README ปัจจุบันแนะนำ REST server สำหรับ project integration ส่วน SDK เน้น embedded/research |
| [Graphiti official repository](https://github.com/getzep/graphiti) | temporal facts, episodes/provenance, incremental graph construction, historical queries และ Neo4j เป็น backend หนึ่ง | temporal GraphRAG บน Neo4j มี implementation อยู่แล้ว; library ผู้เรียกต้องจัด authentication/authorization/operations เอง ไม่ถือว่า `group_id` เป็นระบบสิทธิ์ที่ครบถ้วน |
| [VersionRAG official repository](https://github.com/danielhuwiler/versionrag) | prototype สำหรับ versioned documents และมี Neo4j/Neo4j Aura configuration | แม้แต่ version-aware document RAG บน Neo4j ก็มี prior implementation; ผู้เขียนระบุเองว่าเป็น academic prototype ไม่ optimized สำหรับ production |

ตารางนี้แสดงการทับซ้อนที่พบ ไม่ใช่การรับรองคุณภาพหรือ security ของผลิตภัณฑ์อื่น และการไม่พบ feature ในหน้าที่ตรวจไม่ใช่หลักฐานว่าไม่มี feature นั้นในทุก edition หรือ branch

## 6. ทางเลือกที่ควรพิจารณา

### A. เวอร์ชันเอกสารและผลกระทบต่อคำตอบ — แนะนำให้ทดสอบก่อน

**คำสัญญา:** ผู้เรียก SDK ส่งเอกสารฉบับใหม่เข้ามา ระบบบอกว่าอะไรเปลี่ยน ค้นตามเวอร์ชันที่ต้องการได้ และรันทดสอบคำถามที่ติดตามเพื่อรายงานหลักฐาน/คำตอบก่อนและหลัง

ตัวอย่างสมมติ: นโยบายจัดซื้อ v1 ให้ผู้จัดการอนุมัติ PO ไม่เกิน 100,000 บาท และให้ผู้อำนวยการอนุมัติวงเงินที่สูงกว่า ส่วน v2 เปลี่ยนเส้นแบ่งเป็น 50,000 บาท โดยมีผล 1 พฤศจิกายน แม้จะ upload ตั้งแต่ 20 ตุลาคม

- ถาม ณ 25 ตุลาคมว่า PO 80,000 บาทใครอนุมัติ: ใช้ v1 และตอบผู้จัดการ
- ถาม ณ 16 พฤศจิกายน: ใช้ v2 และตอบผู้อำนวยการ
- รายงาน update แสดง evidence เดิม/ใหม่ เวอร์ชัน และว่าคำตอบของคำถามที่ลงทะเบียนนี้เปลี่ยน
- ถ้าเอกสารใหม่ไม่ระบุผู้มีอำนาจแทนอย่างเพียงพอ ต้องรายงานหลักฐานไม่พอ ไม่อนุมานตำแหน่งจากวงเงินเพียงอย่างเดียว

ความต่างที่เสนอให้ทดสอบคือ workflow ที่รวม lifecycle ของ source กับผลต่อ evidence และ tracked answers ใน SDK เดียว ไม่อ้าง novelty ของ temporal graph algorithm

**ต้นทุนและความเสี่ยง:** ต้องเปลี่ยน input contract, เก็บ source occurrences, ระบุ effective time และจัด projection/cache ให้ตรง corpus view; การประเมินคำตอบซ้ำมีค่า LLM และ latency การตรวจ semantic diff หรือข้อขัดแย้งยังผิดได้

### B. Evidence API ที่บอกเหตุผลว่าคำตอบรองรับด้วยอะไร

**คำสัญญา:** คืนหลักฐานเป็นชุดที่ตรวจต่อได้ มี claim, source/quote, version, ความเชื่อมโยงที่ใช้ และจุดที่ยังขาดหลักฐาน พร้อมสถานะที่ caller นำไปจัดการต่อได้

ตัวอย่างสมมติ: ถามว่า supplier ของ Pump P7 ผ่านข้อกำหนดวัสดุหรือไม่ ระบบพบคู่มือที่ระบุวัสดุของ P7 แต่ไม่พบเอกสารเชื่อม supplier รายนั้นกับวัสดุที่ผ่านเกณฑ์ จึงคืนข้อมูลที่มีและระบุขั้นที่ขาด ไม่ให้คำตอบว่า “ผ่าน” จากการที่ entities เชื่อมกันอย่างเดียว

ต่อจาก evidence spans และ Agent assessment ที่มีได้ใกล้ที่สุด จุดขายที่ต้องพิสูจน์คือ developer นำไปตรวจและจัดการ partial/unsupported answers ได้ง่ายขึ้น และคุณภาพ evidence ดีขึ้นภายใต้งบที่เท่ากัน

**ต้นทุนและความเสี่ยง:** claim verification และ abstention calibration ต้องมีชุดประเมิน การใช้ LLM ตรวจ LLM ไม่สร้าง formal guarantee; การมี quote ตรง source ไม่แปลว่า claim เป็นจริงหรือ quote รองรับ claim เสมอ และ PPR scores ไม่ใช่ reasoning proof

### C. Retrieval ที่บังคับสิทธิ์ตลอด graph search

**คำสัญญา:** caller ส่ง trusted access scope; vector seeds, graph expansion/PPR corpus view, evidence hydration, caches และ traces เคารพสิทธิ์นั้น

ตัวอย่างสมมติ: พนักงานฝ่ายผลิตอ่านคู่มือเครื่อง P7 ได้ แต่ไม่มีสิทธิ์อ่านราคาซื้อในเอกสารฝ่ายจัดซื้อ แม้สองชุดจะกล่าวถึง Pump P7 และ supplier เดียวกัน การค้นผ่าน entity เดียวกันต้องไม่ส่งข้อความราคาออกมาใน evidence หรือ trace

มีคุณค่าสูงสำหรับผู้ใช้ที่ต้องรวมเอกสารหลายฝ่ายอยู่ในระบบเดียว และเป็น SDK responsibility ที่กำหนด contract ได้ แต่ต้องมีผู้ใช้กลุ่มนี้จริงจึงคุ้มกับการลงทุนตั้งแต่รุ่นแรก

**ต้นทุนและความเสี่ยง:** ภาระ assurance สูง; output filtering อย่างเดียวไม่ครอบคลุม graph influence, caches และ diagnostic channels การกรอง graph view อาจเพิ่มจำนวน projection และ memory ส่วน SDK ไม่สามารถเป็น security boundary ให้ process ที่มีสิทธิ์ DB เต็มและตั้งใจ bypass SDK ได้ แอปเจ้าของระบบยังต้องรับผิดชอบ identity และ credential isolation

### การเปรียบเทียบเชิงตัดสินใจ

| แกน | A: Version + answer impact | B: Evidence API | C: Access-scoped retrieval |
| --- | --- | --- | --- |
| ผู้ใช้ที่ได้ประโยชน์ชัด | ทีมที่มีเอกสารหลายฉบับและอัปเดตบ่อย | ทีมที่ต้องตรวจคำตอบและจัดการหลักฐานไม่ครบ | ทีมที่มีสิทธิ์ข้อมูลต่างกันและใช้ corpus ร่วมกัน |
| ตัวอย่าง demo | เปลี่ยน policy แล้วเห็น tracked answer และ source เปลี่ยน | คำถามหลายขั้นได้หลักฐานครบหรือรู้ว่าขาดขั้นไหน | คำถามเดียวกันให้ evidence ต่างกันตามสิทธิ์ |
| สิ่งเดิมที่ใช้ต่อได้ | checkpoints, revision, chunk provenance | evidence spans, query result, Agent assessment | dedicated workspace เป็นจุดเริ่ม แต่ยังไม่มี policy view |
| ภาระเพิ่มหลัก | source/version semantics และ evaluation หลัง update | semantic verification และ calibration | policy enforcement และ isolation testing |
| การแข่งขันที่พบ | VersionRAG, Graphiti, LightRAG ด้าน lifecycle | GraphRAGProv, PAGE-RAG และระบบที่มี citations | งาน policy-aware RAG และ platform access control |
| คำแนะนำ | ทดสอบ proposition ก่อนสำหรับองค์กรที่เอกสารเปลี่ยน | ทางเลือกที่ใกล้ฐานโค้ดที่สุด หากผู้ใช้เน้นความตรวจสอบได้ | เลือกเป็นแกนเมื่อยืนยัน requirement เรื่องสิทธิ์ร่วมกัน |

Adaptive retrieval ภายใต้งบต้นทุนเหมาะเป็นความสามารถสนับสนุนหลังเลือกแกนสินค้า: เช่นใช้ vector สำหรับคำถามตรงและเพิ่ม graph/Agent เมื่อจำเป็น งาน Adaptive-RAG และ BDTR ทำให้เห็นทั้งคุณค่าและข้อจำกัด แต่ต้องพิสูจน์ผลเพิ่มจากตัวเลือกที่มีอยู่ในตลาด

## 7. ขอบเขตเล็กที่สุดที่เสนอให้ใช้ทดสอบ A

รายการนี้เป็นข้อเสนอเพื่อ refine ต่อ ยังไม่มี API หรือ schema ที่อนุมัติ

1. **Source identity และ version:** รับ chunks พร้อม document ID, version ID และ source reference ที่ caller กำหนด รองรับข้อความเดียวกันจากหลาย source occurrences แยกกัน
2. **เวลาและการมีผล:** แยกเวลานำเข้าออกจากช่วงเวลาที่เอกสารมีผล ผู้เรียกกำหนด metadata เองในรุ่นแรก การมีเอกสารใหม่กว่าไม่ได้แปลว่ามีอำนาจใช้แทนฉบับเก่าเสมอ
3. **การเปลี่ยนข้อมูลและ retrieval:** เพิ่ม/แทนที่/retire เอกสารภายใต้ scope ที่ชัดเจน และ query เวอร์ชันหรือเวลาที่ระบุได้ คืน source version และข้อความหลักฐานทุกครั้ง
4. **Tracked-question regression:** caller ลงทะเบียนชุดคำถามสำคัญ เก็บผลก่อนอัปเดต แล้วรันคำถามชุดนั้นบน revision ใหม่เพื่อเทียบ evidence และคำตอบ พร้อมค่าทรัพยากรที่ใช้

เริ่มจาก source scope เดียวและคำถามที่ลงทะเบียนไว้ แยก semantic contradiction resolution อัตโนมัติ, permission model หลายฝ่าย, connectors, parser/UI และ autonomous actions เป็นงานที่ต้องตัดสินใจเพิ่มเติม

## 8. ประเด็นที่ต้องคุมก่อนสัญญาผลลัพธ์

- **Corpus revision ไม่เท่ากับ document version หรือ valid time.** ต้องนิยามว่า query อ้าง “ฉบับที่มีผลในวันนั้น” หรือ “ข้อมูลที่ระบบรับรู้ในวันนั้น” หากต้องการทั้งสองมุมจึงใช้ bitemporal contract
- **ใหม่กว่าไม่เท่ากับถูกต้องกว่า.** Draft, เอกสารคนละฝ่าย และ policy ที่ยังไม่มีผลต้องไม่ overwrite อำนาจของ source เดิมด้วย timestamp อย่างเดียว
- **Retire ไม่เท่ากับ purge.** การเก็บฉบับเก่าเพื่อ historical QA กับการลบ source ทุก artifact เป็นคนละ operation ต้องกำหนดให้ชัด รวมถึง checkpoints, caches, exports และประวัติที่ระบบเป็นเจ้าของ
- **Shared evidence ต้องเก็บได้ถูกต้อง.** ถอน source A แล้ว fact ที่มี source B รองรับอยู่ต้องยังคงมี support B; ข้อความเหมือนกันไม่ได้หมายถึง provenance เดียวกัน
- **กรอง scope ต้องสอดคล้องทั้ง pipeline.** การตัด chunks ผิดเวอร์ชันเฉพาะตอนคืนผลยังปล่อยให้ old facts มีอิทธิพลต่อ seeds, graph ranks หรือ hints ได้ ต้องออกแบบ semantics ของ corpus view ที่ใช้ค้น
- **PPR ไม่ใช่ proof path.** ค่า probability mass อาจมาจากหลายเส้นทาง ห้ามวาดเส้นเดียวแล้วอ้างว่าเป็นเหตุผลที่ algorithm คำนวณคำตอบ
- **Cited-source dependency อย่างเดียวหา impact ไม่ครบ.** เอกสารใหม่อาจเพิ่มคำตอบที่ไม่เคยถูก retrieve หรือ cite มาก่อน และการเปลี่ยนกราฟอาจทำให้ PPR rankings เปลี่ยนไกลกว่าบริเวณที่แก้
- **ขอบเขตแรกที่ตรวจได้คือ rerun คำถามที่ลงทะเบียนทุกข้อ.** การใช้ graph dependencies เลือกเฉพาะ candidate questions เป็น optimization ภายหลัง ต้องวัด false negatives และมี fallback; ไม่ควรอ้างว่าสามารถบอกคำถามหรือคำตอบในอนาคตทั้งหมดที่ได้รับผลกระทบ
- **Model/config changes เป็นอีกเหตุให้ผลเปลี่ยน.** การเทียบก่อน/หลังต้องตรึง embedding, LLM, prompt และ retrieval settings พร้อมรายงาน revision เพื่อแยกผลจากเอกสารกับผลจาก pipeline
- **Zero LLM calls ไม่เท่ากับ zero compute.** PPR, embedding encoding และ local rerankers ยังใช้ทรัพยากร; ต้องวัด query กับ maintenance แยกกัน

## 9. วิธีพิสูจน์ว่าควรลงทุนพัฒนา

### ข้อมูลทดลองและ baselines

เตรียม corpus เอกสารสาธารณะหรือเอกสารสมมติที่มีหลายเวอร์ชัน พร้อม gold source, effective interval และคำตอบ ให้มีกรณี:

- คำถามฉบับปัจจุบัน, ฉบับย้อนหลัง และการเปรียบเทียบก่อน/หลัง
- เอกสาร upload ก่อน effective date, draft ที่ยังใช้ไม่ได้ และ metadata ที่ขาด
- ข้อความเดียวกันหลายแหล่ง และ fact ที่ยังมีอีก source รองรับหลังถอน source หนึ่ง
- ข้อมูลใหม่ที่ทำให้คำถามเดิมมีคำตอบเป็นครั้งแรก
- bridge evidence ที่เปลี่ยนเวอร์ชันหรือถูกถอน และกรณีหลักฐานไม่พอ
- คำถามไม่เกี่ยวกับการเปลี่ยนแปลง เพื่อวัด regression และต้นทุนส่วนเกิน

เปรียบเทียบอย่างน้อยกับ current Graphen และ vector RAG ที่มี document/version/effective-date filters อย่างถูกต้อง รวม baseline จาก first-party Neo4j retriever ตามสมควร ถ้างานส่วนใหญ่แก้ด้วย metadata filtering และ document diff ธรรมดาแล้วได้ผลเท่ากัน ต้องทบทวนว่ากราฟให้คุณค่าเพิ่มในส่วนใด

VersionRAG/VersionQA เป็น external reference ที่เหมาะกับ versioned-document QA ส่วน TG-RAG/ECT-QA ใช้ศึกษาวิธีวัด temporal updates แต่อย่านำ dataset คนละโจทย์มารวมเป็นคะแนนเดียว

### สิ่งที่ต้องวัดแยกกัน

| มิติ | หลักฐานที่ต้องเก็บ |
| --- | --- |
| Retrieval correctness | gold support recall/precision และ wrong-version evidence rate |
| เวลา/อำนาจของ source | สัดส่วนคำตอบที่ใช้ source และ effective interval ถูกต้อง; แยกกรณี ambiguous/unknown |
| Semantic grounding | claim support และ abstention behavior ประเมินด้วย labels/การตรวจมนุษย์ โดยไม่ใช้ citation format แทน entailment |
| Change report | evidence diff ถูกต้อง และ answer-change classification เทียบ gold ภายใน tracked question set |
| Source withdrawal | source เก่าหายจาก view ที่กำหนด, shared support ยังอยู่, และผลหลังถอนเทียบ fresh rebuild จาก surviving extractions ตาม invariant ที่เลือก |
| Maintenance | extraction calls/tokens, re-embedding, DB writes, projection refresh time, peak memory และเวลา search กลับมาพร้อม |
| Query | latency รวมและ p95, LLM calls/tokens และคุณภาพภายใต้งบ reader เท่ากัน |
| Developer adoption | ผู้ใช้ภายนอกติดตั้งและทำ add → query → update → inspect changes สำเร็จได้โดยไม่แก้ internals |

ยังไม่กำหนด accuracy, latency หรือ cost SLA เป็นตัวเลขใน review นี้ ต้องรู้ workload และข้อจำกัดของกลุ่มผู้ใช้ก่อน

## 10. จุดที่ต้องเรียนรู้จากผู้ใช้ต่อ

หลังเลือกทิศทาง ควรใช้ตัวอย่างเอกสารจริงที่เปิดเผยได้ของผู้ใช้เป้าหมายตรวจว่า:

- เอกสารมีหลายเวอร์ชันและมีผลต่างช่วงเวลาจริงหรือไม่ ใครเป็นผู้กำหนดฉบับที่ใช้ได้
- ปัญหาหนักที่สุดคือเลือกฉบับผิด, อัปเดตแพง, ตรวจหลักฐานยาก หรือข้อมูลข้ามสิทธิ์
- ทีมมีคำถามสำคัญที่ต้องติดตามหลังอัปเดตหรือยอมจัดเตรียมชุดนี้หรือไม่
- เหตุใดจึงเลือก Graphen แทน vector+filters, Neo4j GraphRAG, Graphiti หรือ VersionRAG prototype

การตัดสินใจที่ต้องการถัดไปคือเลือก A, B หรือ C เป็นแกน แล้วจึงทำ requirements, acceptance criteria และ design ทางเลือกของแกนนั้นตาม Superpowers brainstorming workflow
