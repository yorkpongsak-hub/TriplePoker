// stackEngine.golden.test.ts
// Golden/characterization test: เทียบผลลัพธ์ของ TypeScript port (../*.ts) กับ Stack module ต้นฉบับ
// แบบ verbatim ที่เก็บไว้ใน __fixtures__/stackOriginalBundle.js (ไฟล์เดียวกับใน
// docs/reference/stack_prototype.html เป๊ะ แค่เพิ่ม `module.exports = Stack;` ต่อท้ายให้ require() ได้
// ห้ามแก้ fixture ไฟล์นี้เด็ดขาด — ถ้าผลไม่ตรงกัน แปลว่า port มีบั๊ก ไม่ใช่ fixture ผิด

import * as Port from '../index'

// eslint-disable-next-line @typescript-eslint/no-var-requires
const Original = require('../__fixtures__/stackOriginalBundle.js')
// eslint-disable-next-line @typescript-eslint/no-var-requires
const OriginalWithInternals = require('../__fixtures__/stackOriginalBundleWithInternals.js')

jest.setTimeout(120000)

const SALTS = ['salt-aaa111', 'salt-bbb222']
const LEVELS_TO_CHECK = [
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20,
  21, 22, 23, 24, 25, 26, 27, 28, 29, 30,
  50, 99, 100, 101, 250, 300, 600, 601, 999, 1000, 1500, 1801, 2000, 3001,
]
const DAILY_DATES = [
  new Date('2026-01-01T00:00:00Z'),
  new Date('2026-03-15T12:00:00Z'),
  new Date('2026-06-30T23:59:00Z'),
  new Date('2026-09-05T00:00:00Z'),
  new Date('2026-12-25T06:00:00Z'),
]

describe('Stack engine golden test — ต้องตรงกับ stack_prototype.html เป๊ะ', () => {
  test('LAYOUTS ทั้ง 6 ตรงกันทุก slot', () => {
    expect(Port.LAYOUTS.length).toBe(Original.LAYOUTS.length)
    Port.LAYOUTS.forEach((layout, i) => {
      expect(layout.key).toBe(Original.LAYOUTS[i].key)
      expect(layout.slots()).toEqual(Original.LAYOUTS[i].slots())
    })
  })

  test('jokersForLevel / setsForLevel / targetWinRate / layoutFor ตรงกันตาม sample เลเวล', () => {
    for (const level of LEVELS_TO_CHECK) {
      expect(Port.jokersForLevel(level)).toBe(Original.jokersForLevel(level))
      expect(Port.setsForLevel(level)).toBe(Original.setsForLevel(level))
      expect(Port.targetWinRate(level)).toBeCloseTo(Original.targetWinRate(level), 10)
      expect(Port.layoutFor(level)).toBe(Original.layoutFor(level))
    }
  })

  test('isRandomLevel ตรงกันทุก salt x เลเวล', () => {
    for (const salt of SALTS) {
      for (const level of LEVELS_TO_CHECK) {
        expect(Port.isRandomLevel(level, salt)).toBe(Original.isRandomLevel(level, salt))
      }
      expect(Port.isRandomLevel(5, undefined)).toBe(Original.isRandomLevel(5, undefined))
    }
  })

  // มติลุงเยาะ 2026-12-05: Endless mode (level > 100) เปลี่ยนไปใช้ Layout อินทรีย์สุ่มใหม่ (ดู
  // organicLayout.ts) แทน 6 LAYOUTS เดิม — ตั้งใจให้ "ไม่ตรง" กับ Original ต้นฉบับอีกต่อไปสำหรับช่วงนี้
  // (100 เลเวลแรกยังต้องตรงเป๊ะเหมือนเดิมไม่เปลี่ยน) แยกเช็คเป็น 2 ส่วนตามขอบเขตที่เปลี่ยนจริง
  const FIXED_LEVELS = LEVELS_TO_CHECK.filter(l => l <= 100)
  const ENDLESS_LEVELS = LEVELS_TO_CHECK.filter(l => l > 100)

  test.each(SALTS)('getLevel(L, %s) ตรงกับ Original ทุกเลเวล <=100 (ตารางคงที่ ไม่เปลี่ยน)', salt => {
    for (const level of FIXED_LEVELS) {
      const ours = Port.getLevel(level, salt)
      const theirs = Original.getLevel(level, salt)
      expect(ours).toEqual(theirs)
    }
  })

  test.each(SALTS)('getLevel(L, %s) เลเวล Endless (>100) ใช้ Layout อินทรีย์ใหม่ ไม่ใช่ของ Original แล้ว', salt => {
    for (const level of ENDLESS_LEVELS) {
      const ours = Port.getLevel(level, salt)
      expect(ours.layout).toBe(-1) // -1 = รูปทรงอินทรีย์ ไม่ใช่ 1 ใน 6 LAYOUTS คงที่
      expect(ours.slots.length).toBe(56)
      expect(ours.board.length).toBe(56)
    }
  })

  test.each(DAILY_DATES.map(d => d.toISOString()))('getDailyLevel ตรงกัน (%s)', iso => {
    const date = new Date(iso)
    const ours = Port.getDailyLevel(date)
    const theirs = Original.getDailyLevel(date)
    expect(ours).toEqual(theirs)
  })

  test('scorePile ตรงกันบนมือสุ่มหลายแบบ (คู่/สี/สเตรท/ควอด/Joker wild)', () => {
    const { buildDeck, makeJoker } = Port
    const deckA = buildDeck('A')
    const byKey = (id: string) => deckA.find(c => c.id === id)!
    const samples: Array<{ pile: any[]; community: any[]; target: number }> = [
      { pile: [byKey('A-14s'), byKey('A-14h'), byKey('A-14d')], community: [byKey('A-2c'), byKey('A-3c')], target: 0 },
      { pile: [byKey('A-2s'), byKey('A-3h'), byKey('A-4d')], community: [byKey('A-5c'), byKey('A-6c')], target: 1000000 },
      { pile: [makeJoker(1), byKey('A-14h'), byKey('A-14d')], community: [byKey('A-14c'), byKey('A-2c')], target: 0 },
      { pile: [byKey('A-9s'), byKey('A-10s'), byKey('A-11s')], community: [byKey('A-12s'), byKey('A-13s')], target: 0 },
    ]
    for (const { pile, community, target } of samples) {
      const ours = Port.scorePile(pile, community, target)
      const theirs = Original.scorePile(pile, community, target)
      expect(ours).toEqual(theirs)
    }
  })

  test('freeChecker ตรงกันทุก layout บน present mask สุ่มหลายแบบ', () => {
    for (const layout of Port.LAYOUTS) {
      const slots = layout.slots()
      const ourCheck = Port.freeChecker(slots)
      const theirCheck = Original.freeChecker(slots)
      const n = slots.length
      const masks = [
        new Uint8Array(n).fill(1),
        new Uint8Array(n).fill(0),
        new Uint8Array(n).map((_, i) => (i % 2 === 0 ? 1 : 0)),
        new Uint8Array(n).map((_, i) => (i % 3 === 0 ? 1 : 0)),
      ]
      for (const mask of masks) {
        for (let i = 0; i < n; i++) {
          expect(ourCheck(mask, i)).toBe(theirCheck(mask, i))
        }
      }
    }
  })

  test('quickSolve ตรงกันบนบอร์ดที่สุ่มได้จริงจาก getLevel หลายเลเวล', () => {
    const levelsForSolve = [1, 5, 15, 30, 101, 300, 601, 1000, 1801]
    for (const level of levelsForSolve) {
      const board = Port.getLevel(level, SALTS[0])
      expect(Port.quickSolve(board, 50000)).toBe(OriginalWithInternals.quickSolve(board, 50000))
    }
  })
})
