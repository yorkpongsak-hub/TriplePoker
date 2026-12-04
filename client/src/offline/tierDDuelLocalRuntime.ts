// tierDDuelLocalRuntime.ts
// Local (ออฟไลน์) runtime สำหรับ Rise Duel (Lv.1000+) — คู่กับ tierDSoloLocalRuntime.ts ของ Rise ปกติ
// engine บริสุทธิ์อยู่ที่ engine/tierDRiseDuel.ts (3 ดวล 1v1 ล็อกลำดับ + แลกไพ่) ประกอบร่วมกับ
// engine/tierDSolo.ts ตัวเดียวกับ Solo (สร้าง Level เดียวครั้งเดียว ทุกดวลใช้ deck/communityPiles
// ชุดเดียวกัน — resetTierDForNextDuel() รีเซ็ตแค่ scores/gameResults/fouled/games ไม่สร้าง deck ใหม่)
//
// Full System (มติลุงเยาะ 2026-12-04): Duel เดิมผูกกับ TOKEN wallet จริง (buy-in 1,000 / เดิมพัน
// 200-300-500 / ค่าธรรมเนียมแลกไพ่ 50-100) — v1.0 offline ไม่มี wallet แยกของ Rise เอง เลยใช้
// profile.tokens ตัวเดียวกับที่ทั้งแอปใช้อยู่แล้ว (addTokens/spendTokens ใน playerStore.ts มีกฎ
// "ห้ามติดลบ" อยู่แล้ว) แทนการสร้าง wallet ใหม่แยกต่างหาก — milestone reward เดิมของ Rise
// (claimTierDMilestone level 250/500 = 10,000 token ต่อครั้ง) เป็นแหล่งทุนตั้งต้นตามธรรมชาติก่อนถึง Lv.1000

import {
  createTierDLevel,
  resetTierDForNextDuel,
  type TierDLevelState,
  type TierDGameNumber,
} from './engine/tierDSolo'
import { analyzeTierDCompletedMatch, knownTierDOpponentsBeforeReveal, type TierDMatchAnalysis } from './engine/tierDAnalysis'
import {
  TIER_D_DUEL_ECONOMY,
  tierDDuelActive,
  tierDDuelStake,
  tierDDuelExchangeFee,
  tierDDuelWon,
  settleTierDDuel,
  recordTierDDuelResult,
  tierDDuelRankingScore,
  tierDDuelExchangeableOpponentPiles,
  exchangeTierDDuelCard,
  chooseTierDAiExchange,
  type TierDDuelSettlement,
} from './engine/tierDRiseDuel'
import { newMatchItemState, type MatchItemState } from './engine/unifiedTierRules'
import {
  TIER_D_SOLO_HUMAN_ID,
  completeLevel,
  type TierDSoloMatchOutcome,
} from './tierDSoloLocalRuntime'
import { usePlayerStore } from './playerStore'

export type TierDDuelSession = {
  state: TierDLevelState
  currentGame: TierDGameNumber
  committedThrough: number
  items: MatchItemState
  levelStartedAt: number
  /** Post-match Analysis ของดวลที่จบไปแล้วใน Level นี้ (สูงสุด 3 — ดู settleCurrentDuel) เหมือน
   * Solo's TierDSoloSession.analysisSnapshots ฟรีให้ทุกคนเช่นกัน */
  analysisSnapshots: TierDMatchAnalysis[]
}

/** ยอดรวมที่ต้องมีอย่างน้อยก่อนเข้า Duel ได้ — buy-in + เดิมพันทั้ง 3 ดวลรวมกัน (กรณีเลวร้ายสุดคือ
 * เสมอทุกดวล ได้เงินคืนเท่าเดิมพันเป๊ะทุกครั้ง ไม่มีทางเสียมากกว่านี้ระหว่างเล่น — ดูสูตร settleTierDDuel) */
export const TIER_D_DUEL_ENTRY_RESERVE: number =
  TIER_D_DUEL_ECONOMY.buyIn + TIER_D_DUEL_ECONOMY.stakes.reduce((sum, stake) => sum + stake, 0)

export function canAffordTierDDuelEntry(tokens: number): boolean {
  return tokens >= TIER_D_DUEL_ENTRY_RESERVE
}

export type TierDDuelStartResult =
  | { ok: true; session: TierDDuelSession }
  | { ok: false; reason: string }

function currentDuelOpponentId(state: TierDLevelState): string {
  const opponentId = state.duel?.order[state.duel.current]?.id
  if (!opponentId) throw new Error('No active Duel opponent')
  return opponentId
}

/** หัก buy-in + เดิมพันดวลแรกจริงตอนเริ่ม (ante ล่วงหน้าทุกดวล ไม่ใช่หักตอนจบ) — เรียกจาก
 * startTierDDuelLevel() กับตอนขึ้นดวลถัดไปใน resolveDuelSwapAndAdvance() */
function spendStakeForCurrentDuel(state: TierDLevelState): void {
  if (!state.duel) throw new Error('spendStakeForCurrentDuel ใช้ได้เฉพาะ Level ที่มี Duel เท่านั้น')
  const stake = tierDDuelStake(state.duel.current)
  // ผ่านเกณฑ์ TIER_D_DUEL_ENTRY_RESERVE มาแล้วตั้งแต่ตอนเข้า Duel — เดิมพันทุกดวลต้องจ่ายได้เสมอ
  // (ชนะดวลก่อนหน้าไม่เคยได้เงินคืนน้อยกว่าเดิมพัน ดู settleTierDDuel) ถ้าหักไม่ผ่านคือ invariant พัง
  if (!usePlayerStore.getState().spendTokens(stake)) throw new Error('Insufficient tokens for Duel stake despite entry reserve check')
}

/** เริ่ม Rise Duel level ใหม่ (level ปัจจุบันใน playerStore ต้อง >= 1000) — หัก buy-in + เดิมพันดวลแรก
 * จริงก่อนคืน session; คืน {ok:false} เฉยๆ ถ้าเงินไม่พอ (ไม่หักอะไรเลย) ให้ UI โชว์ข้อความแทน throw */
export function startTierDDuelLevel(random: () => number = Math.random): TierDDuelStartResult {
  const level = usePlayerStore.getState().profile?.tierDSolo.level ?? 1
  if (!tierDDuelActive(level)) throw new Error('startTierDDuelLevel ใช้ได้เฉพาะ Level >= 1000 เท่านั้น')
  const tokens = usePlayerStore.getState().profile?.tokens ?? 0
  if (!canAffordTierDDuelEntry(tokens)) {
    return { ok: false, reason: `Need ${TIER_D_DUEL_ENTRY_RESERVE} tokens to challenge the Duel ladder (have ${tokens}).` }
  }
  if (!usePlayerStore.getState().spendTokens(TIER_D_DUEL_ECONOMY.buyIn)) {
    return { ok: false, reason: 'Insufficient tokens for the Duel buy-in.' }
  }
  const state = createTierDLevel(level, TIER_D_SOLO_HUMAN_ID, random)
  spendStakeForCurrentDuel(state)
  return {
    ok: true,
    session: { state, currentGame: 1, committedThrough: 0, items: newMatchItemState(), levelStartedAt: Date.now(), analysisSnapshots: [] },
  }
}

export type TierDDuelSettleOutcome =
  | { kind: 'duel_failed'; settlement: TierDDuelSettlement; levelOutcome: TierDSoloMatchOutcome }
  | { kind: 'duel_won_swap'; settlement: TierDDuelSettlement; opponentId: string; exchangeFee: number; exchangeablePiles: ReturnType<typeof tierDDuelExchangeableOpponentPiles> }
  | { kind: 'level_complete'; settlement: TierDDuelSettlement; levelOutcome: TierDSoloMatchOutcome }

/** เรียกหลัง G3 ของดวลปัจจุบันถูก commit แล้ว (session.committedThrough===3) — ตัดสินแพ้ชนะดวลนี้,
 * settle เดิมพันจริง (เงินที่ ante ไปตอนเริ่มดวลคืนมาเป็น grossPayout เสมอถ้าชนะ/เสมอ), แล้วแยก 3 ทาง:
 * แพ้ = จบ Level ทันที (ไม่มีดวลถัดไป) / ชนะดวล 1-2 = เปิด SWAP (แลกไพ่กับคู่ต่อสู้ที่เพิ่งแพ้) / ชนะดวล 3 = จบ Level ชนะ */
export function settleCurrentDuel(session: TierDDuelSession, random: () => number = Math.random): TierDDuelSettleOutcome {
  const { state } = session
  if (!state.duel) throw new Error('settleCurrentDuel ใช้ได้เฉพาะ Duel session เท่านั้น')
  if (session.committedThrough < 3) throw new Error('Commit G3 before settling the Duel')
  const opponentId = currentDuelOpponentId(state)
  const playerScore = state.scores[TIER_D_SOLO_HUMAN_ID] ?? 0
  const opponentScore = state.scores[opponentId] ?? 0
  const won = tierDDuelWon(playerScore, opponentScore)
  const stake = tierDDuelStake(state.duel.current)
  session.analysisSnapshots.push(analyzeTierDCompletedMatch(state, TIER_D_SOLO_HUMAN_ID, (state.duel.current + 1) as 1 | 2 | 3, knownTierDOpponentsBeforeReveal(state)))
  const settlement = settleTierDDuel(stake, playerScore, opponentScore)
  recordTierDDuelResult(state.duel, { opponentId, playerScore, opponentScore, won, settlement })
  usePlayerStore.getState().addTokens(settlement.grossPayout)

  if (!won) {
    state.duel.phase = 'FAILED'
    const elapsedMs = Math.max(0, Date.now() - session.levelStartedAt)
    const levelOutcome = completeLevel(state.level, false, elapsedMs, tierDDuelRankingScore(state.duel), random)
    return { kind: 'duel_failed', settlement, levelOutcome }
  }

  if (state.duel.current >= 2) {
    state.duel.phase = 'COMPLETE'
    const elapsedMs = Math.max(0, Date.now() - session.levelStartedAt)
    const levelOutcome = completeLevel(state.level, true, elapsedMs, tierDDuelRankingScore(state.duel), random)
    return { kind: 'level_complete', settlement, levelOutcome }
  }

  state.duel.phase = 'SWAP'
  return {
    kind: 'duel_won_swap',
    settlement,
    opponentId,
    exchangeFee: tierDDuelExchangeFee(state.duel.current as 0 | 1),
    exchangeablePiles: tierDDuelExchangeableOpponentPiles(state, opponentId),
  }
}

/** หา index ใน dealtHands ของ seat ใดก็ได้ (ไม่ใช่แค่ผู้เล่นเหมือน tierDSoloLocalRuntime.ts's
 * dealtHandIndexOf) จากไพ่ที่กำลังโชว์อยู่ — ต้องใช้คู่กับ requestTierDDuelExchange เพราะ
 * exchangeablePiles.pile1/pile2 เป็นรูป arrangement (3+3 ใบ) ไม่ใช่ dealtHands (11 ใบ) ตำแหน่งจึงไม่ตรง
 * กันต้องหาด้วย identity เสมอ ใช้ได้ทั้งไพ่ของผู้เล่นเอง (seatId=TIER_D_SOLO_HUMAN_ID) และของคู่ต่อสู้ */
export function seatDealtHandIndexOf(session: TierDDuelSession, seatId: string, card: { rank: string; suit: string }): number {
  return session.state.dealtHands[seatId].findIndex((c) => c.rank === card.rank && c.suit === card.suit)
}

/** ผู้เล่นเลือกซื้อไพ่ 1 ใบจากคู่ต่อสู้ที่เพิ่งแพ้ (เฉพาะ G1/G2 ที่เปิดเผยแล้ว) จ่ายค่าธรรมเนียมจริง —
 * คืน false เฉยๆ ถ้าเงินไม่พอ (ไม่หักอะไร ไม่แลกไพ่) ให้ UI ปิดปุ่มแทน */
export function requestTierDDuelExchange(
  session: TierDDuelSession, opponentId: string, playerCardIndex: number, opponentCardIndex: number, fee: number,
): boolean {
  if (!usePlayerStore.getState().spendTokens(fee)) return false
  exchangeTierDDuelCard(session.state, TIER_D_SOLO_HUMAN_ID, opponentId, playerCardIndex, opponentCardIndex)
  return true
}

/** AI คู่ต่อสู้ "ดวลถัดไป" อาจซื้อไพ่ 1 ใบจากคู่ต่อสู้ที่ผู้เล่นเพิ่งเอาชนะเช่นกัน (ไม่เสียเงินผู้เล่นเลย
 * — เป็นค่าใช้จ่ายฝั่ง AI เอง, chooseTierDAiExchange เป็น deterministic ล้วนไม่มีสุ่ม) เรียกหลัง
 * requestTierDDuelExchange (หรือข้ามไปเลยถ้าผู้เล่นไม่แลก) ก่อน advanceToNextTierDDuel เสมอ — ต้องเห็น
 * arrangement ของ defeated opponent ก่อนมันถูกทิ้งไป (resetTierDForNextDuel ไม่สร้าง arrangement ใหม่
 * ให้ที่นั่งที่แพ้ไปแล้ว ดูคอมเมนต์ใน engine/tierDSolo.ts) */
export function resolveTierDDuelAiExchange(session: TierDDuelSession): void {
  const { state } = session
  if (!state.duel || state.duel.current >= 2) return
  const nextOpponentId = state.duel.order[state.duel.current + 1]?.id
  const defeatedOpponentId = state.duel.order[state.duel.current].id
  if (!nextOpponentId) return
  const fee = tierDDuelExchangeFee(state.duel.current as 0 | 1)
  const choice = chooseTierDAiExchange(state, nextOpponentId, defeatedOpponentId, fee, tierDDuelStake(state.duel.current))
  if (!choice) return
  exchangeTierDDuelCard(state, nextOpponentId, defeatedOpponentId, choice.aiCardIndex, choice.revealedCardIndex)
}

/** ปิด SWAP phase แล้วเปิดดวลถัดไปจริง — หัก ante เดิมพันดวลใหม่ทันที (เหมือน startTierDDuelLevel ตอนเริ่ม
 * ดวลแรก) คืน currentGame กลับไป G1 ให้ arrange ใหม่ (resetTierDForNextDuel ล้าง games/fouled/scores ให้แล้ว
 * แต่ไม่แตะ arrangements เดิม — ผู้เล่นยังต้องกด READY ใหม่เพราะไพ่อาจเปลี่ยนจากการแลก) */
export function advanceToNextTierDDuel(session: TierDDuelSession, random: () => number = Math.random): void {
  resetTierDForNextDuel(session.state, random)
  session.currentGame = 1
  session.committedThrough = 0
  session.items = newMatchItemState()
  spendStakeForCurrentDuel(session.state)
}

/** ชื่อ/ของคู่ต่อสู้ปัจจุบันของดวลนี้ ให้ UI แสดงคิวดวล 1/2/3 */
export function currentTierDDuelOpponentId(session: TierDDuelSession): string {
  return currentDuelOpponentId(session.state)
}
