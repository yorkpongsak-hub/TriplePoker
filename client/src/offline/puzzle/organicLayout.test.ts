// organicLayout.test.ts
// เทสของ Layout อินทรีย์ใหม่ (Endless mode เท่านั้น — ดู comment หัวไฟล์ organicLayout.ts) ยืนยัน 2 เรื่อง
// ที่พัง 100% ไม่ได้: (1) นับไพ่ได้ A=28/B=28 เป๊ะทุกครั้งที่สุ่มสำเร็จ (2) เล่นจบได้จริงทางเรขาคณิต
// (ไพ่ทุกใบปลดได้หมดถ้าหยิบจากบนลงล่าง/นอกเข้าใน — ไม่มีทางติดตาย) อัตราสำเร็จต่อครั้งไม่จำเป็นต้องสูง
// เพราะผู้เรียกจริง (generator.ts's generateOrganicBoard) retry 20 subSeed อยู่แล้วต่อการสร้าง 1 บอร์ด
import { rng } from './rng'
import { generateOrganicSlots } from './organicLayout'
import { freeChecker } from './layout'
import { getLevel } from './levelSource'

describe('organicLayout: generateOrganicSlots', () => {
  it('every successful shape has exactly 28 deck-A + 28 deck-B slots, and is geometrically clearable', () => {
    let successes = 0
    for (let seed = 0; seed < 300; seed++) {
      const slots = generateOrganicSlots(rng(seed * 7919 + 13))
      if (!slots) continue
      successes++

      const aCount = slots.filter(s => s.deck === 'A').length
      const bCount = slots.filter(s => s.deck === 'B').length
      expect(aCount).toBe(28)
      expect(bCount).toBe(28)

      // จำลองหยิบไพ่ที่ "ว่าง" ทุกใบไปเรื่อยๆ จนไม่เหลือใบไหนว่างแล้ว — ถ้าหยิบได้ครบ 56 ใบ แปลว่าไม่มี
      // ทางติดตายทางเรขาคณิตเลย (ไม่ต้องสนลำดับผู้เล่นจริง แค่พิสูจน์ freeChecker ไม่ทำให้ใบไหนค้างตลอดกาล)
      const present = new Uint8Array(slots.length).fill(1)
      const isFree = freeChecker(slots)
      let removedTotal = 0
      for (let round = 0; round < slots.length; round++) {
        let removedThisRound = 0
        for (let i = 0; i < slots.length; i++) {
          if (present[i] && isFree(present, i)) { present[i] = 0; removedThisRound++; removedTotal++ }
        }
        if (removedThisRound === 0) break
      }
      expect(removedTotal).toBe(slots.length)
    }
    // อัตราสำเร็จจริงที่วัดได้ ~40% ต่อครั้ง (ชั้นบนบางทีไม่พอที่รองรับให้ครบ 28 ใบ) — ยอมรับได้เพราะมี retry
    expect(successes).toBeGreaterThan(50)
  })
})

describe('organicLayout: wired into Endless mode via levelSource.getLevel', () => {
  it('level 150 and 2500 (both Endless, > 100) resolve to an organic (non-fixed-layout) board', () => {
    const b150 = getLevel(150, undefined)
    const b2500 = getLevel(2500, undefined)
    expect(b150.layout).toBe(-1)
    expect(b2500.layout).toBe(-1)
    expect(b150.slots.length).toBe(56)
    expect(b2500.slots.length).toBe(56)
  })

  it('level 1-100 (fixed table) still resolve to one of the 6 original LAYOUTS, unaffected', () => {
    const b1 = getLevel(1, undefined)
    const b100 = getLevel(100, undefined)
    expect(b1.layout).toBeGreaterThanOrEqual(0)
    expect(b1.layout).toBeLessThanOrEqual(5)
    expect(b100.layout).toBeGreaterThanOrEqual(0)
    expect(b100.layout).toBeLessThanOrEqual(5)
  })
})
