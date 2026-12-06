# Graphen — Learn by Doing (Draft)

ทำทีละ lab: **ทายผล → รัน → ดูค่า/ตามโค้ด → เปลี่ยนเงื่อนไขหนึ่งอย่าง → อธิบายผล**

Lab ที่ใช้ DB ให้ใช้ disposable Neo4j และ model doubles ใน tests ก่อน ส่วนตัวอย่าง SDK ปกติมี LLM calls

## 1. คำตอบเหมือนเดิม แต่หลักฐานเปลี่ยน

- **ทำ:** คงคำตอบ `10 days` แต่เปลี่ยน source v1 → v2 ในสำเนา test แล้วลองสลับลำดับหลักฐานอีกครั้ง
- **ดู:** `evidence_changed`, `ranking_changed`, `answer_text_changed`, `semantic_change` และ counters
- **ต้องตอบได้:** อะไรเปลี่ยนแล้วนับ affected? เมื่อใดไม่เรียก verifier? ถ้า verifier ตอบผิดรูป ทำไมไม่เป็น unaffected?
- **อ่าน:** [test](../tests/test_impact_comparison.py) → [comparer](../src/graphen_sdk/impact/compare.py)

เริ่มได้ทันที ไม่ใช้ DB หรือ paid API:

```bash
cd /home/kantinan/programming/Graphen
conda activate senior_project_py312
PYTHONPATH=src python -m pytest tests/test_impact_comparison.py -q
```

เพิ่ม print หรือ breakpoint หลังได้ `impact` ในสำเนา lab เพื่อเห็นค่าจริง

## 2. นำเข้า v2 แล้วทำไมยังค้นได้ v1?

- **ทำ:** ingest v1 → activate v1 → ingest v2 → query → activate v2 → query current และ snapshot เก่า
- **ดู:** current versions, snapshot IDs และ `chunk.sources` ก่อน/หลัง activate
- **ลองผิด:** เปลี่ยนเนื้อหาแต่ใช้ version เดิม; activate version ที่ ingest ไม่สำเร็จ; ใช้ `expected_current` เก่า
- **ต้องตอบได้:** ingest กับ activate ต่างกันอย่างไร? Error แต่ละแบบรักษาสถานะเดิมตรงไหน?
- **อ่าน:** [ตัวอย่าง API](../examples/versioned_hr.py) → [Engine](../src/graphen_sdk/engine.py) → [ingestion](../src/graphen_sdk/versioning/ingestion.py) / [views](../src/graphen_sdk/versioning/views.py)
- **test ตั้งต้น:** [version activation](../tests/integration/test_version_activation.py)

## 3. ข้อมูลนอก snapshot แทรกเข้ามาได้ไหม?

- **ทำ:** query snapshot v1 แล้วเพิ่ม inactive v2 ที่ similarity สูงกว่า จากนั้น query snapshot v1 ซ้ำ
- **ทำเพิ่ม:** ใส่ข้อความเดียวกันจากสองเอกสาร แล้วเลือก scope แค่เอกสารหนึ่ง
- **ดู:** chunk IDs/ranks, graph seeds และ source versions เปรียบเทียบ vector ก่อน แล้วค่อย graph
- **ต้องตอบได้:** scope ถูกใช้ก่อน top-k/PPR ตรงไหน? ทำไม artifact เดียวมีได้หลาย sources?
- **อ่าน:** [scoped tests](../tests/integration/test_scoped_graph.py) → [scoped retrieval](../src/graphen_sdk/retrieval/scoped.py) → [projection](../src/graphen_sdk/retrieval/scoped_projection.py)

## 4. Report เก็บอะไร และอ่านย้อนหลังได้จริงไหม?

- **ทำ:** สร้าง question set → รัน report → แก้ชุดคำถาม → เปิด Engine ใหม่ → อ่าน report เดิม
- **ลองผิด:** ให้ query ฝั่งเดียวล้มเหลว, verifier คืน uncertain และหยุดหลังบันทึกข้อแรก
- **ดู:** question revision, snapshots, before/after results, errors และ report state
- **ต้องตอบได้:** complete/partial/failed/running ต่างกันอย่างไร? เหตุใดแก้ current/set ระหว่างรันแล้ว report เดิมต้องไม่เปลี่ยน?
- **อ่าน:** [report tests](../tests/integration/test_impact_reports.py) → [runner](../src/graphen_sdk/impact/runner.py) → [store](../src/graphen_sdk/impact/store.py); question revision อยู่ที่ [question store](../src/graphen_sdk/questions/store.py)

## 5. อ่านบั๊กจริง แล้วพิสูจน์ว่าตัวป้องกันทำงาน

- **ทำทีละกรณี:** writer รอ lock จน lease หมด; writer เก่าปล่อย lease หลัง writer ใหม่เข้ามา; projection cache เต็มหรือลบ graph ไม่สำเร็จ
- **ดู:** owner/fence/expiry, exception ที่ caller ได้ และ projection ที่ยังเหลือ
- **ต้องตอบได้:** ถ้าย้ายการตรวจ ownership ไปก่อน lock หรือใช้เวลาเริ่ม transaction จะผิดอย่างไร?
- **อ่าน:** [race tests](../tests/integration/test_publication_races.py) → [lease](../src/graphen_sdk/versioning/locks.py), [cache tests](../tests/test_scoped_retrieval.py)
- **ดูประวัติ:** `git show c7ae3c5 -- src/graphen_sdk/versioning/locks.py` โดยไม่ reset main

## 6. ใช้ SDK เป็นผู้ใช้ภายนอก

- **ทำ:** เดิน workflow ด้วย installed wheel แล้วปิด/เปิด Engine; เพิ่ม scenario ที่คุณเลือกเองหนึ่งกรณีและทายผลก่อนรัน
- **ดู:** import มาจาก package ที่ติดตั้งจริง, sources ถูกฉบับ และ report เดิมยังอ่านได้
- **ต้องตอบได้:** การผ่านด้วย model doubles พิสูจน์อะไร และยังไม่ได้พิสูจน์อะไรเกี่ยวกับ LLM จริง?
- **อ่าน:** [consumer lifecycle test](../tests/integration/test_versioned_lifecycle.py)
- Agent modes ค่อยตามหลังเข้าใจ direct retrieval: [query/Agent tests](../tests/integration/test_versioned_query.py)

## จบแต่ละ lab เก็บแค่ 4 อย่าง

1. คาดอะไร → พบอะไร
2. โค้ด/ข้อมูลตรงไหนเป็นสาเหตุ
3. คำสั่ง + commit + ผลรันที่ไม่มี secrets
4. ยังสงสัยอะไร

## KB และ Linear หลังลงมือ

**KB:** เสนอ `iRAP/Graphen/Graphen - Overview.md` เป็นแผนที่สั้น ๆ และ `Details/` แยก Versioning, Retrieval, Reports, Concurrency ตาม lab ที่ทำจริง แต่ละ note เก็บสิ่งที่คุณอธิบายได้ ตัวอย่าง และลิงก์ source/test ตาม commit; เพิ่ม route ใน `AI - Start Here.md` ภายหลัง ไม่คัดลอกทุก log ลง KB

**Linear:** เสนอ Project `Graphen SDK` ในทีม Kantinan และ issue ตาม lab 1–6 แต่ละใบมีโจทย์, test ตั้งต้น, สิ่งที่ต้องตอบได้ และผลทดลอง งาน implementation เดิมเป็นประวัติที่เสร็จแล้ว; งานชุดนี้คือ human review

ใช้ `Todo → In Progress → In Review → Done`; Done เมื่อคุณทดลองและอธิบายได้ ข้อสงสัย/บั๊กแยกเป็น issue ใหม่ ความรู้ที่ยืนยันแล้วค่อยร่างเข้า KB

สถานะปัจจุบัน: สร้างเฉพาะ draft นี้ ยังไม่แก้ KB หรือสร้าง Linear items การค้นชื่อ Graphen ใน Linear ยังไม่พบ project/issues และยังไม่พบ Markdown ของ Graphen จากการค้นชื่อ/path ใน Vault
