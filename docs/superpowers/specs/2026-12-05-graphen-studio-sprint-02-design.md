# Sprint 2 — Graphen Studio: Product brief

Date: 2026-12-05 · Status: Draft for design approval · Source inspected: local main `0286018`.

Graphen Studio เป็นเว็บที่รันในเครื่อง ให้ผู้ใช้ตั้งค่า RAG นำเข้าเอกสาร ดูสถานะ ทดลองถาม และตรวจหลักฐาน โดยเรียก Graphen SDK เดิม Dev นำ workspace ที่เตรียมแล้วไปใช้ต่อผ่าน Python ได้

## สิ่งที่ผู้ใช้เลือกแล้ว

- เว็บที่รันในเครื่อง เปิดผ่าน browser
- ผู้ใช้มี Docker ก่อน และเริ่มระบบด้วยคำสั่งเดียว
- ต้องนำเข้าเอกสาร ดูสถานะ ทดลองถาม และดูหลักฐานได้
- ใช้ Architecture Refinement จัด HLD → Contracts → LLD ก่อน Implement

## Scope ที่ผู้ออกแบบเสนอให้พิจารณา

| ส่วน | ประสบการณ์ที่เสนอ |
|---|---|
| Setup/Overview | ตั้งค่าโมเดล/provider/key และเห็น DB/plugin/index/model พร้อมแยกกัน |
| Documents | อัปโหลด TXT, Markdown, PDF ที่มีข้อความ; preview; นำเข้าแต่ละ version; เลือก current เอง |
| Activity | ดูคิว/กำลังทำ/สำเร็จ/ผิดพลาด/ถูกขัดจังหวะ พร้อมข้อแนะนำและผลที่บันทึกไว้ |
| Playground/Evidence | ถามด้วย graph/vector; เลือก current/snapshot; เปิดข้อความหลักฐานพร้อมเอกสาร/version และหน้า PDF เมื่อมี mapping |
| Impact | สร้างชุดคำถามและเทียบสอง snapshots ผ่านความสามารถ Sprint 1 |
| Developer | ส่งออก config และตัวอย่าง SDK สำหรับ corpus เดียวกัน โดยแยกการดาวน์โหลด credentials อย่างชัดเจน |

เป้าหมายทดลอง: หลังมี Docker และโฟลเดอร์โปรแกรม ผู้ใช้เปิดเว็บ ตั้งค่า เพิ่มเอกสาร ตรวจข้อความ นำเข้า เลือกใช้ version ถามและตามคำตอบกลับไปหาหลักฐานได้ โดยไม่แก้ YAML หรือเขียน Python

ขอบเขตเสนอ: หนึ่ง workspace/หนึ่ง operator ต่อ installation; Linux Docker Engine เป็น acceptance platform แรก; งาน SDK ทำทีละงาน; UI อังกฤษก่อนและรับ Unicode; ไม่มี OCR/DOCX, multiuser/LAN, graph visualization, existing-workspace import หรือ automatic resume ใน Sprint นี้ ข้อเสนอเหล่านี้ยังไม่ใช่สิ่งที่ผู้ใช้อนุมัติแล้ว

## Architecture pack — แหล่งหลักของแบบทางเทคนิค

1. [Design decisions](../../architecture/graphen-studio/design-decisions.md) — ทางเลือก เหตุผล และสถานะการตัดสินใจ
2. [HLD](../../architecture/graphen-studio/hld.md) — ส่วนประกอบ เจ้าของข้อมูล deployment และ flows
3. [Contracts](../../architecture/graphen-studio/contracts.md) — API, SDK additions, fields, errors และ retry/pinning semantics
4. [LLD](../../architecture/graphen-studio/lld.md) — modules, data structures, chunking, job/config state และ recovery
5. [Review/handoff](../../architecture/graphen-studio/review-and-handoff.md) — requirement mapping, findings และ readiness

ชุดเอกสารนี้แทน technical sections ของ consolidated draft เดิม ไม่สร้าง architecture สองชุดที่แข่งกัน โค้ด runtime ยังไม่มีการเปลี่ยนแปลงสำหรับ Sprint 2 และยังไม่เป็น implementation plan

## ตัวอย่างสถานการณ์สมมติ

ผู้ใช้เพิ่มนโยบาย HR v1 → ตรวจข้อความ → นำเข้า → เลือก v1 เป็น current → ถามและดู source v1 → นำเข้า v2 แล้ว current ยังเป็น v1 → เลือกใช้ v2 → เปิด snapshot เก่าหรือสั่ง Impact Report จากชุดคำถามที่ลงทะเบียนไว้

Graphen Studio ใช้ manual version semantics ของ Sprint 1 ไม่จัดลำดับชื่อ version หรือเลือกตามวันมีผลแทนผู้ใช้ รายงานเปรียบเทียบผลรันใหม่ ไม่แก้ข้อความคำตอบเก่า

## สถานะการตรวจและขั้นถัดไป

Consolidated draft เดิมผ่าน builder check โดย Terra/xhigh ว่าไม่มีคำถามสำคัญค้าง หลังผู้ใช้ขอ HLD/LLD แบบ explicit ได้แยกและ refine เป็น architecture pack ด้านบน โดยให้เอกสารแต่ละส่วนเป็นเจ้าของรายละเอียดของตน

ขั้นถัดไป: ตรวจ pack ทั้งชุด → ให้ผู้ใช้พิจารณา/อนุมัติ Design → ใช้ writing-plans แตก implementation plan ภายหลัง ไม่ถือว่าคำยืนยันเรื่อง Docker เป็นการอนุมัติแบบทางเทคนิคทั้งหมด
