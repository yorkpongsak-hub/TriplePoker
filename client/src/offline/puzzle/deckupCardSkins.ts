// client/src/offline/puzzle/deckupCardSkins.ts
// หน้าไพ่ภาพจริงจากโปรเจค DeckUp (Poker-Tower) ใช้เฉพาะโหมด Stack (Tier D) — มติลุงเยาะ 2026-12-06
// (รอบห้า): แทนที่หน้าไพ่ vector เดิม (Card component) ด้วยภาพจาก 3 skin ของ DeckUp สุ่มเลือก 1 skin ต่อ
// เลเวล ใช้ทั้งกระดานเดียวกัน ไม่ซ้ำกับ skin ของเลเวลก่อนหน้า (pickNextSkinForLevel) — ต้อง require()
// แบบ static ทีละไฟล์เท่านั้น (Metro bundler ไม่รองรับ path แบบ dynamic string) ไฟล์นี้จึงลิสต์ตรงๆ ทั้ง 156
// ไฟล์ — ไพ่หลังและ Joker ยังใช้ของเดิม (Card variant="back" / JokerFace) ไม่เปลี่ยน เพราะ DeckUp ไม่มี asset
// Joker ที่ธีมตรงกับไพ่สำรับมาตรฐาน
import type { ImageSourcePropType } from 'react-native'
import type { StackCard } from './cards'

export type DeckupSkin = 'classic' | 'minimal' | 'premium'
export const DECKUP_SKINS: DeckupSkin[] = ['classic', 'minimal', 'premium']

const SUIT_LETTER: Record<number, string> = { 0: 's', 1: 'h', 2: 'd', 3: 'c' }
const RANK_PREFIX: Record<number, string> = {
  2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', 9: '9', 10: '10',
  11: 'j', 12: 'q', 13: 'k', 14: 'a',
}

const classicFaces: Record<string, ImageSourcePropType> = {
  '2c': require('../../../assets/cards/deckup/classic/2c.png'),
  '2d': require('../../../assets/cards/deckup/classic/2d.png'),
  '2h': require('../../../assets/cards/deckup/classic/2h.png'),
  '2s': require('../../../assets/cards/deckup/classic/2s.png'),
  '3c': require('../../../assets/cards/deckup/classic/3c.png'),
  '3d': require('../../../assets/cards/deckup/classic/3d.png'),
  '3h': require('../../../assets/cards/deckup/classic/3h.png'),
  '3s': require('../../../assets/cards/deckup/classic/3s.png'),
  '4c': require('../../../assets/cards/deckup/classic/4c.png'),
  '4d': require('../../../assets/cards/deckup/classic/4d.png'),
  '4h': require('../../../assets/cards/deckup/classic/4h.png'),
  '4s': require('../../../assets/cards/deckup/classic/4s.png'),
  '5c': require('../../../assets/cards/deckup/classic/5c.png'),
  '5d': require('../../../assets/cards/deckup/classic/5d.png'),
  '5h': require('../../../assets/cards/deckup/classic/5h.png'),
  '5s': require('../../../assets/cards/deckup/classic/5s.png'),
  '6c': require('../../../assets/cards/deckup/classic/6c.png'),
  '6d': require('../../../assets/cards/deckup/classic/6d.png'),
  '6h': require('../../../assets/cards/deckup/classic/6h.png'),
  '6s': require('../../../assets/cards/deckup/classic/6s.png'),
  '7c': require('../../../assets/cards/deckup/classic/7c.png'),
  '7d': require('../../../assets/cards/deckup/classic/7d.png'),
  '7h': require('../../../assets/cards/deckup/classic/7h.png'),
  '7s': require('../../../assets/cards/deckup/classic/7s.png'),
  '8c': require('../../../assets/cards/deckup/classic/8c.png'),
  '8d': require('../../../assets/cards/deckup/classic/8d.png'),
  '8h': require('../../../assets/cards/deckup/classic/8h.png'),
  '8s': require('../../../assets/cards/deckup/classic/8s.png'),
  '9c': require('../../../assets/cards/deckup/classic/9c.png'),
  '9d': require('../../../assets/cards/deckup/classic/9d.png'),
  '9h': require('../../../assets/cards/deckup/classic/9h.png'),
  '9s': require('../../../assets/cards/deckup/classic/9s.png'),
  '10c': require('../../../assets/cards/deckup/classic/10c.png'),
  '10d': require('../../../assets/cards/deckup/classic/10d.png'),
  '10h': require('../../../assets/cards/deckup/classic/10h.png'),
  '10s': require('../../../assets/cards/deckup/classic/10s.png'),
  'jc': require('../../../assets/cards/deckup/classic/jc.png'),
  'jd': require('../../../assets/cards/deckup/classic/jd.png'),
  'jh': require('../../../assets/cards/deckup/classic/jh.png'),
  'js': require('../../../assets/cards/deckup/classic/js.png'),
  'qc': require('../../../assets/cards/deckup/classic/qc.png'),
  'qd': require('../../../assets/cards/deckup/classic/qd.png'),
  'qh': require('../../../assets/cards/deckup/classic/qh.png'),
  'qs': require('../../../assets/cards/deckup/classic/qs.png'),
  'kc': require('../../../assets/cards/deckup/classic/kc.png'),
  'kd': require('../../../assets/cards/deckup/classic/kd.png'),
  'kh': require('../../../assets/cards/deckup/classic/kh.png'),
  'ks': require('../../../assets/cards/deckup/classic/ks.png'),
  'ac': require('../../../assets/cards/deckup/classic/ac.png'),
  'ad': require('../../../assets/cards/deckup/classic/ad.png'),
  'ah': require('../../../assets/cards/deckup/classic/ah.png'),
  'as': require('../../../assets/cards/deckup/classic/as.png'),
}

const minimalFaces: Record<string, ImageSourcePropType> = {
  '2c': require('../../../assets/cards/deckup/minimal/2c.png'),
  '2d': require('../../../assets/cards/deckup/minimal/2d.png'),
  '2h': require('../../../assets/cards/deckup/minimal/2h.png'),
  '2s': require('../../../assets/cards/deckup/minimal/2s.png'),
  '3c': require('../../../assets/cards/deckup/minimal/3c.png'),
  '3d': require('../../../assets/cards/deckup/minimal/3d.png'),
  '3h': require('../../../assets/cards/deckup/minimal/3h.png'),
  '3s': require('../../../assets/cards/deckup/minimal/3s.png'),
  '4c': require('../../../assets/cards/deckup/minimal/4c.png'),
  '4d': require('../../../assets/cards/deckup/minimal/4d.png'),
  '4h': require('../../../assets/cards/deckup/minimal/4h.png'),
  '4s': require('../../../assets/cards/deckup/minimal/4s.png'),
  '5c': require('../../../assets/cards/deckup/minimal/5c.png'),
  '5d': require('../../../assets/cards/deckup/minimal/5d.png'),
  '5h': require('../../../assets/cards/deckup/minimal/5h.png'),
  '5s': require('../../../assets/cards/deckup/minimal/5s.png'),
  '6c': require('../../../assets/cards/deckup/minimal/6c.png'),
  '6d': require('../../../assets/cards/deckup/minimal/6d.png'),
  '6h': require('../../../assets/cards/deckup/minimal/6h.png'),
  '6s': require('../../../assets/cards/deckup/minimal/6s.png'),
  '7c': require('../../../assets/cards/deckup/minimal/7c.png'),
  '7d': require('../../../assets/cards/deckup/minimal/7d.png'),
  '7h': require('../../../assets/cards/deckup/minimal/7h.png'),
  '7s': require('../../../assets/cards/deckup/minimal/7s.png'),
  '8c': require('../../../assets/cards/deckup/minimal/8c.png'),
  '8d': require('../../../assets/cards/deckup/minimal/8d.png'),
  '8h': require('../../../assets/cards/deckup/minimal/8h.png'),
  '8s': require('../../../assets/cards/deckup/minimal/8s.png'),
  '9c': require('../../../assets/cards/deckup/minimal/9c.png'),
  '9d': require('../../../assets/cards/deckup/minimal/9d.png'),
  '9h': require('../../../assets/cards/deckup/minimal/9h.png'),
  '9s': require('../../../assets/cards/deckup/minimal/9s.png'),
  '10c': require('../../../assets/cards/deckup/minimal/10c.png'),
  '10d': require('../../../assets/cards/deckup/minimal/10d.png'),
  '10h': require('../../../assets/cards/deckup/minimal/10h.png'),
  '10s': require('../../../assets/cards/deckup/minimal/10s.png'),
  'jc': require('../../../assets/cards/deckup/minimal/jc.png'),
  'jd': require('../../../assets/cards/deckup/minimal/jd.png'),
  'jh': require('../../../assets/cards/deckup/minimal/jh.png'),
  'js': require('../../../assets/cards/deckup/minimal/js.png'),
  'qc': require('../../../assets/cards/deckup/minimal/qc.png'),
  'qd': require('../../../assets/cards/deckup/minimal/qd.png'),
  'qh': require('../../../assets/cards/deckup/minimal/qh.png'),
  'qs': require('../../../assets/cards/deckup/minimal/qs.png'),
  'kc': require('../../../assets/cards/deckup/minimal/kc.png'),
  'kd': require('../../../assets/cards/deckup/minimal/kd.png'),
  'kh': require('../../../assets/cards/deckup/minimal/kh.png'),
  'ks': require('../../../assets/cards/deckup/minimal/ks.png'),
  'ac': require('../../../assets/cards/deckup/minimal/ac.png'),
  'ad': require('../../../assets/cards/deckup/minimal/ad.png'),
  'ah': require('../../../assets/cards/deckup/minimal/ah.png'),
  'as': require('../../../assets/cards/deckup/minimal/as.png'),
}

const premiumFaces: Record<string, ImageSourcePropType> = {
  '2c': require('../../../assets/cards/deckup/premium/2c.png'),
  '2d': require('../../../assets/cards/deckup/premium/2d.png'),
  '2h': require('../../../assets/cards/deckup/premium/2h.png'),
  '2s': require('../../../assets/cards/deckup/premium/2s.png'),
  '3c': require('../../../assets/cards/deckup/premium/3c.png'),
  '3d': require('../../../assets/cards/deckup/premium/3d.png'),
  '3h': require('../../../assets/cards/deckup/premium/3h.png'),
  '3s': require('../../../assets/cards/deckup/premium/3s.png'),
  '4c': require('../../../assets/cards/deckup/premium/4c.png'),
  '4d': require('../../../assets/cards/deckup/premium/4d.png'),
  '4h': require('../../../assets/cards/deckup/premium/4h.png'),
  '4s': require('../../../assets/cards/deckup/premium/4s.png'),
  '5c': require('../../../assets/cards/deckup/premium/5c.png'),
  '5d': require('../../../assets/cards/deckup/premium/5d.png'),
  '5h': require('../../../assets/cards/deckup/premium/5h.png'),
  '5s': require('../../../assets/cards/deckup/premium/5s.png'),
  '6c': require('../../../assets/cards/deckup/premium/6c.png'),
  '6d': require('../../../assets/cards/deckup/premium/6d.png'),
  '6h': require('../../../assets/cards/deckup/premium/6h.png'),
  '6s': require('../../../assets/cards/deckup/premium/6s.png'),
  '7c': require('../../../assets/cards/deckup/premium/7c.png'),
  '7d': require('../../../assets/cards/deckup/premium/7d.png'),
  '7h': require('../../../assets/cards/deckup/premium/7h.png'),
  '7s': require('../../../assets/cards/deckup/premium/7s.png'),
  '8c': require('../../../assets/cards/deckup/premium/8c.png'),
  '8d': require('../../../assets/cards/deckup/premium/8d.png'),
  '8h': require('../../../assets/cards/deckup/premium/8h.png'),
  '8s': require('../../../assets/cards/deckup/premium/8s.png'),
  '9c': require('../../../assets/cards/deckup/premium/9c.png'),
  '9d': require('../../../assets/cards/deckup/premium/9d.png'),
  '9h': require('../../../assets/cards/deckup/premium/9h.png'),
  '9s': require('../../../assets/cards/deckup/premium/9s.png'),
  '10c': require('../../../assets/cards/deckup/premium/10c.png'),
  '10d': require('../../../assets/cards/deckup/premium/10d.png'),
  '10h': require('../../../assets/cards/deckup/premium/10h.png'),
  '10s': require('../../../assets/cards/deckup/premium/10s.png'),
  'jc': require('../../../assets/cards/deckup/premium/jc.png'),
  'jd': require('../../../assets/cards/deckup/premium/jd.png'),
  'jh': require('../../../assets/cards/deckup/premium/jh.png'),
  'js': require('../../../assets/cards/deckup/premium/js.png'),
  'qc': require('../../../assets/cards/deckup/premium/qc.png'),
  'qd': require('../../../assets/cards/deckup/premium/qd.png'),
  'qh': require('../../../assets/cards/deckup/premium/qh.png'),
  'qs': require('../../../assets/cards/deckup/premium/qs.png'),
  'kc': require('../../../assets/cards/deckup/premium/kc.png'),
  'kd': require('../../../assets/cards/deckup/premium/kd.png'),
  'kh': require('../../../assets/cards/deckup/premium/kh.png'),
  'ks': require('../../../assets/cards/deckup/premium/ks.png'),
  'ac': require('../../../assets/cards/deckup/premium/ac.png'),
  'ad': require('../../../assets/cards/deckup/premium/ad.png'),
  'ah': require('../../../assets/cards/deckup/premium/ah.png'),
  'as': require('../../../assets/cards/deckup/premium/as.png'),
}

const SKIN_FACES: Record<DeckupSkin, Record<string, ImageSourcePropType>> = {
  classic: classicFaces,
  minimal: minimalFaces,
  premium: premiumFaces,
}

export function getDeckupCardSource(skin: DeckupSkin, card: StackCard): ImageSourcePropType {
  const key = `${RANK_PREFIX[card.rank]}${SUIT_LETTER[card.suit]}`
  return SKIN_FACES[skin][key]
}

// สุ่ม skin ต่อเลเวล ไม่ซ้ำกับเลเวลก่อนหน้า (module-level เก็บค่าล่าสุดไว้ในหน่วยความจำแอป พอสำหรับ
// "แต่ละเลเวลไม่ซ้ำกัน" ที่ลุงเยาะต้องการ — ไม่ต้องผูก AsyncStorage เพราะเป็นแค่ความสวยงาม ไม่ใช่ progression)
let lastSkin: DeckupSkin | null = null
export function pickNextSkinForLevel(): DeckupSkin {
  const pool = lastSkin ? DECKUP_SKINS.filter(s => s !== lastSkin) : DECKUP_SKINS
  const picked = pool[Math.floor(Math.random() * pool.length)]
  lastSkin = picked
  return picked
}
