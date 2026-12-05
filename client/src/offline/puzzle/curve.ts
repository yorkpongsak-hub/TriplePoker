// curve.ts
// Difficulty curve + Monte-Carlo calibration ของ Stack engine — พอร์ตตรงจาก
// docs/reference/stack_prototype.html's Stack module (targetWinRate=v, layoutFor=z + internal C0,
// pickAiCatsComboForEndless=o0, searchCandidateBoard=W0 + internal simulate=G0/y0/potentialScore=q0)
// ห้ามแก้ตัวเลขค่าคงที่/ลำดับการสุ่มใดๆ เพราะมีผลต่อบอร์ดที่ getLevel() คืนให้ตรง (golden test)

import { isJoker, makeJoker, faceKey, type StackCard } from './cards'
import { hashSeed, rng, shuffle } from './rng'
import { bestScoreWild } from './scoring'
import { freeChecker } from './layout'
import { findDuplicateCardIndices, type StackBoardResult } from './generator'
import { quickSolve } from './quickSolve'
import { ENDLESS_TIERS, ENDLESS_TIER_WINRATE, type EndlessTierMeta } from './endlessTiers'

export const QUICK_SOLVE_NODE_BUDGET = 50000
export const ENDLESS_SEARCH_ATTEMPTS = 16
export const BELOW_1000_SEARCH_ATTEMPTS = 12
const WINRATE_SIMULATION_TRIALS = 120

/** เป้า win rate ตามเลเวล — เส้นโค้งความยาก ลดลงเรื่อยๆ ตามเลเวล ยกเว้นเลเวลลงท้าย 0/5/1 ที่ปรับพิเศษ */
export function targetWinRate(level: number): number {
  if (level >= 2000) {
    const last = level % 10
    return last === 0 ? 0.01 : last === 5 ? 0.025 : last === 1 ? 0.022 : 0.02
  }
  if (level >= 1000) {
    const last = level % 10
    return last === 0 ? 0.02 : last === 5 ? 0.05 : last === 1 ? 0.045 : 0.04
  }
  if (level > 100) {
    let rate = 0.04 + 0.26 * Math.exp(-(level - 100) / 232)
    const last = level % 10
    if (last === 0) rate *= 0.5
    else if (last === 5) rate *= 1.5
    else if (last === 1) rate *= 1.25
    return Math.max(0.02, rate)
  }
  let base: number
  if (level <= 10) base = 0.9 - (level - 1) * (0.4 / 9)
  else if (level <= 60) base = 0.5 - (level - 10) * (0.2 / 50)
  else base = 0.3
  const last = level % 10
  if (last === 0) base -= 0.15
  else if (last === 5) base += 0.2
  else if (last === 1 && level > 1) base += 0.1
  return Math.max(0.12, Math.min(0.92, base))
}

/** metadata ของ endless tier (T1-T6) ที่ครอบ level นี้ */
export function endlessTierForLevel(level: number): EndlessTierMeta {
  let tier = ENDLESS_TIERS[0]
  for (const t of ENDLESS_TIERS) if (level >= t.from) tier = t
  return tier
}

function shuffledLayoutBlock(blockIndex: number): number[] {
  return shuffle([0, 1, 2, 3, 4, 5], rng(hashSeed(`stack-layout-${blockIndex}`)))
}

function layoutIndexForLevelBelow1000(level: number): number {
  if (level <= 20) return level % 2 === 1 ? 1 : 0
  const blockIndex = Math.floor((level - 21) / 6)
  const positionInBlock = (level - 21) % 6
  const block = shuffledLayoutBlock(blockIndex)
  const previousBlockLast = blockIndex === 0 ? 0 : shuffledLayoutBlock(blockIndex - 1)[5]
  if (block[0] === previousBlockLast) [block[0], block[1]] = [block[1], block[0]]
  return block[positionInBlock]
}

const winrateCapForLevel = (level: number): number | undefined =>
  level >= 2000 ? 0.025 : level >= 1000 ? 0.04 : undefined

const winrateToleranceForLevel = (level: number): number | undefined =>
  level >= 2000 ? 0.03 : level >= 1000 ? 0.05 : undefined

/** layout index (0-5) ของเลเวลนี้ — เลเวล<1000 สุ่มจาก block ตาม layoutIndexForLevelBelow1000, เลเวล
 * >=1000 ปรับ offset เพิ่มจนกว่าจะมี combo ในตาราง T1-T6 ที่ win rate อยู่ในเพดานของเลเวลนั้น */
export function layoutFor(level: number): number {
  const base = layoutIndexForLevelBelow1000(level)
  if (level < 1000) return base
  const table = ENDLESS_TIER_WINRATE[endlessTierForLevel(level).key]
  const cap = winrateCapForLevel(level)
  for (let offset = 0; offset < 6; offset++) {
    const candidate = (base + offset) % 6
    if (table.some(([, rates]) => rates[candidate] >= 0 && (cap === undefined || rates[candidate] <= cap))) return candidate
  }
  return 5
}

/** เลือก combo (4 เลข category ของ AI 4 คน) จากตาราง win-rate ของ tier นี้ ที่ layout นี้ ใกล้ targetRate
 * ที่สุด (สุ่ม 1 ใน 3 ตัวที่ใกล้สุด) — ตัดด้วย cap ก่อนถ้ามีตัวที่ไม่เกิน cap */
export function pickAiCatsComboForEndless(
  tier: EndlessTierMeta,
  targetRate: number,
  random: () => number,
  cap: number | undefined,
  layoutIndex: number
): number[] {
  let candidates = ENDLESS_TIER_WINRATE[tier.key]
    .map(([combo, rates]) => [combo, rates[layoutIndex]] as [string, number])
    .filter(([, rate]) => rate >= 0)
  if (cap !== undefined) {
    const capped = candidates.filter(([, rate]) => rate <= cap)
    if (capped.length) candidates = capped
  }
  const closest = [...candidates].sort((a, b) => Math.abs(a[1] - targetRate) - Math.abs(b[1] - targetRate)).slice(0, 3)
  return closest[Math.floor(random() * closest.length)][0].split('').map(Number)
}

const SIMULATION_SACRIFICE_CARD = makeJoker(99)

/** heuristic "ศักยภาพ" ของมือที่ยังไม่ครบ 3 ใบ (ก่อนจะมี bestScoreWild จริงให้เทียบ) — ยิ่งมีคู่/สี/ไพ่สูง
 * ยิ่งคะแนนสูง ใช้แค่ตัดสินใจเลือกไพ่ตอนจำลอง ไม่เกี่ยวกับคะแนนเกมจริง */
function potentialScore(cards: StackCard[]): number {
  const rankCounts = new Map<number, number>()
  const suitCounts = new Map<number, number>()
  cards.forEach(c => {
    rankCounts.set(c.rank, (rankCounts.get(c.rank) ?? 0) + 1)
    suitCounts.set(c.suit, (suitCounts.get(c.suit) ?? 0) + 1)
  })
  let score = 0
  rankCounts.forEach(count => { if (count >= 2) score += count * count * 10 })
  suitCounts.forEach(count => { if (count >= 3) score += count * 3 })
  return score + Math.max(...cards.map(c => c.rank)) * 0.1
}

interface SimulationResult {
  win: number
  cardsUsedMedian: number | null
  cardsUsedP25: number | null
}

/**
 * Monte-Carlo playout: จำลองผู้เล่นกรีดี้ใส่ noise (noiseLevel) เล่นทั้ง 12 กองของบอร์ดนี้ trials ครั้ง
 * คืน win rate (+ จำนวนไพ่ที่ใช้จริง median/P25) ใช้คาลิเบรตความยากตอน generate เลเวล endless เท่านั้น
 * — RNG ของการจำลอง (simRandom) แยกจาก seed ของบอร์ดเอง ไม่กระทบความ deterministic ของบอร์ดจริง
 */
function simulate(
  board: StackBoardResult,
  trials = 200,
  noiseLevel = 0.25,
  simSeedOffset = 0,
  earlyWinCap = 1
): SimulationResult {
  const isFree = freeChecker(board.slots)
  const slotCount = board.board.length
  const simRandom = rng((board.seed ^ 20903 ^ simSeedOffset) >>> 0)
  const duplicateIndices = findDuplicateCardIndices(board)
  const cardsUsedSamples: number[] = []
  let wins = 0

  for (let trial = 0; trial < trials; trial++) {
    const present = new Uint8Array(slotCount).fill(1)
    let bankedJokers = 0
    let cardsUsed = 0
    let trialWon = true
    const freeIndicesFor = (player: number) =>
      [...Array(slotCount).keys()].filter(i => isFree(present, i) && !(board.board[i].deck === 'B' && player < 2))

    trialLoop: for (let player = 0; player < 4; player++) {
      for (let pileIdx = 0; pileIdx < 3; pileIdx++) {
        if (player === 2 && pileIdx === 0) duplicateIndices.forEach(i => { present[i] = 0 })
        const targetScore = board.aiSets[player][pileIdx].score
        const community = board.community[pileIdx]
        const picked: StackCard[] = []

        for (;;) {
          for (const i of freeIndicesFor(player)) {
            if (isJoker(board.board[i])) { present[i] = 0; bankedJokers++; cardsUsed++ }
          }
          const pickedFaces = new Set([...picked, ...community].map(faceKey))
          const eligible = freeIndicesFor(player).filter(i => !pickedFaces.has(faceKey(board.board[i])))
          const hasJokerPicked = picked.some(isJoker)
          const wouldComplete = (card: StackCard) =>
            picked.length + 1 >= 3 && bestScoreWild([...picked, card, ...community]) >= targetScore

          let bestIndex = -1
          let bestValue = -Infinity
          for (const i of eligible) {
            const card = board.board[i]
            let value = picked.length + 1 >= 3
              ? (bestScoreWild([...picked, card, ...community]) / 15 ** 5) * 100
              : potentialScore([...picked, card, ...community])
            if (wouldComplete(card)) value += 1000000
            value *= 1 + (simRandom() - 0.5) * noiseLevel * 2
            if (value > bestValue) { bestValue = value; bestIndex = i }
          }

          const pickingCompletes = bestIndex >= 0 && wouldComplete(board.board[bestIndex])
          const sacrificeCompletes = bankedJokers > 0 && !hasJokerPicked && wouldComplete(SIMULATION_SACRIFICE_CARD)
          const atFourCards = picked.length === 4

          if (!pickingCompletes && bankedJokers > 0 && !hasJokerPicked && (sacrificeCompletes || atFourCards || bestIndex < 0)) {
            picked.push(SIMULATION_SACRIFICE_CARD)
            bankedJokers--
          } else if (bestIndex >= 0) {
            present[bestIndex] = 0
            picked.push(board.board[bestIndex])
            cardsUsed++
          } else {
            trialWon = false
            break trialLoop
          }

          if (picked.length >= 3 && bestScoreWild([...picked, ...community]) >= targetScore) break
          if (picked.length === 5) { trialWon = false; break trialLoop }
        }
      }
    }

    if (trialWon) {
      wins++
      cardsUsedSamples.push(cardsUsed)
      if (wins > earlyWinCap * trials) return { win: 1, cardsUsedMedian: null, cardsUsedP25: null }
    }
  }

  cardsUsedSamples.sort((a, b) => a - b)
  return {
    win: wins / trials,
    cardsUsedMedian: cardsUsedSamples.length ? cardsUsedSamples[Math.floor(cardsUsedSamples.length / 2)] : null,
    cardsUsedP25: cardsUsedSamples.length ? cardsUsedSamples[Math.floor(cardsUsedSamples.length / 4)] : null,
  }
}

function simulateWinRate(board: StackBoardResult, trials: number, noiseLevel: number, simSeedOffset: number, earlyWinCap: number): number {
  return simulate(board, trials, noiseLevel, simSeedOffset, earlyWinCap).win
}

/**
 * ลองสร้างบอร์ด (buildCandidate) จนกว่าจะได้บอร์ดที่ "แก้ได้จริง" (เช็คด้วย quickSolve ของผู้เรียก ผ่าน
 * caller เอง) และ — เฉพาะเลเวล >=1000 — win rate จากการจำลองอยู่ในเพดานของเลเวลนั้น ถ้าหมดจำนวนครั้งลอง
 * แล้วไม่เจอตัวที่อยู่ในเพดานเป๊ะ จะคืนตัวที่ใกล้เป้าที่สุดที่เคยแก้ได้ (อาจเป็น null ถ้าไม่มีเลย)
 */
/** สุ่ม combo (4 เลข category ของ AI 4 คน) ภายในขอบเขต [minCat,maxCat] ของ tier นี้ตรงๆ — ใช้แทน
 * pickAiCatsComboForEndless สำหรับ Endless mode ที่ใช้รูปทรงกระดานอินทรีย์ (ไม่มี layoutIndex ให้เปิดตาราง
 * ENDLESS_TIER_WINRATE) เรียงจากน้อยไปมากตาม convention เดิมของ combo string ในตาราง (ให้ AI ยากขึ้นเรื่อยๆ
 * ตามลำดับผู้เล่น 0-3 เหมือนกัน) */
export function pickRandomAiCatsForTier(tier: EndlessTierMeta, random: () => number): number[] {
  const span = tier.maxCat - tier.minCat
  const cats = Array.from({ length: 4 }, () => tier.minCat + Math.floor(random() * (span + 1)))
  return cats.sort((a, b) => a - b)
}

/** เหมือน searchCandidateBoard เป๊ะ แต่ตัดสินแค่ quickSolve() อย่างเดียว (ไม่มี win-rate-tolerance matching
 * ผ่าน simulate() เพราะเลเวลอินทรีย์ยังไม่มีตาราง ENDLESS_TIER_WINRATE คาลิเบรตไว้ — มติลุงเยาะ 2026-12-05:
 * MVP ก่อน ค่อยคาลิเบรตทีหลังถ้าต้องการ) คืนบอร์ดแรกที่แก้ได้จริง หรือ null ถ้าไม่มีสักตัวภายใน maxAttempts */
export function searchOrganicCandidateBoard(
  buildCandidate: (attempt: number) => StackBoardResult | null,
  maxAttempts: number
): StackBoardResult | null {
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const candidate = buildCandidate(attempt)
    if (candidate && quickSolve(candidate, QUICK_SOLVE_NODE_BUDGET)) return candidate
  }
  return null
}

export function searchCandidateBoard(
  level: number,
  buildCandidate: (attempt: number) => StackBoardResult | null,
  maxAttempts: number
): StackBoardResult | null {
  const tolerance = winrateToleranceForLevel(level)
  let best: StackBoardResult | null = null
  let bestRate = Infinity
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const candidate = buildCandidate(attempt)
    if (!candidate) continue
    if (tolerance === undefined) {
      if (quickSolve(candidate, QUICK_SOLVE_NODE_BUDGET)) return candidate
      continue
    }
    const cap = best ? Math.min(tolerance, bestRate) : tolerance
    const rate = simulateWinRate(candidate, WINRATE_SIMULATION_TRIALS, 0.25, 0, cap)
    if (rate > tolerance && rate >= bestRate) continue
    if (!quickSolve(candidate, QUICK_SOLVE_NODE_BUDGET)) continue
    if (rate <= tolerance) return candidate
    bestRate = rate
    best = candidate
  }
  return best
}
