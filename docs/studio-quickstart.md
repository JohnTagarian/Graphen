# ทดลอง Graphen Studio ในเครื่อง

Studio คือเว็บสำหรับจัดการ SDK หนึ่ง workspace ต่อ installation ตอนนี้เป็น **local alpha บน Linux + Docker Engine/Compose v2** เว็บใช้ภาษาอังกฤษและรับข้อความ Unicode ได้ ไม่ต้องสร้าง Python env หรือติดตั้ง Node ในเครื่อง

## 1. เปิดเว็บ

จาก root ของ checkout นี้:

```bash
docker version
docker compose version
docker compose -f studio.compose.yaml up -d --build
```

เปิด **http://127.0.0.1:17300** ใช้ URL นี้ให้ตรง ห้ามสลับ localhost กลาง session การ build ครั้งแรกดาวน์โหลด Python/Node/Neo4j และ dependency; Setup จะดาวน์โหลด embedding model เพิ่ม ต้องมีอินเทอร์เน็ตและพื้นที่ดิสก์เพียงพอ

ถ้าไม่พบ `docker` หรือ `docker compose`: ติดตั้ง Docker Engine และ Compose plugin ตาม [คู่มือ Docker บน Ubuntu](https://docs.docker.com/engine/install/ubuntu/) ก่อน รันสองคำสั่งตรวจข้างบนให้ผ่าน หาก daemon ไม่ทำงานให้เปิด Docker service ของเครื่องก่อน

หากพอร์ต 17300 หรือ 17687 ถูกใช้ ให้เลือกพอร์ตว่างโดยใส่ค่าหน้าคำสั่ง (ไม่ต้องเพิ่มไฟล์ env):

```bash
GRAPHEN_STUDIO_PORT=18300 GRAPHEN_STUDIO_BOLT_PORT=18687 docker compose -f studio.compose.yaml up -d --build
```

เปิด http://127.0.0.1:18300 และใช้ค่าพอร์ตชุดเดิมทุกครั้งที่สั่ง Compose สำหรับ installation นี้

## 2. Setup

- **Provider** คือบริการโมเดลภาษา เลือก OpenRouter แล้วใส่ Model ID ที่บัญชีคุณใช้ได้และ API key; key เก็บฝั่งเครื่อง ไม่ส่งกลับไปแสดง
- **Embedding** คือโมเดลแปลงข้อความเป็นเวกเตอร์ เลือก model/revision/dimension ให้ตรงกันตั้งแต่แรก ค่าเริ่มต้นเป็นภาษาอังกฤษ หากใช้ภาษาไทยให้เลือกโมเดลหลายภาษาที่เหมาะกับข้อมูล
- กด Save candidate → ยินยอมให้ทดสอบ → Test provider → Initialize workspace
- รอ ready และตรวจ Capability checks โมเดล embedding จะถูกล็อกกับ installation นี้หลังเริ่มสร้าง schema เปลี่ยนภายหลังต้องใช้ installation ใหม่

Test provider เป็น API request ขนาดเล็กซึ่งอาจเสียเงิน การนำเข้า การสร้างคำตอบ และ Impact Report อาจใช้ API เพิ่ม มีช่องยินยอมก่อนสั่งงาน

## 3. นำเข้า v1 และถาม

สร้าง `leave-v1.txt` เนื้อหา `Annual leave entitlement is 10 days.`

Documents → เลือกไฟล์ → Upload file → Prepare preview → อ่าน Saved chunk preview → ตั้ง Document ID เป็น `leave`, Version เป็น `v1` → ยินยอม → Import document

**Chunk** คือข้อความย่อยที่ระบบใช้ค้นหลักฐาน **Ready** หมายถึงนำเข้าสำเร็จ ยังไม่ใช่ฉบับปัจจุบัน กด Versions for leave → Activate v1 → Confirm activation เพื่อเลือก **Current**

Playground → ถาม `How many days of annual leave?` → เลือก Graph หรือ Vector → ยินยอมสร้างคำตอบ → Run query คลิก source occurrence เพื่อตรวจชื่อไฟล์/version/page และดาวน์โหลดต้นฉบับ ผลลัพธ์แต่ละครั้งถูกบันทึกไว้ใน Query history

## 4. เปลี่ยนเอกสารและเทียบผล

จากคำถามที่สนใจ กด Add this question to an Impact draft → กำหนด ID/ชื่อชุด → Create question set ผู้ใช้เป็นคนเลือกคำถาม ระบบไม่ลงทะเบียนทุกคำถามอัตโนมัติ

นำเข้า `leave-v2.txt` เนื้อหา `Annual leave entitlement is 15 days.` ด้วย Document ID เดิมและ Version `v2` **Current ยังเป็น v1 จนคุณ Activate v2**

**Snapshot** คือรายชื่อ document/version ที่ตรึงไว้ตรง ๆ ไม่ใช่วันมีผลอัตโนมัติ Query จะบันทึก snapshot ที่ใช้เอง หรือกด Capture snapshot ใน Documents ก็ได้ หลัง Activate v2 ให้ถามอีกครั้ง จะได้ snapshot อีกชุด เลือก snapshot เก่าใน Playground เพื่อถามย้อนหลัง

Impact → โหลดชุดคำถาม/revision → เลือก Before และ After snapshots → ยินยอม → Run impact report ดูหลักฐานและคำตอบสองฝั่ง พร้อม flags แยก evidence/ranking/answer/semantic การประเมิน semantic อาจ uncertain; ไม่ใช่ข้อพิสูจน์ว่าเนื้อหาถูกต้อง คำตอบเดิมไม่ถูกเขียนทับ ไม่มีการแจ้งเตือนอัตโนมัติ

## 5. Dev นำ corpus ไปใช้ต่อ

Developer → เลือก snapshot → Download SDK bundle แล้วเลือกส่งออก database credential แยกต่างหาก เก็บ `graphen.env` คู่กับ `graphen.yaml` อ่าน `README.md` และ `query_example.py` ใน ZIP ใส่ LLM key เองเฉพาะเมื่อต้องการสร้างคำตอบ ตัวอย่างเริ่มจาก chunks-only และ snapshot ที่เลือก ใช้ SDK versionเดียวกับ checkout นี้; package ยังไม่ได้ประกาศว่ามีบน PyPI

## หยุดและเปิดต่อ

```bash
docker compose -f studio.compose.yaml stop
docker compose -f studio.compose.yaml up -d
```

ข้อมูลอยู่ใน named volumes ห้ามใช้ `down -v` กับ installation ที่ต้องการเก็บ สำรอง Studio และ Neo4j volumes เป็นชุดเดียวกัน การลบเฉพาะ Studio identity แต่เก็บ DB จะเปิดต่อไม่ได้เพื่อป้องกันการสร้างรหัสใหม่ผิดชุด

## ทำต่อเมื่อมีงานล้มเหลว

- **Setup ล้มเหลวหลังล็อก embedding:** กลับหน้า Setup หรือ reload ระบบจะโหลด candidate ที่ตรงกับ pin เดิมให้ กด Initialize workspace เพื่อ retry แบบชัดเจน ไม่ต้องใส่ embedding ค่าเริ่มต้นทับ
- **แก้ API key แล้ว retry import:** Save candidate → Test provider → Initialize workspace แล้วกลับ Documents → Saved previews → Reopen ต้นฉบับเดิม ใช้ Document ID/Version เดิมและยินยอมนำเข้าอีกครั้ง ห้ามอัปโหลดใหม่เพื่อ retry version เดิม เพราะ upload ใหม่เป็นคนละ source
- **Response หาย/ไม่แน่ใจว่างานถูกรับแล้วหรือยัง:** ดู Unconfirmed requests → Check accepted job → Open accepted job ระบบอ่าน Job เดิมก่อน ไม่รัน RAG ใหม่ หากยังไม่พบ สามารถเลือก Retry original request โดยชัดเจน ซึ่งอาจเริ่มงานและเสียค่า API ได้ ฟอร์มที่เปลี่ยนคำถามจะถูกกันไว้จนแก้คำขอเดิมเสร็จ

## ถ้าติด

```bash
docker compose -f studio.compose.yaml ps
docker compose -f studio.compose.yaml logs --tail 80 init studio neo4j
```

- Setup ล้มเหลว: ตรวจ model/revision/dimension, API key, สิทธิ์โมเดล, อินเทอร์เน็ต และ Neo4j health; Status เป็นผลตรวจครั้งล่าสุด ไม่รับประกัน request ถัดไป
- ไฟล์รองรับ UTF-8 TXT/MD และ PDF ที่มีข้อความ: 20 MiB, PDF 200 หน้า ไม่มี OCR/DOCX; Preview ล้มเหลวเมื่อไม่มีข้อความ ห้ามใช้ไฟล์สแกนล้วน
- Job interrupted หลัง worker/server ตาย: อ่าน Activity/Recovery ก่อน retry แบบชัดเจน ระบบไม่ replay งานเสียเงิน และผล Neo4j อาจ commit ไปก่อนสถานะงาน
- Session/403: เปิด URL/พอร์ตให้ตรงและ reload ไม่เปิดผ่าน LAN/reverse proxy
- พื้นที่ไม่พอ: ตรวจ `df -h` และ `docker system df`; อย่าลบ volume หรือ prune ข้อมูลโดยเดาว่าไม่ใช้

ขอบเขต alpha: ผู้ใช้เดียวในเครื่อง, CPU embedding, ไม่มีองค์กรหลายผู้ใช้/RBAC, hosted service, OCR, graph editor, notifications หรือ SLA ดูผลที่ตรวจแล้วใน [validation](sprint-02-validation.md) และ [หลักฐานย้อนหลัง](evidence/sprint-02/README.md)
