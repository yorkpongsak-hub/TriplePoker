// levelSource.ts
// Public entry ของ Stack engine สำหรับเลือกด่าน — พอร์ตตรงจาก docs/reference/stack_prototype.html's
// Stack module (getLevel=w0, getDailyLevel=T0, isRandomLevel=m0, jokersForLevel=X, setsForLevel=k0,
// createPlayerSalt=M0, dailyDateKey=l0 + internal endless-entry X0 และ block-salt picker Q0)
//
// getLevel's branch ของ "lucky random level" (X0 เดิม) กับ branch ปกติ (w0 เดิม) ต่างกันจริงตอนเลเวล
// อยู่ในตาราง LEVELS (1-100): lucky ใช้ aiCats เดิมของตารางแต่สุ่ม seed ใหม่ทุกครั้ง ส่วน branch ปกติ
// ใช้ seed คงที่จากตารางตรงๆ ไม่มี retry/verify เลย — ตั้งใจแยกฟังก์ชันไว้คนละตัว ห้ามรวมเป็นตัวเดียว

import { hashSeed, rng } from './rng'
import { LEVELS } from './levelData'
import { generateBoard, generateOrganicBoard, type StackBoardResult } from './generator'
import {
  endlessTierForLevel, layoutFor, pickAiCatsComboForEndless, pickRandomAiCatsForTier,
  searchCandidateBoard, searchOrganicCandidateBoard, targetWinRate,
  ENDLESS_SEARCH_ATTEMPTS, BELOW_1000_SEARCH_ATTEMPTS,
} from './curve'
import { quickSolve } from './quickSolve'

/** Endless mode ทั้งหมด (level > 100, ไม่อยู่ใน LEVELS table) ใช้รูปทรงกระดานอินทรีย์แทน 6 LAYOUTS คงที่ —
 * มติลุงเยาะ 2026-12-05 แยกฟังก์ชันใช้ร่วมกันระหว่าง getLevel()/getRandomLuckyLevel() กันโค้ดซ้ำ */
function generateOrganicEndlessBoard(level: number, baseSeed: number): StackBoardResult | null {
  const jokers = jokersForLevel(level)
  const tier = endlessTierForLevel(level)
  const found = searchOrganicCandidateBoard(
    attempt => {
      const comboRandom = rng(baseSeed + attempt)
      const combo = pickRandomAiCatsForTier(tier, comboRandom)
      return generateOrganicBoard(baseSeed + attempt * 7919, combo, jokers, tier.floors)
    },
    level >= 1000 ? ENDLESS_SEARCH_ATTEMPTS : BELOW_1000_SEARCH_ATTEMPTS
  )
  return found ?? generateOrganicBoard(baseSeed, [tier.minCat, tier.minCat, tier.maxCat, tier.maxCat], jokers, tier.floors)
}

// winrateCapForLevel ไม่ได้ export จาก curve.ts (ใช้ภายในเท่านั้น) — คำนวณซ้ำตรงๆ ที่นี่ด้วยสูตรเดียวกัน
function winrateCapForLevel(level: number): number | undefined {
  return level >= 2000 ? 0.025 : level >= 1000 ? 0.04 : undefined
}

export function jokersForLevel(level: number): number {
  return level >= 1801 ? 2 : level >= 601 ? 1 : 0
}

export function setsForLevel(level: number): number {
  return level <= 5 ? 2 : 4
}

/** ใช้ครั้งเดียวตอนติดตั้งแอป เก็บไว้ใน local storage — จุดเดียวในทั้ง engine ที่ใช้ Math.random() จริง
 * (เป็น "ลายเซ็น" ต่อเครื่อง/ผู้เล่น ไม่เกี่ยวกับความ deterministic ของบอร์ด) */
export function createPlayerSalt(): string {
  let salt = ''
  for (let i = 0; i < 4; i++) salt += Math.floor(Math.random() * 4294967296).toString(36)
  return salt
}

function luckyPositionForBlock(blockIndex: number, playerSalt: string): number {
  return 1 + Math.floor(rng(hashSeed(`stack-blk-${playerSalt}-${blockIndex}`))() * 9)
}

/** เลเวลนี้เป็นเลเวล 🎲 สุ่มพิเศษของผู้เล่นคนนี้ไหม (ทุก block 10 เลเวล มี 1 ตำแหน่งสุ่มต่อ playerSalt
 * ยกเว้น block แรก (เลเวล<=10) และเลเวลที่ลงท้ายด้วย 0) */
export function isRandomLevel(level: number, playerSalt: string | undefined): boolean {
  if (!playerSalt || level <= 10 || level % 10 === 0) return false
  const blockIndex = Math.floor((level - 1) / 10)
  return level % 10 === luckyPositionForBlock(blockIndex, playerSalt)
}

/** ทางเลือก endless/lucky-random entry ของเลเวล (X0 เดิม) — ใช้เฉพาะเมื่อ isRandomLevel(level,salt) จริง */
function getRandomLuckyLevel(level: number, playerSalt: string): StackBoardResult {
  const jokers = jokersForLevel(level)
  const baseSeed = hashSeed(`stack-rand-${playerSalt}-${level}`)
  if (level > LEVELS.length) return generateOrganicEndlessBoard(level, baseSeed)!
  const layout = layoutFor(level)
  const found = searchCandidateBoard(
    level,
    attempt => generateBoard(baseSeed + attempt * 7919, LEVELS[level - 1].aiCats, jokers, [0, 0], layout),
    level >= 1000 ? ENDLESS_SEARCH_ATTEMPTS : BELOW_1000_SEARCH_ATTEMPTS
  )
  return found ?? generateBoard(baseSeed, [0, 0, 1, 2], jokers, [0, 0], layout)!
}

/** บอร์ดของเลเวลที่ระบุ — deterministic ต่อ (level, playerSalt) เสมอ (playerSalt มีผลแค่ตอนเป็น
 * isRandomLevel เท่านั้น — ด่านปกติไม่ผูกกับผู้เล่นคนไหนเลย) */
export function getLevel(level: number, playerSalt: string | undefined): StackBoardResult {
  if (isRandomLevel(level, playerSalt)) return getRandomLuckyLevel(level, playerSalt!)
  if (level <= LEVELS.length) {
    const def = LEVELS[level - 1]
    const fixed = generateBoard(def.seed, def.aiCats, 0, [0, 0], layoutFor(level))
    if (fixed) return fixed
  }
  const baseSeed = hashSeed(`stack-level-${level}`)
  // มติลุงเยาะ 2026-12-05: Endless mode ทั้งหมด (level > 100) ใช้รูปทรงกระดานอินทรีย์แทน 6 LAYOUTS คงที่
  // — ยกเว้นกรณีหายากมาก (level<=100 แต่ generateBoard ของตารางคงที่คืน null) ที่ยังกันไว้ด้วยเส้นทางเดิม
  // (fixed-layout) เพราะ level<=100 ไม่ใช่ขอบเขตของงานนี้
  if (level > LEVELS.length) return generateOrganicEndlessBoard(level, baseSeed)!
  const jokers = jokersForLevel(level)
  const tier = endlessTierForLevel(level)
  const layout = layoutFor(level)
  const target = targetWinRate(level)
  const found = searchCandidateBoard(level, attempt => {
    const comboRandom = rng(baseSeed + attempt)
    const combo = pickAiCatsComboForEndless(tier, target, comboRandom, winrateCapForLevel(level), layout)
    return generateBoard(baseSeed + attempt * 7919, combo, jokers, tier.floors, layout)
  }, level >= 1000 ? ENDLESS_SEARCH_ATTEMPTS : BELOW_1000_SEARCH_ATTEMPTS)
  return found ?? generateBoard(baseSeed, [0, 0, 1, 2], jokers, [0, 0], layout)!
}

/** key วันที่แบบ Asia/Bangkok (UTC+7, ไม่ผูก timezone เครื่อง) ใช้คุม Daily Challenge */
export function dailyDateKey(date: Date = new Date()): string {
  return new Date(date.getTime() + 25200000).toISOString().slice(0, 10)
}

/** บอร์ด Daily Challenge ของวันนี้ (Asia/Bangkok) — ทุกคนที่เล่นวันเดียวกันได้บอร์ดเดียวกันเป๊ะ
 * ใช้ profile ความยากคงที่ของ tier เลเวล 150 (T1) เป็นตัวแทน ไม่ผันตามเลเวลผู้เล่นจริง */
export function getDailyLevel(date: Date = new Date()): StackBoardResult {
  const dateKey = dailyDateKey(date)
  const baseSeed = hashSeed(`stack-daily-${dateKey}`)
  const layout = baseSeed % 6
  const tier = endlessTierForLevel(150)
  for (let attempt = 0; attempt < BELOW_1000_SEARCH_ATTEMPTS; attempt++) {
    const comboRandom = rng(baseSeed + attempt)
    const combo = pickAiCatsComboForEndless(tier, 0.25, comboRandom, undefined, layout)
    const board = generateBoard(baseSeed + attempt * 7919, combo, 0, tier.floors, layout)
    if (board && quickSolve(board, 50000)) return board
  }
  return generateBoard(baseSeed, [0, 1, 2, 3], 0, [0, 0], layout)!
}
