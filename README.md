# Primalia Online (v1.0)

**Primalia Online** เป็นเกมเว็บแนว **2.5D Survival-Crafting MMORPG** ที่ผสานเกมเพลย์เอาชีวิตรอด-คราฟต์-สร้างฐานแบบ *Durango: Wild Lands* เข้ากับงานภาพลายเส้นหมึกกอธิคสไตล์ *Don't Starve Together* พร้อมระบบเกมออนไลน์ยุคใหม่

## ฟีเจอร์หลัก (v1.0)
- **2.5D Hand-Drawn World (PixiJS):** ภาพสไตล์กระดาษตัด 2.5D พร้อมระบบกลางวัน-โพล้เพล้-กลางคืน แสงกองไฟ และอนิเมชันเดิน/ตี/เก็บทรัพยากร
- **3 เกาะเริ่มต้น:** เกาะบ้านส่วนตัว (วางสิ่งปลูกสร้างได้), เกาะทุ่งหญ้าดึกดำบรรพ์ (Lv.1–10), และเกาะป่าทึบแร็พเตอร์ (Lv.11–20 + อสูรเงากลางคืน)
- **Server-Side Auto-Farm:** เปิดฟาร์มอัตโนมัติ (มอนสเตอร์/ทรัพยากร/ผสม) กินอาหารและกดยาอัตโนมัติ พร้อมระบบ Fatigue คุมสมดุลเศรษฐกิจ
- **Trait-Based Crafting & Durability:** วัตถุดิบมีคุณสมบัติ (Traits) สืบทอดไปยังอุปกรณ์ที่คราฟต์ได้ พร้อมระบบความทนทานและการซ่อมแซม
- **Economy & Trading:** ตลาดกลาง (Auction House ภาษี 7% / 5% สำหรับ Monthly Pass) และระบบเทรดตัวต่อตัว (P2P Trade)
- **Cash Shop & Packs:** แพคเริ่มต้น, Monthly Survivor Pass, เติม Amber, ขยายกระเป๋า และสกินตัวละคร
- **Quest Tracker & Live Chat:** ภารกิจหลัก 6 ขั้นตอนพร้อมรางวัล และแชทออนไลน์ Global/Trade

## วิธีรันโปรเจกต์บนเครื่อง (Local Development)

### ข้อกำหนด
- Node.js v22+ (แนะนำ v24 สำหรับ `node:sqlite` ในตัว)

### ติดตั้งและเริ่มรัน
```powershell
# 1. ติดตั้ง Dependencies
npm --prefix server install
npm --prefix client install

# 2. รัน Game Server (พอร์ต 3001)
npm --prefix server run dev

# 3. เปิดอีกหน้าต่างแล้วรัน Web Client (พอร์ต 5173)
npm --prefix client run dev
```
จากนั้นเปิดเบราเซอร์ไปที่ `http://localhost:5173`

> แพคเกจที่ใช้เงินจริงปิดไว้จนกว่าจะมีระบบชำระเงิน หากต้องการทดสอบบนเครื่อง ให้ตั้ง `ALLOW_TEST_PURCHASES=1` ก่อนรันเซิร์ฟเวอร์ (ห้ามตั้งบนเซิร์ฟเวอร์จริง)
