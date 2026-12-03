// layout.ts
// Layout definitions + free/cover logic ของ Stack engine — พอร์ตตรงจาก
// docs/reference/stack_prototype.html's Stack module (LAYOUTS=q, coverMap=n0, freeChecker=K
// + internal slot-builder S/j และ neighbor map K0) ห้ามแก้ตัวเลขพิกัดใดๆ เพราะบอร์ดต้องตรงกับ
// bundle ต้นฉบับเป๊ะ (ยืนยันด้วย golden test ที่เทียบ LAYOUTS[i].slots() ตรงๆ กับต้นฉบับ)
//
// พิกัด: x/y เป็นหน่วย "ควอเตอร์การ์ด" (2 หน่วย = ครึ่งใบ, เลขคู่ = คอลัมน์/แถวจริง), z = ชั้นความสูง
// (z มากกว่า = อยู่บนกว่า). deck: 'A' อยู่ชั้น 1, 'B' อยู่ชั้น 0/2 ตาม layout เดิม

import type { StackDeckLetter } from './cards'

export interface StackSlot {
  x: number
  y: number
  z: number
  deck: StackDeckLetter
}

export interface StackLayout {
  key: string
  name: string
  tier: 'easy' | 'medium' | 'hard'
  slots: () => StackSlot[]
}

/** ขยายหลาย [y, [xs]] เป็น slot ที่ชั้น z/deck เดียวกัน */
function row(z: number, deck: StackDeckLetter, rows: Array<[number, number[]]>): StackSlot[] {
  return rows.flatMap(([y, xs]) => xs.map(x => ({ x, y, z, deck })))
}

/** จับคู่ y แต่ละตัวใน ys กับ x ชุดเดียวกันทั้งหมด (ย่อการเขียน [y,[xs]] ซ้ำๆ) */
function sameXForEachY(ys: number[], xs: number[]): Array<[number, number[]]> {
  return ys.map(y => [y, xs])
}

export const LAYOUTS: StackLayout[] = [
  {
    key: 'columns', name: 'Columns', tier: 'easy',
    slots: () => [
      ...row(0, 'B', sameXForEachY([0, 2, 4, 6, 8, 10, 12], [0, 4, 8, 12])),
      ...row(1, 'A', sameXForEachY([1, 3, 5, 7, 9, 11], [1, 5, 9, 13])),
      ...row(2, 'A', [[4, [2, 10]], [8, [6, 14]]]),
    ],
  },
  {
    key: 'split', name: 'Split Plateau', tier: 'easy',
    slots: () => [
      ...row(0, 'B', sameXForEachY([0, 2, 4, 6], [0, 2, 4, 8, 10, 12, 14])),
      ...row(1, 'A', sameXForEachY([1, 3, 5, 7], [1, 3, 9, 11, 13])),
      ...row(2, 'A', [[2, [2, 10, 12]], [4, [2, 11]], [6, [2, 10, 12]]]),
    ],
  },
  {
    key: 'bridges', name: 'Bridges', tier: 'medium',
    slots: () => [
      ...row(0, 'B', [[0, [0, 2, 4, 6, 8, 10, 12]], [2, [0, 12]], [4, [0, 2, 4, 6, 8, 10, 12]], [6, [0, 12]], [8, [0, 2, 4, 6, 8, 10, 12]], [10, [0, 6, 12]]]),
      ...row(1, 'A', [[1, [1, 3, 5, 7, 9, 11]], [3, [1, 11]], [5, [1, 3, 5, 7, 9, 11]], [7, [1, 11]], [9, [1, 3, 5, 7, 9, 11]]]),
      ...row(2, 'A', [[2, [4, 8]], [4, [6]], [6, [4, 8]], [8, [6]]]),
    ],
  },
  {
    key: 'islands', name: 'Four Islands', tier: 'medium',
    slots: () => [
      ...row(0, 'B', [[0, [0, 2, 4, 10, 12, 14]], [2, [0, 2, 4, 7, 10, 12, 14]], [4, [6, 8]], [6, [0, 2, 4, 7, 10, 12, 14]], [8, [0, 2, 4, 10, 12, 14]]]),
      ...row(1, 'A', [[1, [1, 3, 11, 13]], [3, [1, 3, 7, 11, 13]], [5, [1, 3, 6, 8, 11, 13]], [7, [1, 3, 11, 13]], [9, [2, 12]]]),
      ...row(2, 'A', [[2, [2, 12]], [4, [7]], [6, [2, 12]], [8, [2, 12]]]),
    ],
  },
  {
    key: 'temple', name: 'Temple', tier: 'medium',
    slots: () => [
      ...row(0, 'B', [[0, [2, 4, 6, 8, 10]], ...sameXForEachY([2, 4, 6], [0, 2, 4, 6, 8, 10, 12]), [8, [4, 8]]]),
      ...row(1, 'A', [...sameXForEachY([1, 3, 5], [1, 3, 5, 7, 9, 11]), [7, [3, 5, 7, 9]]]),
      ...row(2, 'A', [[2, [4, 8]], [4, [2, 6, 10]], [6, [6]]]),
    ],
  },
  {
    key: 'plateau', name: 'Twin Plateau', tier: 'hard',
    slots: () => [
      ...row(0, 'B', sameXForEachY([0, 2, 4, 6], [0, 2, 4, 6, 8, 10, 12])),
      ...row(1, 'A', sameXForEachY([1, 3, 5], [1, 3, 5, 7, 9, 11])),
      ...row(2, 'A', sameXForEachY([2, 4], [2, 4, 6, 8, 10])),
    ],
  },
]

/** index ของ slot ทั้งหมดที่คลุม slot นั้นจากชั้นบน (z มากกว่า + อยู่ใกล้ตำแหน่งเดียวกัน) */
export function coverMap(slots: StackSlot[]): number[][] {
  return slots.map((slot, i) => slots.flatMap((other, j) =>
    j !== i && other.z > slot.z && Math.abs(other.x - slot.x) < 2 && Math.abs(other.y - slot.y) < 2 ? [j] : []
  ))
}

function neighborMap(slots: StackSlot[]): { left: number[][]; right: number[][] } {
  const sideOf = (direction: -1 | 1) => slots.map((slot, i) => slots.flatMap((other, j) =>
    j !== i && other.z === slot.z && Math.abs(other.y - slot.y) < 2 && other.x - slot.x === 2 * direction ? [j] : []
  ))
  return { left: sideOf(-1), right: sideOf(1) }
}

/** คืนฟังก์ชัน (present, slotIndex) => boolean — true ถ้าเลือกใบนั้นได้ตอนนี้ (Vita rule: ไม่มีใบปิดด้านบน
 * และฝั่งซ้ายหรือฝั่งขวาโล่ง) present[i] = ยังอยู่บนกระดาน (1) หรือถูกหยิบไปแล้ว (0) */
export function freeChecker(slots: StackSlot[]): (present: ArrayLike<number>, index: number) => boolean {
  const covers = coverMap(slots)
  const { left, right } = neighborMap(slots)
  return (present, index) =>
    !!present[index] &&
    covers[index].every(i => !present[i]) &&
    (left[index].every(i => !present[i]) || right[index].every(i => !present[i]))
}
