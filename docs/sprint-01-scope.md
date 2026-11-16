# Graphen — Sprint 1 Scope

วันที่: 2026-11-16
สถานะ: Tasks 1–9 พร้อม whole-branch review/fixes ผ่าน 147 tests ไม่มี skips และรวมกลับ `main` ในโฟลเดอร์ Graphen หลักแล้ววันที่ 2026-11-17 ดู [ผล validation](sprint-01-validation.md) ยังไม่ push/publish

## Product proposition

Graphen เป็น GraphRAG SDK บน Neo4j ที่องค์กรนำไปพัฒนาแอปพลิเคชันต่อได้ ครอบคลุม extraction และ retrieval จากเอกสารที่ผู้เรียกเตรียมไว้ พร้อม Version-aware retrieval และ Answer Impact Report

Graph retrieval เป็น backbone ของผลิตภัณฑ์ โดยมีเป้าหมายให้ retrieval recall ดีกว่า Vector RAG baseline ภายใต้เงื่อนไขการประเมินเดียวกัน

เอกสารส่วน refinement ด้านล่างเก็บที่มาของ scope เดิม ส่วนพฤติกรรมที่ implement และ API ปัจจุบันอธิบายใน [README](../README.md) งานนี้ใช้ผล SemiGraph เดิมตามที่ผู้ใช้ยืนยัน ไม่รัน benchmark ซ้ำและไม่อ้างคะแนนใหม่ของ Graphen

## ขอบเขตที่ผู้ใช้ยืนยัน

| ส่วน | ขอบเขต |
| --- | --- |
| รูปแบบผลิตภัณฑ์ | SDK สำหรับองค์กรนำไปพัฒนาต่อ |
| Database backbone | Neo4j |
| Core workflow | ผู้ใช้เตรียมเอกสาร แล้วเรียก extraction และ RAG retrieval ผ่าน SDK |
| Retrieval backbone | GraphRAG โดยมุ่งให้ recall ดีกว่า Vector retrieval ปกติ |
| Feature 1 | Version-aware retrieval |
| Feature 2 | Answer Impact Report |

ฐานเดิมมี Python Engine, workspace/database setup, Free Ontology extraction, embeddings, Vector/Graph retrieval และ Agent modes อยู่แล้ว Sprint นี้ต่อยอดฐานเดิม โดยไม่เพิ่ม Agent ชนิดใหม่เป็นเป้าหมาย

## Version-aware retrieval — แนวทาง A ที่ผู้ใช้เลือก

ความสามารถที่ต้องทำให้เป็น requirement ที่ตรวจได้:

- ระบุได้ว่า chunks และหลักฐานมาจากเอกสารใดและเวอร์ชันใด
- ค้นภายใต้ version scope ที่ caller กำหนดได้ และคืน version ของหลักฐานให้ตรวจสอบต่อได้
- เมื่อมีเอกสารฉบับใหม่ ต้องมีความหมายที่ชัดเจนว่าการค้นจะเลือกฉบับใด และการค้นฉบับเก่าทำอย่างไร
- แยก version ของเอกสารออกจากเลข `corpus_revision` ของ pipeline

ผู้ใช้เลือกแนวทาง A ในแชต: แอปกำหนดฉบับปัจจุบันของแต่ละเอกสารเอง โดยมีพฤติกรรมที่เสนอและใช้เป็นฐาน refinement ต่อดังนี้:

- การนำเข้า version ใหม่กับการเลือกให้เป็นฉบับปัจจุบันเป็นคนละขั้นตอน
- การนำเข้า v2 เพียงอย่างเดียวยังไม่เปลี่ยนฉบับปัจจุบันจาก v1
- ค้นโดยไม่ระบุ version ใช้ฉบับปัจจุบันของแต่ละเอกสาร
- ค้นโดยเจาะจง version ใช้ฉบับที่ caller เลือก และคืน source/version ของหลักฐาน
- การเปลี่ยนฉบับปัจจุบันเกิดจากคำสั่งของแอป ไม่ได้ใช้การเรียงชื่อ version หรือวันนำเข้าเพื่อตัดสินแทน
- แอปเรียก Impact Report แยกต่างหากเพื่อเปรียบเทียบผลจากการเปลี่ยน version; ยังไม่มี automatic report หรือ notification ที่อนุมัติ

ตัวอย่างสมมติ: นำเข้านโยบายจัดซื้อ v2 ขณะ v1 เป็นฉบับปัจจุบัน การค้นปกติยังใช้ v1 จนกว่าแอปจะสั่งเปลี่ยนเป็น v2 หลังจากนั้นการค้นปกติใช้ v2 และยังเจาะจงค้น v1 ได้

Sprint นี้ไม่ใช้วันมีผลเพื่อเลือก version อัตโนมัติ และยังไม่เพิ่ม bitemporal model หรือ temporal reasoning เต็มรูปแบบ รายละเอียด API, corpus snapshots และการปฏิเสธ failed versions กำหนดใน Design ที่อนุมัติแล้ว

## Answer Impact Report — ความหมายที่คุยกันไว้

เมื่ออัปเดตเอกสาร ให้ตรวจว่าหลักฐานและคำตอบของชุดคำถามที่ติดตามเปลี่ยนอย่างไร โดยขอบเขตตั้งต้นจากการสนทนาคือ:

- ทีมพัฒนาแอปส่งชุดคำถามให้ SDK; เจ้าของงานช่วยเลือกคำถามสำคัญและเพิ่มจากประวัติการใช้งานหรือกรณีที่เคยผิดได้
- รายงานครอบคลุมชุดคำถามที่ส่งมาตรวจ ไม่อ้างว่าพบทุกคำถามที่เป็นไปได้
- แสดงผลก่อนและหลัง พร้อม source/version ของหลักฐานที่ใช้
- การเปลี่ยนข้อความคำตอบ การเปลี่ยนหลักฐาน และการเปลี่ยนสาระคำตอบต้องแยกกัน
- ความล้มเหลวในการค้นหรือเรียก LLM ต้องไม่ถูกแสดงเป็นผลว่าไม่มีผลกระทบ
- SDK คืนรายงานให้แอปนำไปใช้ต่อ; การส่ง notification และการแก้ไขหน้าบทสนทนาเป็นหน้าที่ของแอป
- คำตอบที่บันทึกไว้ก่อนหน้าเป็นประวัติของการรันนั้น การประเมินหลังอัปเดตสร้างผลใหม่เพื่อเปรียบเทียบ

ผู้ใช้เลือกแบบ 2 ในแชต: **SDK เก็บชุดคำถามถาวร** ทีมพัฒนาลงทะเบียนชุดคำถามพร้อมชื่อ/ID ครั้งแรก แล้วเรียกรายงานด้วยชื่อ/ID ชุดนั้นได้ภายหลัง รวมถึงหลังปิดแล้วเปิด Engine ใหม่

การเก็บ question sets ใน Neo4j, immutable revisions, snapshot-based reports และวิธีเปรียบเทียบ semantic answer อยู่ใน Design ที่ผู้ใช้อนุมัติแล้ว รายละเอียด source layout และลำดับงานจะอยู่ใน implementation plan

## Recall ของ Graph backbone

คำกล่าวว่า Graph recall ดีกว่า Vector เป็นเป้าหมายของผลิตภัณฑ์และข้อที่ต้องวัดกับ implementation ของ Graphen เอง:

- เปรียบเทียบกับ Vector baseline บน corpus, questions, gold evidence และ version scope เดียวกัน
- ใช้ embedding model และ final evidence budget `k` เดียวกัน
- การทดสอบ backbone หลักใช้ `agent="none"`, `output="chunks"` เพื่อแยกผลของ retrieval ออกจากการวางแผนและเลือกหลักฐานของ Agent
- กำหนด `Recall@k` และหน่วย gold evidence ให้ชัดก่อนรัน รวมถึงกรณี source text เหมือนกันแต่คนละ version
- รายงานผลรวมและผลแยกประเภทคำถาม พร้อม latency และทรัพยากรที่ใช้
- ผู้ใช้เลือกใช้ชุดทดสอบและเกณฑ์วัดเดิมจาก SemiGraph และยืนยันว่าทดสอบแล้ว ให้ใช้ผลเดิมเป็น baseline โดยไม่ย้อนตรวจหรือรันทดสอบเดิมในขั้น requirements นี้
- ไม่เปลี่ยนเป็น MuSiQue หรือสร้าง pilot 100 ข้อใหม่ และไม่เพิ่ม improvement threshold/statistical gate ใหม่แทนเกณฑ์เดิมโดยไม่มีการตกลง
- ถ้าผลไม่ดีกว่า baseline ตามเกณฑ์ที่ตกลง ต้องรายงานตามผล ไม่อ้างคะแนนของ HippoRAG 2 หรือ SemiGraph แทน

## เกณฑ์รับงานที่เสนอให้ refine

เกณฑ์ต่อไปนี้เป็นร่างจาก AI เพื่อทำ requirements ต่อ ไม่ใช่ acceptance thresholds ที่ผู้ใช้ยืนยันแล้ว

1. ตัวอย่างการใช้งานภายนอก SDK ทำ extraction → retrieval → เพิ่ม document version → query ภายใต้ version ที่กำหนด → ขอ impact report ได้
2. Versioned queries คืนหลักฐานจาก version scope ที่เลือก พร้อม source/version ที่ถูกต้อง รวมกรณีหลายแหล่งมีข้อความเดียวกัน
3. การอัปเดตที่ล้มเหลวและ corpus ที่ไม่พร้อมไม่ถูกนำเสนอเป็นผล query/report ที่สำเร็จ
4. Impact report แสดงคำถามที่ตรวจ ผลก่อน/หลัง และหลักฐาน พร้อมแยก no evidence, error และสถานะที่ยังตัดสิน semantic change ไม่ได้
5. มีการทดลองเปรียบเทียบ Graph กับ Vector ตาม protocol ที่ตกลง พร้อมผลจริงและข้อจำกัด
6. มีตัวอย่าง SDK และเอกสารสำหรับทีมภายนอกนำไปพัฒนาต่อ โดย API และ dependency ที่ใช้ทดสอบระบุชัด

## ขอบเขตที่ไม่เพิ่มใน Sprint นี้

- Evidence verification API เป็น product track แยก
- ระบบสิทธิ์ระดับเอกสาร/ผู้ใช้และ multi-tenant service
- การส่ง notification, chatbot UI หรือ hosted application
- การเลือกคำถามสำคัญขององค์กรทั้งหมดโดยอัตโนมัติ
- การค้นผลกระทบต่อคำถามในอนาคตทั้งหมด หรือการแก้คำตอบย้อนหลังในแอป
- การเพิ่ม Agent framework/mode ใหม่
- Connectors และ document parsing/chunking เป็น feature ใหม่

ข้อยกเว้นหรือข้อกำหนดเพิ่มเติมต้องคุยเพิ่ม ไม่ถือว่าอยู่ใน scope จากคำว่า enterprise โดยอัตโนมัติ

## ลำดับงานเอกสารและการตัดสินใจถัดไป

1. Refine public behavior ของ version selection และ Answer Impact Report ให้เป็น requirements พร้อมตัวอย่างรับงาน
2. เลือก retrieval evaluation protocol สำหรับเป้าหมาย recall
3. ออกแบบ data model และ API โดยเสนอ trade-offs ของการตัดสินใจที่มีผลต่อการดูแลรักษา
4. เขียน design ให้ตรวจทานก่อนทำ implementation plan ตาม Superpowers

Design ที่อนุมัติ: [Sprint 1 design](superpowers/specs/2026-11-16-graphen-sprint-01-design.md)

แผนลงมือทำ: [Sprint 1 implementation plan](superpowers/plans/2026-11-16-graphen-sprint-01.md)

Implementation เริ่มหลังจากผู้ใช้อนุมัติ Design/Plan และเลือก Native แล้ว โดยทำใน isolated worktree

## ที่มา

- การตัดสินใจของผู้ใช้ในแชต 2026-11-16: “GraphRAG SDK ให้องค์กรไปพัฒนาต่อ โดยรองรับ Version Aware + Answer Impact Report” และ “Backbone เราใช้ Graph ที่ Recall ดีกว่า Vector ปกติ” โดยกำหนดเป็น Sprint แรก
- [Literature Review และข้อเสนอที่ใช้ประกอบการสนทนา](research/2026-11-16-killer-feature-review.md)
- [Public Engine ปัจจุบัน](../src/graphen_sdk/engine.py)
- [Projection ปัจจุบัน](../src/graphen_sdk/retrieval/projection.py)

เอกสารนี้กำหนด scope ของ Sprint ใหม่ ส่วน `docs/design.md`, `docs/plan.md` และ ADR เดิมเป็นบริบทการแยก SDK จาก SemiGraph และไม่ถือว่าแทน requirements ของ Sprint นี้
