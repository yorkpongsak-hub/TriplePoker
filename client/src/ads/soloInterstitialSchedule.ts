// soloInterstitialSchedule.ts
// ตารางเงื่อนไข "ควรโชว์ interstitial หลังชนะ level หรือยัง" ของ Rise/Stack (Tier D Solo ออฟไลน์)
// ใช้ร่วมกันทั้ง 2 โหมดเพราะแชร์ level counter เดียวกัน (ดู playerStore.ts's SoloProgressState)
// pure function ล้วน ไม่แตะ playerStore/React — เรียกจาก wiring layer (tierDSoloLocalRuntime.ts/
// stackSoloLocalRuntime.ts) แล้วให้ UI layer เป็นคนเรียก adProvider.showInterstitial() จริงตอน
// natural break (กดปุ่มออกจากหน้า Level Cleared) ไม่ใช่ขวางหน้า win overlay ตรงๆ

/** level ที่ควรเด้ง interstitial หลังชนะ: ไม่มีเลยช่วง 1-29, ตามด้วย threshold เฉพาะที่กำหนดไว้
 * (มติที่ล็อกไว้ก่อน Chunk 6) แล้วทุก level ตั้งแต่ 75 เป็นต้นไป */
const SPECIFIC_THRESHOLDS = new Set([30, 39, 47, 54, 60, 65, 69, 72, 74])

export function isInterstitialLevel(level: number): boolean {
  if (level >= 75) return true
  return SPECIFIC_THRESHOLDS.has(level)
}

/** ช่วงเวลาห่างขั้นต่ำระหว่าง interstitial แต่ละครั้ง — เลขเดียวกับกฎ "ห่างกัน ≥5 นาที" ของ
 * interstitial ฝั่งออนไลน์ (CLAUDE.md's Ads section) ให้ความถี่โฆษณาสม่ำเสมอกันทั้งแอป */
export const MIN_INTERSTITIAL_GAP_MS = 5 * 60 * 1000

// "Remove Ads" ใน SettingsModal.tsx ยังเป็น "Coming soon" ไม่มี IAP จริง — stub ไว้ false ก่อน
// ไม่แตะ playerStore/Settings (มติก่อนเริ่ม Chunk 6) รอผูก IAP จริงเป็นงานแยกทีหลัง
const REMOVE_ADS_PURCHASED = false

/** ตัดสินใจสุดท้ายว่าควรโชว์ interstitial ไหม — เรียกเฉพาะตอนชนะ level เท่านั้น (ไม่เรียกตอนแพ้)
 * now/lastInterstitialAt เป็น epoch ms ตรงกับ playerStore.ts's AdState.lastInterstitialAt */
export function shouldShowSoloInterstitial(input: { level: number; now: number; lastInterstitialAt: number | null }): boolean {
  if (REMOVE_ADS_PURCHASED) return false
  if (!isInterstitialLevel(input.level)) return false
  if (input.lastInterstitialAt !== null && input.now - input.lastInterstitialAt < MIN_INTERSTITIAL_GAP_MS) return false
  return true
}
