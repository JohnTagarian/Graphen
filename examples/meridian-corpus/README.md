# Meridian Quay Logistics · ชุดทดลอง Graphen

บริษัท บุคคล และเหตุการณ์ในชุดนี้เป็นเรื่องสมมติ เอกสารภาษาอังกฤษเหมาะกับ embedding ภาษาอังกฤษที่เป็นค่าเริ่มต้นของ Graphen อัปโหลดเฉพาะไฟล์ TXT ใน [documents](documents/) เก็บคู่มือนี้แยกไว้เพื่อไม่ให้ระบบค้นเจอเฉลย

## ทดลองจาก 3 ไฟล์ก่อน

ใน Studio เลือก Documents → Upload → Prepare preview → Import แล้ว Activate แต่ละฉบับ ใช้ชื่อก่อน `__` เป็น Document ID และส่วนหลังเป็น Version เช่น `MQL-AGR-014__v1.txt` ใช้ ID `MQL-AGR-014` และ Version `v1`

1. [AGR-014](documents/MQL-AGR-014__v1.txt) สัญญาหลัก ระบุค่าคลังสินค้าและขอบเขตความรับผิด
2. [SLA-009](documents/MQL-SLA-009__v1.txt) วิธีคิดเครดิตและข้อยกเว้น
3. [APM-002](documents/MQL-APM-002__v1.txt) ผู้มีอำนาจอนุมัติตามวงเงิน

ถามใน Playground ว่า **For one eligible SFD temperature excursion with no other credits this month, how much is the service credit in THB and who must approve it?** ตรวจว่าค้นเจอทั้งฐานค่าใช้จ่าย อัตราเครดิต และตารางอนุมัติ ลองทำก่อนเพิ่มบันทึกประชุม เพราะบันทึกนั้นมีคำตอบของเหตุการณ์เก่าอยู่ในฉบับเดียว

## เพิ่มอีก 6 ฉบับ

| เอกสาร | สิ่งที่ใช้เชื่อมข้อมูล |
|---|---|
| [REG-001](documents/MQL-REG-001__v1.txt) | ทะเบียนคลัง รถ ผู้รับผิดชอบ และสัญญาซ่อม |
| [SOP-005](documents/MQL-SOP-005__v1.txt) | เกณฑ์อุณหภูมิ การกักสินค้า และเวลาแจ้งเหตุ |
| [INC-047](documents/MQL-INC-047__v1.txt) | เหตุรถ RF-17 ขัดข้องและการตัดสินใจแยกตามสินค้า |
| [VND-018](documents/MQL-VND-018__v1.txt) | ผลเจรจากับผู้รับซ่อม ข้อเสนอ และข้อปฏิเสธ |
| [MIN-031](documents/MQL-MIN-031__v1.txt) | มติประชุม ผู้รับผิดชอบ และกำหนดส่ง |
| [ONB-022](documents/MQL-ONB-022__v1.txt) | ลูกค้าใหม่ที่มีกฎรับสินค้าเฉพาะราย |

ลองค้นหา **RF-17** ใน Graph Explorer แล้วตามหลักฐานไปที่ Inspector ตรวจว่าข้อความมาจากเอกสารและรุ่นที่ถูกต้อง ชื่อและความสัมพันธ์ที่สกัดจริงขึ้นกับโมเดลที่ใช้

## คำถามตรวจการเชื่อมหลายเอกสาร

| คำถามที่คัดลอกไปใช้ได้ | เฉลยอ้างอิง | แหล่ง |
|---|---|---|
| Which other truck shares RF-17's maintenance vendor, and what inspection did the vendor promise for it? | RF-12 ตรวจรุ่นคลัตช์ภายใน 30 ก.ย. 2026 ยังไม่มีหลักฐานว่าตรวจเสร็จ | REG, VND |
| Did the vendor breach its contractual callout time for the September incident, and who was assigned the new tender? | ไม่เกินสัญญา ใช้ 7 จาก 8 ชั่วโมงนอกกรุงเทพฯ ผู้รับผิดชอบคือ Malee Chantharat | INC, VND, MIN |
| How many positions in Lanna Berry's frozen room are outside its reservation? | CR-B4 มี 220 จอง 160 เหลือนอกการจองนี้ 60 ตำแหน่ง ยังสรุปไม่ได้ว่าว่างทั้งหมด | ONB, REG |
| How much more did the hired reefer cost per trip than the agreed northern trip rate? | 41,000 − 38,500 = 2,500 บาท เป็นการเทียบต้นทุนเช่ากับอัตราที่เรียกเก็บ ไม่ใช่กำไรสุทธิ | INC, AGR |
| Which products were destroyed and which were released after the RF-17 incident? | ทำลายครีม 2 พาเลต ปล่อยโยเกิร์ต 12 พาเลต | INC |
| Does the SFD service credit apply to Lanna Berry’s intake at −15°C during its trial? | ไม่ใช้ เป็นคนละลูกค้า เงื่อนไขรับสินค้าต่างกันและช่วงทดลองไม่มี service credit | ONB, SLA |
| What was the serial number of the replacement compressor control board? | เอกสารไม่ได้ระบุ ทดสอบการไม่เดาคำตอบ | VND |

## ทดลอง Impact Report

บันทึก Snapshot A เมื่อทั้ง 9 ID เป็น v1 จากนั้นนำเข้า [SOP-005 v2](documents/MQL-SOP-005__v2.txt), [SLA-009 v2](documents/MQL-SLA-009__v2.txt) และ [APM-002 v2](documents/MQL-APM-002__v2.txt) โดยใช้ ID เดิม ตั้ง Version เป็น v2 และ Activate ให้ครบก่อนบันทึก Snapshot B ใช้คำถามชุดเดียวกันกับทั้งสอง snapshot ในหน้า Impact ระบบเลือกตามเวอร์ชันที่ activate ไม่ได้เลือกตามวันที่บนเอกสารเอง

| คำถาม | A | B |
|---|---|---|
| For one new eligible SFD temperature excursion with no other credits this month, how much is the service credit in THB and who must approve it? | 2,400,000 × 5% = 120,000 บาท COO Natthaya Boonsri | 2,400,000 × 7.5% = 180,000 บาท COO และ Pichit Wongsawat ลงนามร่วม |
| Does a continuous 25-minute out-of-range reading during transit with no exceptions qualify as an excursion? | ไม่ถึง 30 นาที | ใช่ ครบเกณฑ์ตั้งแต่นาทีที่ 20 |
| Who can approve a routine hired reefer costing THB 48,000 per trip? | COO | Fleet Manager |
| What is the monthly cap on SFD service credits in THB? | 15% = 360,000 บาท | 20% = 480,000 บาท |
| What service credit did the September meeting approve for MQL-INC-047, excluding product loss? | 120,000 บาท | ยังคง 120,000 บาท ตาม MIN-031 และข้อ 7 ใน SLA v2 ไม่มีผลย้อนหลัง |

คำตอบในตารางเป็นเฉลยจากเอกสาร ไม่ใช่ผลที่โมเดลตอบ ตรวจตัวเลขพร้อมเอกสารที่อ้างถึงเสมอ โดยเฉพาะเมื่อบันทึกประชุมกล่าวถึงเงื่อนไขเก่า

เอกสารจำลองเขียนโดย Claude Opus 5.5 ผ่าน Orca ทดสอบ upload และ prepare แบบออฟไลน์ด้วย DocumentService ค่าเริ่มต้น 1,200 ตัวอักษร ซ้อนทับ 150 ตัวอักษร ได้ 35 chunks จาก 12 ไฟล์รวมทั้งสองรุ่น
