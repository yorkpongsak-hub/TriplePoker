// scoring.ts
// Poker hand evaluation ของ Stack engine — พอร์ตตรงจาก docs/reference/stack_prototype.html's Stack
// module (categoryOf=F, bestScoreWild=R, handRank=Z, scorePile=L0 + internal scoreFiveCards=b0,
// bestOfFive=J) ห้ามแก้ logic แม้แต่จุดเดียว เพราะต้องให้ผลตรงกับ bundle ต้นฉบับ (golden test)
//
// คะแนนทุกค่าในไฟล์นี้เป็น "packed score" เลขเดียว = category*15^5 + tiebreak 5 หลัก (base-15)
// category: 0=high card..4=straight,5=flush,6=full house,7=quad,8=straight/royal flush (แยกกันตรง
// handRank ด้วยการเช็ค tiebreak หลักแรก) — ต้องผ่าน categoryOf()/handRank() ถึงจะได้หมวด 0-9 จริง

import { buildDeck, isJoker, type StackCard } from './cards'

const RANK_COUNT_DIGITS = 5
const CATEGORY_BASE = 15 ** RANK_COUNT_DIGITS

/** ประเมิน 5 ใบตรงๆ (ไม่มี wild) → packed score เดียว */
function scoreFiveCards(cards: StackCard[]): number {
  const ranksDesc = cards.map(c => c.rank).sort((a, b) => b - a)
  const isFlush = cards.every(c => c.suit === cards[0].suit)
  const uniqueRanks = [...new Set(ranksDesc)]
  let straightHigh = 0
  if (uniqueRanks.length === 5) {
    if (ranksDesc[0] - ranksDesc[4] === 4) straightHigh = ranksDesc[0]
    else if (ranksDesc[0] === 14 && ranksDesc[1] === 5) straightHigh = 5 // wheel: A-2-3-4-5
  }
  const countByRank = new Map<number, number>()
  ranksDesc.forEach(r => countByRank.set(r, (countByRank.get(r) ?? 0) + 1))
  const entries = [...countByRank.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])
  const byCountThenRank = entries.map(([rank]) => rank)

  let category: number
  let tiebreak: number[]
  if (straightHigh && isFlush) { category = 8; tiebreak = [straightHigh] }
  else if (entries[0][1] === 4) { category = 7; tiebreak = byCountThenRank }
  else if (entries[0][1] === 3 && entries[1][1] === 2) { category = 6; tiebreak = byCountThenRank }
  else if (isFlush) { category = 5; tiebreak = ranksDesc }
  else if (straightHigh) { category = 4; tiebreak = [straightHigh] }
  else if (entries[0][1] === 3) { category = 3; tiebreak = byCountThenRank }
  else if (entries[0][1] === 2 && entries[1][1] === 2) { category = 2; tiebreak = byCountThenRank }
  else if (entries[0][1] === 2) { category = 1; tiebreak = byCountThenRank }
  else { category = 0; tiebreak = ranksDesc }

  let packed = category
  for (let i = 0; i < RANK_COUNT_DIGITS; i++) packed = packed * 15 + (tiebreak[i] ?? 0)
  return packed
}

/** ดีที่สุดจาก 5 ใบที่เลือกได้จาก pool (3-8 ใบ) — ไล่ทุก combination 5-of-N แบบ brute force */
export function bestOfFive(cards: StackCard[]): number {
  if (cards.length === 5) return scoreFiveCards(cards)
  let best = -1
  const n = cards.length
  for (let a = 0; a < n; a++)
    for (let b = a + 1; b < n; b++)
      for (let c = b + 1; c < n; c++)
        for (let d = c + 1; d < n; d++)
          for (let e = d + 1; e < n; e++) {
            const score = scoreFiveCards([cards[a], cards[b], cards[c], cards[d], cards[e]])
            if (score > best) best = score
          }
  return best
}

const WILD_CANDIDATES: StackCard[] = buildDeck('A').map(c => ({ ...c, id: `W-${c.id}` }))
const wildScoreCache = new Map<string, number>()
const WILD_CACHE_LIMIT = 200000

/** เหมือน bestOfFive แต่รองรับ Joker (wild) — ตัด Joker ทุกใบออกแล้วลองแทนด้วยไพ่เดี่ยว 1 ใบที่ให้คะแนน
 * สูงสุด (เกม/generator ไม่เคยวางเกิน 1 Joker ต่อกองอยู่แล้ว logic นี้จึงไม่ต้องรองรับ >1 wild จริง) */
export function bestScoreWild(cards: StackCard[]): number {
  if (cards.filter(isJoker).length === 0) return bestOfFive(cards)
  const naturals = cards.filter(c => !isJoker(c))
  const cacheKey = naturals.map(c => c.rank * 4 + c.suit).sort((a, b) => a - b).join(',')
  const cached = wildScoreCache.get(cacheKey)
  if (cached !== undefined) return cached
  const countByRank = new Map<number, number>()
  naturals.forEach(c => countByRank.set(c.rank, (countByRank.get(c.rank) ?? 0) + 1))
  let best = -1
  for (const candidate of WILD_CANDIDATES) {
    if ((countByRank.get(candidate.rank) ?? 0) >= 4) continue
    const score = bestOfFive([...naturals, candidate])
    if (score > best) best = score
  }
  if (wildScoreCache.size > WILD_CACHE_LIMIT) wildScoreCache.clear()
  wildScoreCache.set(cacheKey, best)
  return best
}

/** แยก category 0-8 จาก packed score (ยังไม่แยก Royal Flush) */
export function categoryOf(packedScore: number): number {
  return Math.floor(packedScore / CATEGORY_BASE)
}

/** category 0-9 จริง (9 = Royal Flush แยกจาก Straight Flush ธรรมดา) */
export function handRank(packedScore: number): number {
  const category = categoryOf(packedScore)
  if (category !== 8) return category
  const topTiebreak = Math.floor(packedScore / 15 ** 4) % 15
  return topTiebreak === 14 ? 9 : 8
}

export interface StackPileResult {
  won: boolean
  points: number
  gap: number
}

/** เทียบไพ่ pile ของผู้เล่น (+ community) กับคะแนนเป้าของ AI กองนั้น — points = 2^gap ของ handRank */
export function scorePile(pileCards: StackCard[], communityCards: StackCard[], aiScore: number): StackPileResult {
  const playerScore = bestScoreWild([...pileCards, ...communityCards])
  if (playerScore < aiScore) return { won: false, points: 0, gap: 0 }
  const gap = Math.max(0, handRank(playerScore) - handRank(aiScore))
  return { won: true, points: 2 ** gap, gap }
}
