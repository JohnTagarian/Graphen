state: done
assistant: ผมเปิดดูหน้าจริงของ **Graphen Studio** ทั้ง `Overview`, `Documents`, `Graph Explorer` และ `Playground` แล้วครับ — สิ่งที่คุณรู้สึกว่า **"Slop"** เป๊ะมาก และอธิบายออกมาเป็นอาการชัดๆ ได้ **4 ข้อหลัก** ดังนี้ครับ:

---

### 1. หน้า `Overview` เป็น "Brochure Slop" — กินเต็มจอแต่ไม่มีข้อมูลจริงเลย
- **พื้นที่ 70% เป็นการ์ดโฆษณาที่ซ้ำกับ Sidebar:** การ์ด 3 ใบ (`Explore your knowledge graph`, `Document workspace`, `Execution history`) มีแค่ข้อความ 2 บรรทัดกับปุ่มเปิดหน้าเดียวกับเมนูด้านซ้ายเป๊ะๆ — ทั้งที่ในระบบมีข้อมูลจริงอยู่แล้ว (**83 Entities, 49 Assertions, 3 Documents, 7 Chunks** และ saved runs) แต่หน้า Overview ไม่แสดงตัวเลขจริง ไม่แสดงเอกสารล่าสุด และไม่แสดง Job ล่าสุดเลย
- **SVG กราฟตกแต่งปลอม (Decorative Clip-art):** รูปโหนดสีม่วงขวาบนในการ์ด Hero เป็นรูปนิ่งประดับเฉยๆ ไม่ใช่กราฟจริงของ workspace กดไม่ได้ ไม่สื่อสถานะอะไร
- **ถมพื้นที่ด้วย Status Card ซ้ำซ้อน:** `Last capability checks` ใช้การ์ดใหญ่ 5 ใบเพื่อพิมพ์คำเดิมซ้ำ 5 ครั้งว่า `ready` + timestamp เดียวกันเป๊ะ (`2026-12-12 15:56 UTC`) ทั้งที่จริงๆ ยุบเหลือแถบสถานะ 1 บรรทัดได้

### 2. Visual Signature ของ "AI-Generated SaaS" ครบสูตร + ขาดความสม่ำเสมอ
- **โทนม่วง-ลาเวนเดอร์ Default AI:** พื้นหลังขาวอมม่วงอ่อน + การ์ด gradient ม่วง + ปุ่มม่วงทึบ เป็นแพตเทิร์นที่ LLM เจนออกมาบ่อยที่สุดเวลาไม่ได้ล็อก Design System — แถมเฉดม่วงในเว็บ **ไม่ตรงกันข้ามหน้า**:
  - `Overview`: ม่วงสดเข้ม (`Explore graph`, `Open documents`)
  - `Graph Explorer`: ม่วงอมน้ำเงิน (ปุ่ม `Search`, โหนดกราฟ)
  - `Playground`: ม่วงพาสเทลจาง
- **บั๊กงานเก็บรายละเอียด (Polish):** ลิงก์ที่ Active ใน Sidebar ของหน้า `Documents`, `Graph Explorer`, `Playground` มี **ขีดเส้นใต้สีม่วงติดมา** แต่หน้า `Overview` ไม่มี
- **CTA แย่งซีนกันเอง:** หน้า `Overview` มีปุ่มม่วงทึบ Primary 2 ปุ่มใหญ่แข่งกัน (`Explore graph →` กับ `Open documents`) ทำให้สายตาไม่มีจุดโฟกัสเดียว
- **Information Density ต่ำเกินไปสำหรับ Developer Tool:** Padding กว้าง ขอบมนใหญ่ (`rounded-2xl`) ซ้อนกรอบในกรอบ ทำให้ 1 หน้าจอเห็นข้อมูลจริงน้อยมาก

### 3. หน้า `Documents` และ `Playground` โชว์ "ไส้ในระบบ" แบบยังไม่ผ่าน UX
- **`Documents`:**
  - โชว์รายการแบบการ์ดใหญ่เรียงลงมา **1 จอเห็นแค่ 3 ไฟล์** แทนที่จะเป็นตาราง Compact Table
  - แปะ Timestamp ดิบระดับไมโครวินาที (`2026-12-12T16:01:49.338497+00:00`) แทนเวลาที่คนอ่านรู้เรื่อง (เช่น `16m ago`)
  - ปุ่มเขียนซ้ำชื่อไฟล์แถมแปะ hash (`Reopen MQL-APM-002__v1.txt · f02be55febad`) แทนปุ่ม `Reopen` สั้นๆ และไฟล์ชื่อซ้ำ `MQL-AGR-014__v1.txt` 3 ใบไม่มีตัวช่วยแยกบริบท
- **`Playground`:**
  - Copy ภาษาเชิงระบบหลุดมาบน UI เช่น `0 / 20,000 code points`, `Current at worker execution`, `Allow answer generation (may incur cost)`
  - ฟอร์มยืดเต็มความกว้างจอซ้ายสุดยันขวาสุด ทำให้ต้องไถลงยาวกว่าจะเห็น `Saved execution` ด้านล่าง แทนที่จะแบ่ง 2 คอลัมน์ (ซ้ายตั้งค่า/ถาม — ขวาคำตอบ + หลักฐาน)
  - ปุ่ม `Previous snapshots` / `Next snapshots` วางลอยใต้ dropdown `Query snapshot` ทำให้สับสนว่ามันคุม dropdown หรือคุมผลรัน

### 4. หน้า `Graph Explorer` ดูใช้งานได้จริงสุด แต่ First Impression แห้ง
- แถบตัวเลข KPI (`83 Entities · 49 Assertions · 3 Documents · 7 Chunks`) บนหน้านี้ **มีประโยชน์กว่าหน้า Overview ทั้งหน้า**
- แต่ลิสต์ Entity ซ้ายเรียงตามตัวอักษร (`0–9, A–Z`) เลยเปิดมาเจอ `10 days (duration)`, `100,001 to 250,000 THB`, `2 business days` ซ้ำ 2 อัน และกราฟขวาโชว์แค่ 2 โหนดลอยๆ (`Employees → 10 days`) ทำให้ไม่เห็นโครงสร้างกราฟจริงทันทีที่เปิด

---

### ถ้าจะ "ล้าง Slop" ให้ดูเป็น Studio สาย Dev/Data จริงๆ (แบบ Linear / Vercel / Neo4j) — 5 จุดที่แก้แล้วเปลี่ยนทันที
1. **รื้อหน้า `Overview` เป็น Dashboard ข้อมูลจริง:** ตัดการ์ดโบรชัวร์ 3 ใบ + SVG ปลอมออก แล้วยก **KPI Bar** (`Documents / Entities / Assertions / Chunks`) + **ตาราง Recent Documents / Recent Runs** มาวางแทน ส่วน 5 การ์ด `ready` ยุบเป็น **Health Strip แถวเดียว** (`● DB · ● Embedding · ● Indexes · ● Plugins · ● Provider`)
2. **คุมสีเป็น Neutral Monochrome + Accent เดียว:** ใช้พื้นขาว/เทากลางเส้นขอบ `1px` คมๆ ลด border-radius กับ padding ให้แน่นขึ้น เลือกสี Accent เดียวทั้งแอป (และเอา underline ออกจากเมนู active)
3. **เปลี่ยน `Documents` เป็น Data Table:** คอลัมน์ `File | Chunks | Updated (relative) | ID | Action` จะเห็นได้ 10+ ไฟล์ในจอเดียวและเทียบความต่างของไฟล์ซ้ำได้ทันที
4. **เปลี่ยน `Playground` เป็น Split-Pane Workbench:** ซ้ายเป็น Query + Settings (กว้าง ~360–400px) ขวาเป็นผลลัพธ์ + Evidence Trace เห็นพร้อมกันไม่ต้องไถหน้า และแก้ copy เป็นภาษามนุษย์ (`characters` แทน `code points`)
5. **เปลี่ยน Default Sort ของ `Graph Explorer` เป็นเรียงตาม Degree (โหนดที่เชื่อมเยอะสุดขึ้นก่อน):** เปิดมาปุ๊บจะเห็น Entity หลักของโดเมนและกราฟที่เชื่อมโยงจริงทันที

ถ้าอยากให้ช่วยออกแบบ **Design Spec / Wireframe หรือ Mockup ตัวอย่างหน้า `Overview` ใหม่** แบบดูเห็นภาพก่อนเอาไปสั่งแก้โค้ด บอกได้เลยครับ!
[Some conversation content was omitted or shortened; open it in Orca to see more.]
