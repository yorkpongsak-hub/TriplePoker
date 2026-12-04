// stackRuntime.ts
// Engine การเล่นจริงของ Stack (ไม่รวม VFX/delay — ดู Chunk 5 ทีหลัง) พอร์ตตรงจาก second
// <script> (บรรทัด 264-923) ของ docs/reference/stack_prototype.html's game logic (tapCard, useJoker,
// afterPlace, winPile, purgeDupA, clearLevel, checkStuck/usableExists, undo, shuffle, hint)
// เป็น engine บริสุทธิ์ (ไม่ import playerStore/React) เหมือน engine/tierDSolo.ts ของ Rise — ชั้นเชื่อม
// กับ playerStore อยู่ที่ stackSoloLocalRuntime.ts แยกต่างหาก
//
// Chunk 5 (VFX/SFX): การชนะกองไม่ mutate score/pile/p/s ทันทีอีกแล้ว — afterPlace() แค่ตรวจแล้วคืน
// StackPendingWin (pile/ai/comm ของกองที่ชนะยังอ่านสดได้จาก g ตลอดช่วงนี้) ให้ UI เล่น VFX ก่อน แล้ว
// ค่อยเรียก commitWin() ให้ mutate จริง (ตรงกับที่ต้นฉบับดีเลย์ g.score+=/g.pile=[]/g.p++ ไว้จนท้าย
// winPile หลัง await wait() ทุกตัว ไม่ใช่ทำทันทีตอนตรวจพบว่าชนะ) ไพ่ A ที่ซ้ำ B บนกระดานก็เช่นกัน —
// commitWin() แค่คำนวณ id ที่ "จะ" ถูกปลด (pendingPurgeIds) ให้ UI โชว์ burst ก่อน แล้วเรียก
// applyPurge() ปลดจริงทีหลัง (ตรงกับจังหวะ purgeDupA เดิมที่ renderGame() แสดงไพ่ก่อน boom แล้วค่อย
// on[i]=0 หลัง wait) engine เองยังไม่มี setTimeout/Promise ใดๆ ทั้งสิ้น — จังหวะเวลาทั้งหมดอยู่ที่ UI

import { rng } from './rng'
import { faceKey, isJoker, makeJoker, type StackCard } from './cards'
import { coverMap, freeChecker, type StackSlot } from './layout'
import { bestScoreWild, handRank, scorePile, type StackPileResult } from './scoring'
import { type StackBoardResult } from './generator'
import { getLevel, getDailyLevel, setsForLevel } from './levelSource'

export const UX = 23
export const UY = 30

const JOKER: StackCard = makeJoker(99)

export const HAND_RANK_LABELS = [
  'High Card', 'One Pair', 'Two Pair', 'Three of a Kind', 'Straight',
  'Flush', 'Full House', 'Four of a Kind', 'Straight Flush', 'Royal Flush',
]

export function rankName(score: number): string {
  return HAND_RANK_LABELS[handRank(score)]
}

/** มติลุงเยาะ 2026-12-04: บาง layout (เช่น "Split Plateau") มีช่องว่างจริงระหว่างกลุ่มไพ่ในพิกัดดิบของ
 * layout.ts (ตั้งใจ ห้ามแก้ตัวเลขพิกัด) — แต่ตอน "เรนเดอร์" ไม่ต้องการให้เห็นช่องว่างนั้นอีกต่อไป (ไพ่จะได้
 * ขยายใหญ่ขึ้นได้เต็มพื้นที่จอ) ฟังก์ชันนี้บีบ "ระยะกระโดด" ที่มากกว่าระยะห่างไพ่ปกติ (2 หน่วย) ให้เหลือ
 * เท่าระยะห่างไพ่ปกติพอดี (ชนขอบ ไม่เหลือช่องว่าง) ใช้เฉพาะคำนวณตำแหน่ง/ขนาดบอร์ดตอนเรนเดอร์เท่านั้น —
 * ไม่กระทบ freeChecker/coverMap ที่ยังอ่านพิกัดดิบเดิมเป๊ะ (กติกาเกมไม่เปลี่ยน) */
function compactAxis(raw: number[]): Map<number, number> {
  const xs = [...new Set(raw)].sort((a, b) => a - b)
  const map = new Map<number, number>()
  let cursor = xs[0] ?? 0
  map.set(xs[0], cursor)
  for (let i = 1; i < xs.length; i++) {
    cursor += Math.min(2, xs[i] - xs[i - 1])
    map.set(xs[i], cursor)
  }
  return map
}

/** มติลุงเยาะ 2026-12-04: Vita mahjong ต้องไม่มีแถวไหนแสดงเกิน 6 ใบ — บาง layout (เช่น Bridges/Temple/
 * Plateau/Split Plateau) มีแถวติดกัน (z,y ดิบเดียวกัน) ที่มี 7 ใบในข้อมูลดิบ (ห้ามแก้ตัวเลขพิกัด) ฟังก์ชันนี้
 * ตัดแถวที่เกิน 6 ออกเป็นแถวย่อยสำหรับ "เรนเดอร์" เท่านั้น โดยขยับ y ของกลุ่มที่ล้นลง +1 หน่วยต่อแถวย่อย
 * (ครึ่งก้าวเดียวกับที่ deck ชั้นถัดไปเยื้องอยู่แล้ว ไม่ใช่เต็มแถว กันบอร์ดสูงขึ้นเกินจำเป็น) ตัดที่ช่องว่าง x
 * มากที่สุดก่อนเสมอ (ถ้า layout มีกลุ่มธรรมชาติอยู่แล้ว เช่น Split Plateau ซ้าย 3+ขวา 4 จะตัดตรงช่องว่างเดิม
 * พอดี) ถ้าทุกช่องว่างเท่ากัน (แถวติดกันยาวๆ) ตัดกึ่งกลางให้สมดุลที่สุด — คืนค่า "renderY" ต่อ slot ไว้ป้อนเข้า
 * compactAxis แทน y ดิบ ไม่กระทบ freeChecker/coverMap ที่ยังอ่าน lv.slots ดิบเหมือนเดิม */
const MAX_CARDS_PER_ROW = 6

function chunkRow(order: number[], slots: StackSlot[]): number[][] {
  if (order.length <= MAX_CARDS_PER_ROW) return [order]
  let bestI = 1
  let bestScore = -Infinity
  for (let i = 1; i < order.length; i++) {
    const gap = slots[order[i]].x - slots[order[i - 1]].x
    const balance = -Math.abs(i - order.length / 2)
    const score = gap * 1000 + balance
    if (score > bestScore) { bestScore = score; bestI = i }
  }
  return [...chunkRow(order.slice(0, bestI), slots), ...chunkRow(order.slice(bestI), slots)]
}

function splitOverflowRows(slots: StackSlot[]): number[] {
  const renderY = slots.map(s => s.y)
  const groups = new Map<string, number[]>()
  slots.forEach((s, i) => {
    const key = `${s.z}|${s.y}`
    const arr = groups.get(key)
    if (arr) arr.push(i); else groups.set(key, [i])
  })
  for (const indices of groups.values()) {
    if (indices.length <= MAX_CARDS_PER_ROW) continue
    const order = indices.slice().sort((a, b) => slots[a].x - slots[b].x)
    chunkRow(order, slots).forEach((chunk, rank) => {
      if (rank > 0) chunk.forEach(i => { renderY[i] = slots[i].y + rank })
    })
  }
  return renderY
}

/** อัตราส่วนไพ่ deck B ที่ถูกบังด้านบนที่จะเริ่มเกมเป็นไพ่หงายหลัง (ต้องแตะเพื่อ peek ก่อนรู้ว่าใบไหน) —
 * level<=10 (tutorial) = 0% ไล่ขึ้นถึง 60% ที่ level ~310 ขึ้นไป (endless ช่วงกลาง) */
export function hiddenRatio(level: number): number {
  return level <= 10 ? 0 : Math.min(0.6, 0.15 + ((level - 10) / 300) * 0.45)
}

// ─── Level cache (level|salt → board) — ให้ stackSoloLocalRuntime.ts เรียก prefetch ล่วงหน้าได้ ───
// จำกัดขนาดแบบเดียวกับ scoring.ts's wildScoreCache (ล้างทั้งหมดเมื่อเกิน limit) กันผู้เล่นที่ไต่หลาย
// พัน level ในเซสชันเดียว (endless tier) สะสม StackBoardResult เต็มบอร์ดไว้ไม่มีที่สิ้นสุด
const levelCache = new Map<string, StackBoardResult>()
const LEVEL_CACHE_LIMIT = 300
export function getCachedLevel(level: number, salt: string): StackBoardResult {
  const key = level + '|' + salt
  const cached = levelCache.get(key)
  if (cached) return cached
  const board = getLevel(level, salt)
  if (levelCache.size > LEVEL_CACHE_LIMIT) levelCache.clear()
  levelCache.set(key, board)
  return board
}
/** ล้าง cache ทั้งหมด — ใช้ตอนเทสเท่านั้น (รันจริงไม่มีเหตุต้องล้าง) */
export function clearStackLevelCache(): void {
  levelCache.clear()
}

export type StackPlayedCard = { c: StackCard; i: number } // i=-1 เมื่อเป็น Joker ที่เล่นจาก slot
export type StackHistEntry = { t: 'c' | 'jk'; i: number } | { t: 'uj' }

export interface StackGameState {
  level: number
  daily: boolean
  lv: StackBoardResult
  covers: number[][]
  /** ตำแหน่ง x/y ของ slot แต่ละใบ "หลังบีบช่องว่าง" ไว้ใช้เรนเดอร์เท่านั้น (ดู compactAxis) — index
   * ตรงกับ lv.slots/board เป๊ะ, z ไม่เปลี่ยนใช้ lv.slots[i].z ตรงๆ ได้เลย */
  slotsCompact: { x: number; y: number }[]
  freeAt: (present: ArrayLike<number>, index: number) => boolean
  bwPx: number
  bhPx: number
  on: Uint8Array
  down: Set<number>
  peek: Set<number>
  board: StackCard[]
  sets: number
  s: number // set index 0-based
  p: number // pile index ภายใน set 0-2
  pile: StackPlayedCard[]
  hist: StackHistEntry[]
  slot: number // จำนวน Joker ที่ธนาคารไว้ในช่อง
  score: number
  used: number
  assist: boolean
  t0: number
  done: boolean
  busy: boolean
}

/** สร้างเกมใหม่ของ level นี้ — deterministic 100% ต่อ (level, daily, salt) ไม่มี Math.random เลย
 * (บอร์ดมาจาก getLevel/getDailyLevel ที่ deterministic อยู่แล้ว) */
export function createStackGame(level: number, daily: boolean, salt: string): StackGameState {
  const lv = daily ? getDailyLevel() : getCachedLevel(level, salt)
  const covers = coverMap(lv.slots)
  const n = lv.board.length
  const on = new Uint8Array(n).fill(1)
  const isCov = (i: number): boolean => covers[i].some(j => !!on[j])
  const rr = rng((lv.seed >>> 0) ^ 0xf00d)
  const hr = daily ? 0.3 : hiddenRatio(level)
  const down = new Set<number>()
  for (let i = 0; i < n; i++) if (isCov(i) && rr() < hr) down.add(i)
  const freeAt = freeChecker(lv.slots)
  const renderY = splitOverflowRows(lv.slots)
  const xMap = compactAxis(lv.slots.map(t => t.x))
  const yMap = compactAxis(renderY)
  const slotsCompact = lv.slots.map((t, i) => ({ x: xMap.get(t.x)!, y: yMap.get(renderY[i])! }))
  const bwPx = Math.max(...slotsCompact.map(t => t.x)) * UX + 45 + 12
  const bhPx = Math.max(...slotsCompact.map(t => t.y)) * UY + 60 + 16
  return {
    level, daily, lv, covers, slotsCompact, freeAt, bwPx, bhPx, on, down, peek: new Set(), board: lv.board.slice(),
    sets: daily ? 4 : setsForLevel(level),
    s: 0, p: 0, pile: [], hist: [], slot: 0, score: 0, used: 0, assist: false,
    t0: Date.now(), done: false, busy: false,
  }
}

export const isFree = (g: StackGameState, i: number): boolean => g.freeAt(g.on, i)
export const isCovTop = (g: StackGameState, i: number): boolean => g.covers[i].some(j => !!g.on[j])
export const isFaceDown = (g: StackGameState, i: number): boolean => isCovTop(g, i) && g.down.has(i) && !g.peek.has(i)
export const lockedB = (g: StackGameState, i: number): boolean => g.board[i].deck === 'B' && g.s < 2
export const comm = (g: StackGameState): StackCard[] => g.lv.community[g.p]
export const ai = (g: StackGameState) => g.lv.aiSets[g.s][g.p]
export const pileCards = (g: StackGameState): StackCard[] => g.pile.map(x => x.c)

/** หาไพ่ A ที่หน้าเหมือนไพ่ B ที่ยังอยู่บนกระดาน — export ไว้ให้ hint()'s ใช้เอง (ของเดิม) และให้
 * commitWin() เรียกคำนวณ pendingPurgeIds (ของใหม่ Chunk 5 — ดู comment ที่ commitWin) */
export function dupAOn(board: StackCard[], on: Uint8Array): number[] {
  const bFaces = new Set(board.filter((c, i) => c.deck === 'B' && on[i]).map(faceKey))
  return board.flatMap((c, i) => (on[i] && c.deck === 'A' && !isJoker(c) && bFaces.has(faceKey(c)) ? [i] : []))
}

export function usableExists(g: StackGameState): boolean {
  const faces = new Set([...pileCards(g), ...comm(g)].filter(x => !isJoker(x)).map(faceKey))
  for (let i = 0; i < g.board.length; i++) {
    if (isFree(g, i) && !lockedB(g, i) && (isJoker(g.board[i]) || !faces.has(faceKey(g.board[i])))) return true
  }
  return g.slot > 0 && !pileCards(g).some(isJoker)
}

function afterStuckCheck(g: StackGameState): StackAfterPlaceResult {
  if (!usableExists(g)) { g.done = true; return { kind: 'failed', reason: 'No playable cards left.' } }
  return { kind: 'continue' }
}

export interface StackClearLevelResult {
  stars: 1 | 2 | 3
  elapsedMs: number
  score: number
}

function clearLevel(g: StackGameState): StackClearLevelResult {
  g.done = true
  const elapsedMs = Date.now() - g.t0
  const base = g.sets * 9
  let stars: 1 | 2 | 3 = g.used <= base + 4 ? 3 : g.used <= base + 10 ? 2 : 1
  if (g.assist) stars = Math.min(stars, 2) as 1 | 2
  return { stars, elapsedMs, score: g.score }
}

/** ข้อมูลที่ UI ต้องใช้เล่น VFX ก่อน commit จริง — pile/ai/comm ของกองที่ชนะยังอ่านได้สดจาก g
 * (pileCards(g)/ai(g)/comm(g)) ตลอดช่วงนี้ เพราะ commitWin() ยังไม่ถูกเรียก ไม่ต้อง snapshot ซ้ำ */
export interface StackPendingWin {
  result: StackPileResult
  ps: number
  /** true เมื่อกองนี้คือกองสุดท้ายของเซ็ตสุดท้ายของด่าน (g.p===2 && g.s===g.sets-1 ก่อน mutate)
   * — UI ใช้ตัดสินใจเล่น VFX ไพ่ทั้งบอร์ดที่เหลือระเบิดเพิ่ม ตรงกับต้นฉบับ */
  isLastPileOfLevel: boolean
}

export type StackAfterPlaceResult =
  | { kind: 'continue' }
  | { kind: 'pending_win'; pending: StackPendingWin }
  | { kind: 'failed'; reason: string }

export interface StackWinCommitResult {
  setMessage: string | null
  /** ไอดีไพ่ A ที่ซ้ำ B ที่ "จะ" ถูกปลดออกจากกระดาน — ยังไม่ปลดจริง (on[i] ยังเป็น 1) จนกว่าจะเรียก
   * applyPurge() ให้ UI มีเวลาโชว์ burst animation ก่อน ตรงกับจังหวะ purgeDupA เดิมของต้นฉบับ */
  pendingPurgeIds: number[]
  levelCleared: StackClearLevelResult | null
}

/** Chunk 5: เรียกจาก UI "หลัง" เล่น VFX ของการชนะกองจบแล้วเท่านั้น — ตอนนี้ค่อย mutate score/pile/p/s
 * จริง (ต้นฉบับก็ดีเลย์การ mutate พวกนี้ไว้จนท้าย winPile หลัง await wait() ทุกตัวเหมือนกัน ไม่ใช่ทำทันที) */
export function commitWin(g: StackGameState, result: StackPileResult): StackWinCommitResult {
  g.score += result.points
  g.pile = []
  g.hist = []
  g.p++
  let setMessage: string | null = null
  if (g.p === 3) {
    g.p = 0
    g.s++
    setMessage = g.s < g.sets ? `Set ${g.s} clear!` : null
    if (g.s === 2 && g.sets > 2) setMessage = 'Set 2 clear! Deck B unlocked'
  }
  g.busy = false
  if (g.s >= g.sets) {
    const levelCleared = clearLevel(g)
    return { setMessage, pendingPurgeIds: [], levelCleared }
  }
  // เข้า set index 2 (Set 3 แสดงผล) ทุกครั้งจะเช็คไพ่ A ซ้ำกับ B ที่ยังค้างบนกระดาน — ยิงซ้ำได้แต่
  // ไม่มีผลข้างเคียงถ้าเคลียร์ไปแล้ว (dupAOn สแกนสถานะ on[] สดทุกครั้ง)
  const pendingPurgeIds = g.s === 2 && g.sets > 2 ? dupAOn(g.board, g.on) : []
  return { setMessage, pendingPurgeIds, levelCleared: null }
}

/** ปลดไพ่ A ซ้ำ B ออกจากกระดานจริง (on[i]=0) — เรียกหลัง UI โชว์ burst ของ id เหล่านี้จบแล้วเท่านั้น */
export function applyPurge(g: StackGameState, ids: number[]): void {
  ids.forEach(i => { g.on[i] = 0 })
}

function afterPlace(g: StackGameState): StackAfterPlaceResult {
  const pc = pileCards(g)
  if (pc.length >= 3) {
    const ps = bestScoreWild([...pc, ...comm(g)])
    if (ps >= ai(g).score) {
      g.busy = true
      const isLastPileOfLevel = g.p === 2 && g.s === g.sets - 1
      const result = scorePile(pc, comm(g), ai(g).score)
      return { kind: 'pending_win', pending: { result, ps, isLastPileOfLevel } }
    }
    if (pc.length === 5) {
      g.done = true
      return { kind: 'failed', reason: `Your best hand: ${rankName(ps)} — AI has ${rankName(ai(g).score)}.` }
    }
  }
  return afterStuckCheck(g)
}

export type StackTapResult =
  | { kind: 'ignored' }
  | { kind: 'blocked'; bothSides: boolean }
  | { kind: 'locked' }
  | { kind: 'duplicate' }
  | { kind: 'peeked' }
  | { kind: 'joker_banked'; after: StackAfterPlaceResult }
  | { kind: 'played'; after: StackAfterPlaceResult }

/** แตะไพ่บนกระดาน index i — คืนผลให้ UI ตัดสินใจเองว่าจะโชว์ toast/shake/อัปเดตยังไง */
export function tapCard(g: StackGameState, i: number): StackTapResult {
  if (g.done || g.busy || !g.on[i]) return { kind: 'ignored' }
  if (!isFree(g, i)) {
    if (g.down.has(i) && !g.peek.has(i)) { g.peek.add(i); return { kind: 'peeked' } }
    return { kind: 'blocked', bothSides: !isCovTop(g, i) }
  }
  if (lockedB(g, i)) return { kind: 'locked' }
  const c = g.board[i]
  if (isJoker(c)) {
    g.on[i] = 0; g.slot++; g.used++; g.hist.push({ t: 'jk', i })
    return { kind: 'joker_banked', after: afterStuckCheck(g) }
  }
  if (g.pile.length >= 5) return { kind: 'ignored' }
  const faces = new Set([...pileCards(g), ...comm(g)].filter(x => !isJoker(x)).map(faceKey))
  if (faces.has(faceKey(c))) return { kind: 'duplicate' }
  g.on[i] = 0
  g.pile.push({ c, i })
  g.used++
  g.hist.push({ t: 'c', i })
  return { kind: 'played', after: afterPlace(g) }
}

export type StackUseJokerResult =
  | { kind: 'ignored' }
  | { kind: 'already_has_joker' }
  | { kind: 'played'; after: StackAfterPlaceResult }

export function useJoker(g: StackGameState): StackUseJokerResult {
  if (g.done || g.busy || !g.slot) return { kind: 'ignored' }
  if (pileCards(g).some(isJoker)) return { kind: 'already_has_joker' }
  if (g.pile.length >= 5) return { kind: 'ignored' }
  g.slot--
  g.pile.push({ c: JOKER, i: -1 })
  g.hist.push({ t: 'uj' })
  return { kind: 'played', after: afterPlace(g) }
}

/** ย้อนการกระทำล่าสุด 1 ครั้ง — นับเป็น assist (คุม stars ≤2★ ตอนจบด่าน) คืน true ถ้าย้อนได้จริง */
export function undo(g: StackGameState): boolean {
  if (g.done || g.busy || !g.hist.length) return false
  const h = g.hist.pop()!
  g.assist = true
  if (h.t === 'c') { g.on[h.i] = 1; g.pile.pop(); g.used-- }
  else if (h.t === 'jk') { g.on[h.i] = 1; g.slot--; g.used-- }
  else { g.pile.pop(); g.slot++ }
  return true
}

/** สับไพ่ที่ยังอยู่บนกระดานใหม่ (แยกสำรับ A/J กับ B) — นับเป็น assist คืน true ถ้าสับได้จริง */
export function shuffleBoard(g: StackGameState, random: () => number = Math.random): boolean {
  if (g.done || g.busy) return false
  g.assist = true
  for (const dk of ['A', 'B'] as const) {
    const idx: number[] = []
    for (let i = 0; i < g.board.length; i++) {
      if (g.on[i] && (g.board[i].deck === dk || (dk === 'A' && g.board[i].deck === 'J'))) idx.push(i)
    }
    const cards = idx.map(i => g.board[i])
    for (let k = cards.length - 1; k > 0; k--) {
      const j = Math.floor(random() * (k + 1))
      ;[cards[k], cards[j]] = [cards[j], cards[k]]
    }
    idx.forEach((i, k) => { g.board[i] = cards[k] })
  }
  g.peek.clear()
  g.hist = g.hist.filter(h => h.t === 'uj')
  return true
}

export type StackHintResult =
  | { kind: 'none' }
  | { kind: 'play_joker' }
  | { kind: 'play_card'; index: number; partial: boolean }

const HINT_NODE_BUDGET = 60000
const HINT_TIME_BUDGET_MS = 900

/** หาทางชนะ: มองยาวจนจบด่านก่อน (budget 60000 node/900ms) ถ้าไม่เจอค่อยถอยมาชี้ทางชนะกองนี้อย่างเดียว
 * (partial:true) — นับเป็น assist เสมอแม้หาไม่เจอ (ตรงกับต้นฉบับ: g.assist=true ตั้งแต่ต้นฟังก์ชัน) */
export function hint(g: StackGameState): StackHintResult {
  if (g.done || g.busy) return { kind: 'none' }
  g.assist = true
  const on = g.on.slice()
  const n = g.board.length
  const t0 = Date.now()
  let nodes = 0
  const free = (i: number): boolean => g.freeAt(on, i)
  const over = (): boolean => ++nodes > HINT_NODE_BUDGET || Date.now() - t0 > HINT_TIME_BUDGET_MS

  type Move = { t: 'use' } | { t: 'jk' | 'c'; i: number }
  type Option = { moves: Move[]; slot: number; cards: number; jk: boolean }

  function options(s: number, p: number, start: StackCard[], slotCount: number, cap: number): Option[] {
    const target = g.lv.aiSets[s][p].score
    const cm = g.lv.community[p]
    const out: Option[] = []
    const seen = new Set<string>()
    const moves: Move[] = []
    const pile = start.slice()
    let held = slotCount
    const dfs = (): void => {
      if (out.length >= cap || over()) return
      const key = moves.map(m => m.t + ('i' in m ? m.i : '')).sort().join(',')
      if (seen.has(key)) return
      seen.add(key)
      if (pile.length >= 3) {
        if (bestScoreWild([...pile, ...cm]) >= target) {
          out.push({ moves: moves.slice(), slot: held, cards: moves.filter(m => m.t !== 'use').length, jk: moves.some(m => m.t === 'use') })
          return
        }
        if (pile.length >= 5) return
      }
      if (held > 0 && !pile.some(isJoker)) {
        held--; pile.push(JOKER); moves.push({ t: 'use' }); dfs(); moves.pop(); pile.pop(); held++
      }
      const faces = new Set([...pile, ...cm].filter(x => !isJoker(x)).map(faceKey))
      for (let i = 0; i < n; i++) {
        if (!free(i)) continue
        const c = g.board[i]
        if (c.deck === 'B' && s < 2) continue
        if (isJoker(c)) { on[i] = 0; held++; moves.push({ t: 'jk', i }); dfs(); moves.pop(); held--; on[i] = 1; continue }
        if (faces.has(faceKey(c))) continue
        on[i] = 0; pile.push(c); moves.push({ t: 'c', i }); dfs(); moves.pop(); pile.pop(); on[i] = 1
      }
    }
    dfs()
    return out.sort((a, b) => Number(a.jk) - Number(b.jk) || a.cards - b.cards)
  }

  function recIn(s: number, p: number, start: StackCard[], slotCount: number): Move[] | null {
    for (const o of options(s, p, start, slotCount, 8)) {
      o.moves.forEach(m => { if ('i' in m) on[m.i] = 0 })
      const np = p === 2 ? 0 : p + 1
      const ns = p === 2 ? s + 1 : s
      const rest = rec(ns, np, [], o.slot)
      o.moves.forEach(m => { if ('i' in m) on[m.i] = 1 })
      if (rest) return o.moves
      if (over()) return null
    }
    return null
  }
  function rec(s: number, p: number, start: StackCard[], slotCount: number): Move[] | null {
    if (s >= g.sets) return []
    if (s === 2 && p === 0 && !start.length && g.s < 2) {
      const gone = dupAOn(g.board, on)
      gone.forEach(i => { on[i] = 0 })
      const r = recIn(s, p, start, slotCount)
      gone.forEach(i => { on[i] = 1 })
      return r
    }
    return recIn(s, p, start, slotCount)
  }

  let line = rec(g.s, g.p, pileCards(g), g.slot)
  let partial = false
  if (!line) {
    nodes = 0
    const o = options(g.s, g.p, pileCards(g), g.slot, 1)[0]
    line = o ? o.moves : null
    partial = true
  }
  if (!line || !line.length) return { kind: 'none' }
  const m = line[0]
  if (m.t === 'use') return { kind: 'play_joker' }
  return { kind: 'play_card', index: m.i, partial }
}
