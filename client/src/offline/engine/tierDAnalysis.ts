// tierDAnalysis.ts
// พอร์ตตรงจาก server/src/game/tierDAnalysis.ts (ยืนยันแล้วว่า pure — ไม่มี io/supabaseAdmin) เดิมเป็น
// ฟีเจอร์ "VIP Analysis" ของ Rise ตอนยังออนไลน์ (ดู server's tierDSoloRuntime.ts:384-392 ที่เรียกใช้
// จริง หลัง G3 ของแต่ละ Match/Duel ถูก commit) มติลุงเยาะ 2026-12-04: ทำฟรีให้ทุกคน ไม่ gate ด้วย VIP
// อีกต่อไป (ของเดิมฝั่ง client แค่ซ่อนปุ่มไว้หลัง profile.vip_status — ไม่มี logic ฝั่งนี้ต้องแก้)
//
// หลักการสำคัญที่ตั้งใจคงไว้ตามต้นฉบับ (ไม่ใช่บั๊ก): "bestScore" เทียบจากข้อมูลที่ผู้เล่น "รู้ได้จริง
// ก่อนล็อก Arrangement" เท่านั้น ไม่ใช่ hindsight จากผลหลังเปิดไพ่ — ถ้าไม่มี Open Challenge/Guided
// Reveal เปิดไพ่คู่แข่งครบ 3 กองไว้ก่อนหน้า knownOpponents จะว่างเปล่า แปลว่า "ชนะกอง" นับเป็น 0 เสมอ
// ทั้ง actual และ best (เทียบกันได้ยุติธรรม) เหลือแค่ Mission/Combo ที่ขึ้นกับมือตัวเองอย่างเดียวที่ขยับได้
import { compareHands, evaluateBestFive } from './handEvaluator'
import { comboBonus, missionResult, pileWinScore, type Mission } from './leagueGameplay'
import { type Card } from './deck'
import { type TierDArrangement, type TierDCommunityPiles, type TierDGameNumber, type TierDLevelState } from './tierDSolo'

/** ผลวิเคราะห์ Match/Duel ที่จบแล้ว — ไม่มีไพ่ลับของคู่แข่ง/drawPile/ไพ่ประมูลอื่นที่ไม่ได้เลือกเลย */
export type TierDMatchAnalysis = {
  matchNumber: 1 | 2 | 3
  cards: Card[]
  community: TierDCommunityPiles
  actual: TierDArrangement
  best: TierDArrangement
  actualScore: number
  bestScore: number
  actualWins: number
  bestWins: number
  actualMissionCount: number
  bestMissionCount: number
  actualCombo: number
  bestCombo: number
  pile: { actual: number[]; best: number[] }
}

type KnownOpponents = Record<string, TierDArrangement>

/** AI ที่ arrangement เปิดเผยครบ G1-G3 ให้เห็นก่อนกด READY จริง (ผ่าน Guided Reveal ของ Bronze หรือ
 * Open Challenge เท่านั้น) — เงื่อนไขเดียวกับที่ server เดิมใช้ (tierDSoloRuntime.ts เดิม) ไม่นับ bot ที่
 * เปิดให้เห็นแค่บางกอง เพราะยังไม่รู้ "มือทั้งมือ" พอจะเทียบว่าจะชนะได้จริงไหม */
export function knownTierDOpponentsBeforeReveal(level: TierDLevelState): KnownOpponents {
  const visibleBeforeReveal = new Set<TierDGameNumber>([...level.guidedRevealPiles, ...(level.openChallenge?.revealedPiles ?? [])])
  const entries = level.seats.filter(seat => seat.isBot).flatMap((seat): [string, TierDArrangement][] => {
    const layout = level.arrangements[seat.id]
    if (!layout || !([1, 2, 3] as TierDGameNumber[]).every(game => visibleBeforeReveal.has(game))) return []
    return [[seat.id, layout]]
  })
  return Object.fromEntries(entries)
}

/** เอนูเมอเรตแค่การสลับไพ่ 11 ใบที่ผู้เล่นถืออยู่จริงเท่านั้น (ไม่แตะ drawPile/ไพ่ประมูลอื่น) หา
 * Arrangement ที่คะแนนรวมสูงสุดในบรรดา Arrangement ที่ถูกกฎ (G1<G2<G3) ทั้งหมด */
export function analyzeTierDCompletedMatch(state: TierDLevelState, humanId: string, matchNumber: 1 | 2 | 3, knownOpponents: KnownOpponents = {}): TierDMatchAnalysis {
  const cards = state.dealtHands[humanId]
  const actual = state.arrangements[humanId]
  if (!cards || !actual || state.gameResults.length !== 3) throw new Error('Tier D analysis requires a completed player match')
  const opponents = Object.values(knownOpponents)
  const score = (arrangement: TierDArrangement) => scoreArrangement(state.level, arrangement, state.communityPiles, state.missions, opponents)
  const actualResult = score(actual)
  let best = actual
  let bestResult = actualResult
  eachCombination(cards, 3, pile1 => {
    const rest = without(cards, pile1)
    eachCombination(rest, 3, pile2 => {
      const candidate = { pile1, pile2, pile3: without(rest, pile2) }
      const [h1, h2, h3] = hands(candidate, state.communityPiles)
      if (compareHands(h1, h2) >= 0 || compareHands(h2, h3) >= 0) return
      const result = score(candidate)
      if (result.total > bestResult.total || result.total === bestResult.total && result.wins > bestResult.wins) { best = candidate; bestResult = result }
    })
  })
  return { matchNumber, cards: [...cards], community: cloneCommunity(state.communityPiles), actual: clone(actual), best: clone(best), actualScore: actualResult.total, bestScore: bestResult.total, actualWins: actualResult.wins, bestWins: bestResult.wins, actualMissionCount: actualResult.missions, bestMissionCount: bestResult.missions, actualCombo: actualResult.combo, bestCombo: bestResult.combo, pile: { actual: actualResult.pile, best: bestResult.pile } }
}

function scoreArrangement(level: number, arrangement: TierDArrangement, community: TierDCommunityPiles, missions: readonly Mission[], opponents: TierDArrangement[]) {
  const own = hands(arrangement, community); const pile: number[] = []; let wins = 0
  for (const game of [1, 2, 3] as TierDGameNumber[]) {
    const hand = own[game - 1]
    const opposition = opponents.map(opponent => hands(opponent, community)[game - 1])
    // คู่แข่งที่ไม่รู้จักถือว่ายังเอาชนะไม่ได้เสมอ (conservative) — ตั้งใจทำให้การรีวิวหลังจบ Level
    // ระวังไว้ก่อนในลีกที่เป็น hidden-information ล้วน
    const win = opposition.length > 0 && opposition.every(other => compareHands(hand, other) >= 0)
    const points = win ? pileWinScore(level, game, hand.rank, false) : 0
    pile.push(points); if (win) wins++
  }
  const missionOutcomes = missions.map(mission => missionResult(mission, own[mission.pile - 1].rank))
  const missionPoints = missionOutcomes.reduce((sum, result) => sum + result.score + result.penalty, 0)
  const combo = missions.length >= 2 ? comboBonus(missions, missionOutcomes.map(result => result.complete), () => 0) : 0
  const sweep = wins === 3 ? 5 : 0
  return { total: pile.reduce((sum, points) => sum + points, 0) + missionPoints + combo + sweep, pile, wins, missions: missionOutcomes.filter(result => result.complete).length, combo }
}
function hands(arrangement: TierDArrangement, community: TierDCommunityPiles) { return [evaluateBestFive([...arrangement.pile1, ...community.pile1]), evaluateBestFive([...arrangement.pile2, ...community.pile2]), evaluateBestFive([...arrangement.pile3, ...community.pile3])] }
function eachCombination(cards: readonly Card[], size: number, visit: (cards: Card[]) => void) { const choose = (start: number, selected: Card[]) => { if (selected.length === size) { visit(selected); return } for (let i = start; i <= cards.length - (size - selected.length); i++) choose(i + 1, [...selected, cards[i]]) }; choose(0, []) }
function without(cards: readonly Card[], removed: readonly Card[]) { const ids = new Set(removed.map(card => `${card.rank}-${card.suit}`)); return cards.filter(card => !ids.has(`${card.rank}-${card.suit}`)) }
function clone(arrangement: TierDArrangement): TierDArrangement { return { pile1: [...arrangement.pile1], pile2: [...arrangement.pile2], pile3: [...arrangement.pile3] } }
function cloneCommunity(community: TierDCommunityPiles): TierDCommunityPiles { return { pile1: [...community.pile1], pile2: [...community.pile2], pile3: [...community.pile3] } }
