// app/(tabs)/index.tsx
// Redirect root URL ไป Lobby (auth guard ใน (home) จะตรวจ session ต่อ)
import { Redirect } from 'expo-router'
import { OFFLINE_V1 } from '../../src/config/releaseScope'

// มติลุงเยาะ: v1.0 ออฟไลน์ล้วน ตัดหน้า onboarding "First Moves" (launch.tsx's บังคับเล่น Practice
// 2 แมตช์ก่อนถึงจะเห็นปุ่มเข้า Tier D) ออกจาก flow เข้าเกม — เข้าแอปแล้วไปหน้า Open the Door ตรงเลย
// launch.tsx/duel.tsx/src/launch/* ยังอยู่ครบเผื่อใช้ภายหลัง (เปลี่ยนแค่ทางเข้า ไม่ได้ลบไฟล์)
export default function RootIndex() {
  return <Redirect href={OFFLINE_V1 ? '/game/tier-d/entry' : '/launch'} />
}
