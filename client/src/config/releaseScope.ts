/**
 * Store-facing release gates. Features outside the approved launch scope stay
 * hidden unless a non-production build opts in explicitly.
 */
export const RELEASE_SCOPE = Object.freeze({
  arena: process.env.EXPO_PUBLIC_ARENA_ENABLED === 'true',
  sovereign: process.env.EXPO_PUBLIC_SOVEREIGN_ENABLED === 'true',
  vipPlus: process.env.EXPO_PUBLIC_VIP_PLUS_ENABLED === 'true',
})

// มติลุงเยาะ 2026-12-02 — v1.0 ship แบบออฟไลน์ล้วน (Tier D / Rise เท่านั้น) เพราะ Supabase org
// ถูก pause (invoice ค้าง) และ Railway ถูกยกเลิก ไม่มี backend ให้พึ่งได้เลยตอนนี้ — โค้ด
// Initiate/Adept/Mastermind/High Noble ยังอยู่ครบ แค่ปิดทางเข้าไว้ก่อน รอเปิดเป็น paid
// multiplayer ทีหลัง สวิตช์ตัวเดียวนี้คุมทุกจุด ปิดกลับคืนได้ง่ายๆ แค่เปลี่ยนเป็น false
export const OFFLINE_V1 = true
