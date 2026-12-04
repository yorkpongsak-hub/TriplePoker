# TriplePoker — Rise (Tier D Solo + Duel + Stack) Device QA Checklist v1.0

> สร้าง: 2026-12-04 · Branch: `release/android-1.0-qa` · อ้างอิงมติ 2026-12-02: **v1.0 = ออฟไลน์ล้วน Tier D (Rise) Solo + Stack puzzle mode เท่านั้น** (Initiate/Adept/Mastermind/High Noble ปิดทางเข้าไว้ก่อน ไม่ใช่ scope ของเช็คลิสต์นี้ — checklist เดิมของ Adept/Mastermind/HighNoble ใน `docs/` ยังเก็บไว้ใช้ตอนเปิด paid multiplayer รอบหน้า)
> **ต่างจาก checklist อื่นทุกฉบับ: ไม่มี pre-flight เซิร์ฟเวอร์/LAN IP/Supabase เลย** — Rise/Duel/Stack ทั้งหมดเป็นออฟไลน์ 100% (เก็บ progress ใน AsyncStorage เครื่องเดียว ไม่มี login) แค่ `npx expo start --clear` จาก `/client` เปิด Expo Go หรือ build dev client ก็เทสได้ทันที ไม่ต้องรัน server ฝั่ง WSL2 เลย
> โต๊ะเป็น **solo ล้วน** (ผู้เล่น 1 คน + Bot/AI) ใช้มือถือ **1 เครื่องก็พอ**

## 0. กติกาที่ใช้ตัดสิน PASS/FAIL (อ้างอิงโค้ด ณ commit `0902e47` + งาน Personal Best/Analysis ที่ยังไม่ commit)

| เรื่อง | ค่าที่ถูกต้อง | แหล่งอ้างอิง |
|---|---|---|
| Pre-flight บังคับ | `client/src/config/releaseScope.ts`'s `OFFLINE_V1` ต้องเป็น `true` ก่อนเทส build นี้ | `releaseScope.ts` |
| เส้นทางเข้า | `/launch` → door cinematic (`entry.tsx`) → `mode-select` → เลือก **PLAY RISE** หรือ **PLAY STACK** | `app/game/_layout.tsx`'s `TIER_D_LOCAL_PATHS` |
| ไม่มี login | ทั้งเส้นทางนี้ bypass auth guard ทั้งหมด — ไม่ควรเจอหน้า sign-in เลยสักจุด | `_layout.tsx` |
| Level counter | ใช้ร่วมกันระหว่าง Rise และ Stack (`profile.tierDSolo.level`) — เคลียร์ level ผ่านโหมดไหนก็นับรวมเดียวกัน | `playerStore.ts` |
| Rise Solo (level 1-999) | 3 Match ต่อ Level · มือ 11 ใบ แบ่ง 3/3/5 · timer จัดไพ่ **25 วินาที คงที่ทุก Level** (ไม่ขยับตาม League แม้ League model จะนิยาม 330-150 วิไว้ — ค่านั้นไม่ถูกใช้แล้วในเกมออฟไลน์นี้ ยืนยันด้วยโค้ด) | `TIER_D_ARRANGE_TIME_MS` ใน `tierDSoloLocalRuntime.ts` |
| League / จำนวนบอท | Bronze(1-50)=1 บอท guided reveal · Silver-Gold(51-150)=1 บอท · Platinum-Elite(151-350)=2 บอท · Master+(351+)=3 บอท | `tierDLeague.ts` |
| Mission / ตัวคูณคะแนน | ปลดล็อกที่ **level 51+** เท่านั้น (Bronze ไม่มี) | `hasMissions()`/`hasHandMultiplier()` |
| Item (ใช้ได้ครั้งเดียวต่อ Match, ก่อน Ready เท่านั้น) | **SWAP** (สลับการ์ดจากกองจั่ว) / **SHUFFLE** (จั่วใหม่ทั้ง 11 ใบ) / **DOUBLE** (เลือก G1/G2/G3 คูณ 2) / **FREEZE** (ยืดเวลา) — **UNDO** ใช้ได้เฉพาะตอนฟาวล์เท่านั้น ไม่ใช่ item ปกติ | `unifiedTierRules.ts`, `index.tsx` |
| Milestone Token | เคลียร์ level **250** และ **500** ได้ **10,000 Token ครั้งเดียวต่อ level** (เคลมซ้ำไม่ได้ ไม่ว่าจะเคลียร์ผ่าน Rise หรือ Stack) | `claimTierDMilestone()` |
| Post-match Analysis (ฟรีทุกคน, มติ 2026-12-04) | หลังจบ Match/Duel ไม่ว่าแพ้หรือชนะ มีปุ่ม **MATCH ANALYSIS** เปิดได้ (ไม่ gate VIP เพราะ v1.0 ไม่มี concept VIP/login) — โชว์ arrangement จริง vs best-possible + ส่วนต่าง Mission/Combo | `TierDVIPAnalysis.tsx`, `tierDAnalysis.ts` |
| Personal Best | บอร์ด "PERSONAL BEST" ที่หน้า door entry (เวลาไวสุด/win streak ยาวสุด/คะแนนสูงสุด) อัปเดตเฉพาะตอนทำลายสถิติเดิมจริง | `DoorEntryTransition.tsx` |
| Rise Duel (level ≥ 1000) | เข้าอัตโนมัติแทน Solo เมื่อ level ครบ — Buy-in **1,000** + เดิมพัน 3 ดวล **200/300/500** หักล่วงหน้าตั้งแต่เข้า ต้องมี Token ≥ **2,000** (`TIER_D_DUEL_ENTRY_RESERVE`) ก่อนเข้าได้ | `tierDRiseDuel.ts`, `tierDDuelLocalRuntime.ts` |
| ผลดวล | ผู้เล่นชนะถ้าคะแนน **≥** คู่แข่ง (เสมอ = ผู้เล่นชนะ) · เงินรางวัลแบ่งตามสัดส่วนคะแนนจาก pot (เดิมพัน×2) ไม่ใช่ winner-take-all | `settleTierDDuel()` |
| Trade การ์ดหลังชนะดวล | ซื้อการ์ด 1 ใบจาก G1/G2 ของคู่แข่งที่แพ้ (ไม่รวม G3) ค่าธรรมเนียม **50** (หลังดวล 1) / **100** (หลังดวล 2) — ดวลที่ 3 ไม่มี trade (จบ Level แล้ว) | `tierDDuelExchangeFee()` |
| คู่ต่อสู้ Duel | level 1000-1999: Reaper/Crag/Cypher เรียง **อ่อน→แข็ง** ตามจริง (deterministic) · level ≥2000: Monarch + Soren Veyl + Four God สุ่ม 1 ตัว เรียง **สุ่ม** | `tierDDuelRoster()`, `orderTierDDuelOpponents()` |
| Stack mode | ปุ่มถูก **disable อัตโนมัติ** ทันทีที่ level ≥ 1000 (ไม่มี Duel sub-mode ของตัวเอง) | `mode-select.tsx` |
| ไม่มีทางออกไปแตะเน็ตเวิร์ก | เปิด Airplane Mode ทั้งเกมต้องเล่นได้ปกติ 100% ไม่มี error/ค้างจุดไหน | ยืนยันด้วย `OFFLINE_V1` |

## 1. Entry flow (ทำก่อนทุกครั้ง)

| # | ขั้นตอน | ผลที่ต้องได้ | ผล |
|---|---|---|---|
| 1.1 | เปิดแอปครั้งแรก (ล้าง AsyncStorage/ติดตั้งใหม่) → `/launch` | ไม่เจอหน้า sign-in/login เลย · ไปต่อ door cinematic ได้ตรง | |
| 1.2 | Door cinematic | เล่นจบเอง ไม่ค้าง · ไปหน้า `mode-select` | |
| 1.3 | หน้า `mode-select` | เห็น Level ปัจจุบัน, การ์ด **PLAY STACK** กับ **PLAY RISE**, ปุ่ม **LEVEL MAP** และ **Back** | |
| 1.4 | เปิด Airplane Mode ก่อนเข้าเกม | เกมเดินได้ปกติทุกจุดต่อจากนี้ (ไม่มี network call เลย) | |
| 1.5 | ปุ่ม LEVEL MAP | เปิดได้ไม่ crash (เช็คแค่ไม่พัง ไม่ต้องเทสละเอียด) | |

## 2. Rise Solo — Match 1 เต็ม phase (level < 51, Bronze)

| # | ขั้นตอน | ผลที่ต้องได้ | ผล |
|---|---|---|---|
| 2.1 | กด PLAY RISE จาก Level 1 | เข้าโต๊ะ Solo ตรง (ไม่ผ่าน Duel) · เห็นบอท 1 ตัว | |
| 2.2 | Timer จัดไพ่ | เริ่มนับ **25 วินาที** ทันที | |
| 2.3 | ปุ่ม Item 4 ปุ่ม | SWAP / SHUFFLE / DOUBLE / FREEZE กดได้ก่อน Ready เท่านั้น ใช้แล้วปุ่มเดิมกดซ้ำไม่ได้ (เหลือ ×0) | |
| 2.4 | ไม่มี Mission | ไม่มีแถบ Mission บนจอ (Bronze ไม่มี Mission) | |
| 2.5 | tap-to-swap จัดไพ่ 3/3/5 | จัดได้ครบ กด READY ไม่ขึ้น error ถ้า G1≤G2≤G3 | |
| 2.6 | หมดเวลาโดยไม่กด Ready | ระบบล็อก arrangement ปัจจุบันให้อัตโนมัติ (ไม่ค้าง ไม่ force foul ถ้าเรียงถูก) | |
| 2.7 | G1 → G2 → G3 หงายไล่กัน | แต้มสะสมถูกต้องตาม pile base score (4/6/8) | |
| 2.8 | ฟาวล์ (จัดผิดลำดับ G1>G2 หรือ G2>G3 แล้วกด Ready) | โชว์สถานะฟาวล์ + ปุ่ม **UNDO - fix your arrangement** โผล่ · กด UNDO กลับไปจัดใหม่ได้ (ไม่เสีย item อื่น) | |
| 2.9 | จบ Match (G3 commit แล้ว) | เห็นปุ่ม **MATCH ANALYSIS** และปุ่มไปต่อ · กด MATCH ANALYSIS เปิดได้ทั้งตอนชนะ/แพ้ Match นี้ | |
| 2.10 | เปิด MATCH ANALYSIS | เห็น YOUR SCORE / BEST POSSIBLE / DIFFERENCE · แท็บ BEST ARRANGEMENT โชว์ไพ่จริงของเราถูกต้อง (ไม่ใช่ของบอท) · แท็บ WHY THIS IS BETTER ไม่ crash | |
| 2.11 | ปิด Analysis กลับมาหน้าเดิม | กลับมาที่ปุ่มไปต่อ ไม่หลุด phase | |

## 3. Rise Solo — Match 2-3 + edge case

| # | ขั้นตอน | ผลที่ต้องได้ | ผล |
|---|---|---|---|
| 3.1 | เล่น Match 2-3 ให้จบ Level (ชนะหรือแพ้ก็ได้) | ตัวนับ Match ขึ้น 2/3 → 3/3 ถูกต้อง · คะแนนสะสม (`cumulativeScores`) ต่อกันข้าม Match | |
| 3.2 | จบ Level | หน้าผลสรุป Level ชนะ/แพ้ · ปุ่ม MATCH ANALYSIS ยังเลือกดูได้ทั้ง 3 Match ย้อนหลัง (สลับผ่านปุ่ม MATCH 1/2/3) | |
| 3.3 | kill แอปกลางๆ Match แล้วเปิดใหม่ | **ยอมรับว่าแพ้/จบ Level เดิมได้** (ไม่มี reconnect เหมือนออนไลน์) ไม่ crash ไม่ค้างหน้าขาว | |
| 3.4 | เล่นจนชนะ/แพ้ Level 50 → เข้า 51 | เริ่มเห็น Mission บนจอทันที (Silver league) | |
| 3.5 | ทำ Mission สำเร็จ | Round/Match result โชว์ Mission ✓ ถูกต้อง | |
| 3.6 | ใช้ item DOUBLE แล้วชนะกองที่เลือกคูณ | แต้ม pile นั้น ×2 จริง | |

## 4. Milestone & Personal Best

| # | ขั้นตอน | ผลที่ต้องได้ | ผล |
|---|---|---|---|
| 4.1 | เคลียร์ level 250 (เล่นจริงหรือ fast-forward ดูคำแนะนำ §7) | ได้ Token +10,000 ทันที ครั้งเดียว · เคลียร์ซ้ำ level 250 อีกรอบไม่ได้ Token เพิ่ม | |
| 4.2 | เคลียร์ level 500 | ได้ Token +10,000 อีกครั้ง (คนละ milestone กับ 250) | |
| 4.3 | ทำลายสถิติเวลาจัดไพ่เร็วสุด/win streak ยาวสุด | กลับมาหน้า door entry เห็นบอร์ด PERSONAL BEST อัปเดตค่าใหม่ | |
| 4.4 | เล่น Match ที่ไม่ทำลายสถิติ | บอร์ด PERSONAL BEST **ไม่เปลี่ยน** (ค่าเดิมยังอยู่) | |

## 5. Rise Duel (level ≥ 1000) — ⚠️ ต้อง fast-forward level ก่อนเทส ดู §7

| # | ขั้นตอน | ผลที่ต้องได้ | ผล |
|---|---|---|---|
| 5.1 | level ยังไม่ถึง 1000, Token < 2,000 | ปุ่ม PLAY RISE ที่ mode-select ยังพาไป Solo ตามปกติ (ยังไม่สลับเป็น Duel) | |
| 5.2 | level ≥ 1000 → mode-select | ปุ่ม PLAY STACK **เปลี่ยนเป็น disable** พร้อมข้อความ "Not available past Level 1000..." · PLAY RISE พาไปหน้า `duel.tsx` แทน | |
| 5.3 | เข้า Duel ด้วย Token < 2,000 | ถูกปฏิเสธเข้า พร้อมข้อความระบุยอดที่ต้องมี (2,000) | |
| 5.4 | เข้า Duel ด้วย Token ≥ 2,000 | หัก Buy-in 1,000 + เดิมพันดวล 1 (200) ทันที · เจอคู่ต่อสู้ตัวแรก (level<2000 = ตัวที่อ่อนสุดใน 3 ตัว) | |
| 5.5 | เล่น Duel 1 จนจบ (ชนะ) | เห็นหน้า **TRADE A CARD (fee 50)** · ปุ่ม CONFIRM TRADE disable ถ้า Token ไม่พอ | |
| 5.6 | กด CONFIRM TRADE | หัก 50 Token จริง · การ์ดสลับเข้ามืออย่างถูกต้อง (เฉพาะจาก G1/G2 ของคู่แข่งที่แพ้) | |
| 5.7 | ข้าม Trade (ไม่เลือกการ์ด) ไปดวล 2 | ไม่ถูกหัก Token · เดิมพันดวล 2 (300) หักทันทีตอนเริ่มดวลใหม่ | |
| 5.8 | แพ้ดวลใดดวลหนึ่ง | **ไม่จบ Level ทันที** — ยังไปดวลถัดไปต่อ (ถ้ามี) เพราะ Duel นับคะแนนสะสม ไม่ใช่ knock-out ต่อดวล (เช็คพฤติกรรมจริงให้ตรง ถ้าแพ้แล้ว level ไม่ขึ้นให้จดไว้เป็น FAIL) | |
| 5.9 | จบดวลที่ 3 (จบ Level) | เงินสุทธิ = ผลรวม `playerNet` ทั้ง 3 ดวล (อาจบวกหรือลบ) · MATCH ANALYSIS เปิดได้ทั้ง 3 ดวล | |
| 5.10 | level ขึ้นถึง 2000 (ถ้าทำได้) | คู่ต่อสู้เปลี่ยนเป็น Monarch + Soren Veyl + Four God สุ่ม 1 ตัว · ลำดับคู่ต่อสู้ **สุ่มใหม่** ไม่ fix อ่อน→แข็งแล้ว | |

## 6. Stack mode (เช็คแบบย่อ — ไม่ใช่งานหลักของรอบนี้)

| # | ขั้นตอน | ผลที่ต้องได้ | ผล |
|---|---|---|---|
| 6.1 | กด PLAY STACK จาก mode-select | เข้าโต๊ะ puzzle ได้ ไม่ crash | |
| 6.2 | เคลียร์ด่าน Stack | level counter เดียวกับ Rise ขยับขึ้นจริง (เช็คที่ mode-select ตอนกลับมา) | |
| 6.3 | เคลียร์ level 250/500 ผ่าน Stack | ได้ Token milestone เหมือน §4.1-4.2 (ใช้ pool เดียวกัน เคลมซ้ำผ่าน Rise ไม่ได้อีก) | |
| 6.4 | Stack ที่ level ≥ 1000 | เพดานหยุดที่ 999 เสมอ (ไม่มี Duel sub-mode ของตัวเอง) | |

## 7. วิธี fast-forward level สำหรับเทส §4-5 (ไม่ต้องไล่เล่นจาก level 1)

ไล่เล่นจริงจาก level 1 ถึง 1000+ ใช้เวลานานเกินจะ QA ได้จริง ให้ลุงเยาะทำวิธีใดวิธีหนึ่ง:
- **แก้ AsyncStorage ตรงด้วย debugger** (React Native Debugger / Flipper / Reactotron ถ้ามีต่ออยู่): หา key ของ `playerStore` แล้วแก้ `tierDSolo.level` ให้เป็น 249 / 499 / 999 / 1999 ตามจุดที่จะเทส แล้ว reload แอป
- **แก้ชั่วคราวในโค้ด** (`playerStore.ts`'s ค่า default level เริ่มต้น หรือเพิ่ม `if (__DEV__) ...` ชั่วคราวให้ตั้ง level ได้จาก UI) **ต้อง revert ก่อน build APK จริงเสมอ** — ห้ามหลุดไปใน production build
- ไม่ว่าวิธีไหน **ต้องตั้ง Token ให้พอด้วย** (≥ 2,000 สำหรับ §5, ไม่ต้องสนใจสำหรับ §4 เพราะ milestone แจกเอง)

## 8. Regression ที่ต้องไม่เกิด

- [ ] ไม่มีข้อความภาษาไทยในหน้าจอเกม (UI ต้องเป็นอังกฤษทั้งหมดตาม CLAUDE.md)
- [ ] ไม่มี error สีแดง / redbox / crash ตลอดทั้ง Entry → Solo → Duel → Analysis
- [ ] ไม่มีจุดไหนพยายามต่อเน็ต/ขึ้น "No internet" เลย (เทสซ้ำกับ Airplane Mode เปิดค้างตลอด)
- [ ] ไพ่ไม่ซ้ำกันบนโต๊ะ (11 ใบของผู้เล่น + ไพ่กองกลางของทุกกอง)
- [ ] AI จัดไพ่ไม่ผิดลำดับ (G1 ≤ G2 ≤ G3) ตอนหงาย
- [ ] Token ไม่ติดลบที่จุดใดเลย (รวมช่วงเข้า Duel ที่หักล่วงหน้า)
- [ ] ไม่มีปุ่มซ้อนกัน 2 อัน (เคยพลาดที่ Mastermind กับปุ่ม `i`) — Rise ไม่มีปุ่ม `i` อยู่แล้ว แค่เช็คว่าไม่มีของแปลกซ้อน
- [ ] เสียงไม่หายกลางเกม (SFX การ์ด/ปุ่ม, BGM)
- [ ] กลับมาเปิดแอปใหม่ (kill + เปิดใหม่) Token/Level/Personal Best ตรงกับก่อนปิดเสมอ ไม่หายไม่ย้อน

## 9. บันทึกผล

| รายการ | ค่า |
|---|---|
| Token ก่อนเริ่มเทส | |
| Level ก่อนเริ่มเทส | |
| Token หลังเทส §2-4 (Solo) | |
| Token หลังเทส §5 (Duel) | |
| Personal Best ก่อน/หลัง | |
| รุ่นมือถือ / Android version | |

**สรุป:** ☐ PASS ทั้งหมด → พร้อม build signed RC ของ v1.0 (Rise + Stack ล้วน) · ☐ มี FAIL → จดเลขข้อ + อาการ + screenshot/วิดีโอ แล้วส่งให้ Claude ไล่แก้

| ข้อที่ FAIL | Level/Match ตอนเจอ | อาการ | มีรูป/วิดีโอ |
|---|---|---|---|
| | | | |
