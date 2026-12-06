// organicLayout.ts
// ระบบสุ่มรูปทรงกระดาน "อินทรีย์" (Organic Flood-Fill) ของ Stack engine — ของใหม่ทั้งหมด (ไม่ใช่พอร์ตจาก
// prototype) ใช้เฉพาะ Endless mode (level >= 101) แทนที่ 6 LAYOUTS คงที่ใน layout.ts (100 เลเวลแรกยังใช้
// LAYOUTS เดิมไม่เปลี่ยน ห้ามแตะ) — มติลุงเยาะ 2026-12-05 (ต่อจาก Full System grid generator ที่คุยกันไว้)
//
// กฎโครงสร้าง: ชั้น z=0 (deck B) คือฐาน งอกเป็นก้อนอินทรีย์ขนาด 28 ช่องพอดี (เลข 28 ผูกตายตัวกับจำนวนไพ่ deck
// B ที่เหลือจริงหลังหัก AI 2 คนกลุ่ม B ใน generator.ts — ห้ามเปลี่ยน) ชั้นถัดไป (z=1+, deck A) วางได้เฉพาะ
// ตำแหน่งที่มีไพ่ชั้นล่าง "รองรับ" ครบ 4 ใบเป็นบล็อก 2x2 เท่านั้น (กฎ Mahjong solitaire จริง) — เลือกกฎนี้
// เพราะพิสูจน์แล้วว่า freeChecker/coverMap เดิม (ดู layout.ts) รับประกันเล่นจบได้ทางเรขาคณิต 100% โดย
// อัตโนมัติ (ไพ่ปลายแถวทุกใบว่างด้านนั้นเสมอ เพราะ array เพื่อนบ้านว่าง .every()===true) ไม่ต้องจำลองลำดับ
// หยิบย้อนกลับเพิ่มเหมือนที่เคยคิดไว้ตอนแรก
//
// พิกัด: cell (cx,cy) ของ layer z แปลงเป็นพิกัดดิบ x=2*cx+z, y=2*cy+z (บันไดเยื้องทแยงทีละ 1 หน่วยต่อชั้น)
// ให้ชั้นบนนั่งคร่อมรอยต่อไพ่ 4 ใบด้านล่างพอดี — พิสูจน์ด้วยมือแล้วว่าตรงกับ coverMap/neighborMap เดิมเป๊ะ
import { type StackDeckLetter } from './cards'
import type { StackSlot } from './layout'

const B_COUNT = 28
const A_COUNT = 28
const MAX_LAYERS = 8

// (rows, cols) ที่เป็นไปได้ — มติลุงเยาะ 2026-12-06 (รอบสอง): จำกัดเหลือ 4 ขนาดพอดี เป็น full factorial ของ
// คอลัมน์ {5,6} × แถว {6,7} เท่านั้น (ตัด 5 แถวออกทั้งหมด — เดิมมี [5,6]=5 แถว/6 คอลัมน์ด้วย) พื้นที่ต่อขนาด
// 30/35/36/42 ช่อง ทุกค่า ≥ 28 ช่องที่ฐานต้องใช้เสมอ (B_COUNT) ส่วนที่เหลือเป็นช่องว่างเผื่อ (slack) ให้ก้อน
// อินทรีย์มีขอบไม่เรียบตามปกติ
const BASE_BOUNDS: Array<[number, number]> = [[7, 5], [6, 5], [6, 6], [7, 6]]

function neighborsOf(key: string): string[] {
  const [cx, cy] = key.split(',').map(Number)
  return [`${cx - 1},${cy}`, `${cx + 1},${cy}`, `${cx},${cy - 1}`, `${cx},${cy + 1}`]
}

/** งอกก้อนอินทรีย์จาก candidates จนครบ target ช่อง (หรือ candidates หมดก่อน คืนเท่าที่ได้) — ถ่วงน้ำหนักให้
 * frontier ที่มีเพื่อนบ้านถูกเลือกแล้วเยอะมีโอกาสถูกเลือกก่อน กันรูปทรงงอกเป็นหนวดเรียวยาว ได้ก้อนกลมอวบ
 * แบบ Mahjong turtle จริงแทน */
function growFootprint(candidates: Set<string>, target: number, random: () => number): Set<string> {
  const chosen = new Set<string>()
  if (target <= 0 || !candidates.size) return chosen
  const pool = [...candidates]
  const start = pool[Math.floor(random() * pool.length)]
  chosen.add(start)
  const frontier = new Set<string>()
  const offerNeighbors = (key: string) => {
    for (const n of neighborsOf(key)) if (candidates.has(n) && !chosen.has(n)) frontier.add(n)
  }
  offerNeighbors(start)
  while (chosen.size < target && frontier.size > 0) {
    const options = [...frontier]
    const weights = options.map(key => 1 + neighborsOf(key).filter(n => chosen.has(n)).length * 3)
    const total = weights.reduce((a, b) => a + b, 0)
    let roll = random() * total
    let pickIndex = options.length - 1
    for (let i = 0; i < options.length; i++) {
      roll -= weights[i]
      if (roll <= 0) { pickIndex = i; break }
    }
    const pick = options[pickIndex]
    frontier.delete(pick)
    chosen.add(pick)
    offerNeighbors(pick)
  }
  return chosen
}

/** ช่องของ layer ถัดไปที่ "วางได้" — ต้องมีไพ่ 4 ใบของ belowSet รองรับครบเป็นบล็อก 2x2 (กฎ Mahjong) */
function supportCandidates(belowSet: Set<string>): Set<string> {
  const anchors = new Set<string>()
  for (const key of belowSet) {
    const [cx, cy] = key.split(',').map(Number)
    anchors.add(`${cx - 1},${cy - 1}`); anchors.add(`${cx},${cy - 1}`)
    anchors.add(`${cx - 1},${cy}`); anchors.add(`${cx},${cy}`)
  }
  const result = new Set<string>()
  for (const key of anchors) {
    const [cx, cy] = key.split(',').map(Number)
    if (belowSet.has(`${cx},${cy}`) && belowSet.has(`${cx + 1},${cy}`) &&
        belowSet.has(`${cx},${cy + 1}`) && belowSet.has(`${cx + 1},${cy + 1}`)) result.add(key)
  }
  return result
}

/** สุ่มรูปทรงกระดานอินทรีย์หนึ่งครั้ง (ไม่มี retry ภายใน — ผู้เรียกจัดการ retry เอง เหมือน pattern เดิมของ
 * generator.ts's generateBoardWithRetries ที่ลองหลาย subSeed) คืน null ถ้าสุ่มแล้ววางไพ่ไม่ครบ 56 ใบพอดี
 * (28 ฐาน + 28 ชั้นบน) เช่น candidates หมดก่อนที่จะวางครบ */
export function generateOrganicSlots(random: () => number): StackSlot[] | null {
  const [rows, cols] = BASE_BOUNDS[Math.floor(random() * BASE_BOUNDS.length)]
  const baseCandidates = new Set<string>()
  for (let cy = 0; cy < rows; cy++) for (let cx = 0; cx < cols; cx++) baseCandidates.add(`${cx},${cy}`)
  const base = growFootprint(baseCandidates, B_COUNT, random)
  if (base.size !== B_COUNT) return null

  const slots: StackSlot[] = [...base].map(key => {
    const [cx, cy] = key.split(',').map(Number)
    return { x: 2 * cx, y: 2 * cy, z: 0, deck: 'B' as StackDeckLetter }
  })

  let remaining = A_COUNT
  let belowSet = base
  let z = 1
  while (remaining > 0) {
    if (z > MAX_LAYERS) return null
    const candidates = supportCandidates(belowSet)
    if (!candidates.size) return null
    // เอาเท่าที่มีให้มากที่สุดเสมอ (ไม่ใช่สัดส่วนคงที่) เพราะ "พื้นที่รองรับ" ของแต่ละชั้นถูกจำกัดโดยรูปทรง
    // ชั้นล่างอยู่แล้วตามธรรมชาติ (ยิ่งเก็บมากยิ่งเหลือฐานกว้างให้ชั้นถัดไปงอกต่อได้มาก) ยกเว้นชั้นสุดท้ายที่
    // ต้องตัดพอดีเท่า remaining ไม่เอาเกิน
    const layerTarget = Math.min(remaining, candidates.size)
    const layerSet = growFootprint(candidates, layerTarget, random)
    if (!layerSet.size) return null
    for (const key of layerSet) {
      const [cx, cy] = key.split(',').map(Number)
      slots.push({ x: 2 * cx + z, y: 2 * cy + z, z, deck: 'A' as StackDeckLetter })
    }
    remaining -= layerSet.size
    belowSet = layerSet
    z++
  }
  return slots
}
