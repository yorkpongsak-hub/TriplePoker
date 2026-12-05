// tierDSoloLocalRuntime.ts
// Local (ออฟไลน์) runtime สำหรับ Tier D Solo — แทนที่ server/src/game/tierDSoloRuntime.ts
// ที่เดิมห่อ engine บริสุทธิ์ด้วย io:Server + supabaseAdmin ด้วยการเรียก engine ตรงๆ แล้วเซฟผล
// ลง playerStore.ts แทนการ emit/เขียน DB
//
// ขอบเขตรอบนี้ (Step 2 ของแผนพอร์ต Tier D Solo): เฉพาะ loop หลัก level 1-999 (คู่ต่อสู้ปกติสูงสุด
// 3 ตัวพร้อมกัน) เท่านั้น — ไม่รวม Duel sub-mode (level>=1000, ดู engine/tierDRiseDuel.ts),
// ไม่รวม royal-flush broadcast/leaderboard/mini-tournament (เก็บไว้ทำเวอร์ชัน local ทีหลังตามมติ),
// ไม่รวม timer/freeze/VFX-pause choreography ของ tierDSoloRuntime.ts เดิม (เป็นเรื่องจังหวะ
// socket round-trip จริง ฝั่ง local เรียกฟังก์ชันตรงๆ ไม่มี network latency ให้ป้องกัน —
// จังหวะ animation ของหน้าจอเป็นงานขั้นถัดไปที่จะจัดการเองฝั่ง client ได้เลยโดยไม่ต้องมี server
// คอยกันพลาดเหมือนเดิม)
//
// engine/ ทั้งโฟลเดอร์เป็นไฟล์ก็อปมาจาก server/src/game/ ตรงๆ (ยืนยันแล้วว่า pure — ไม่มี import
// supabaseAdmin/redis/socket.io เลยสักจุดในทั้ง 17 ไฟล์) ไม่ได้แก้โค้ดข้างในเพื่อให้ diff กับ
// ต้นฉบับง่ายถ้า engine ฝั่ง server อัปเดตทีหลัง

import {
  createTierDLevel,
  dealTierDSoloMatch2,
  tierDRiseTwoMatchActive,
  tierDRiseLastMatchNumber,
  submitTierDArrangement,
  submitTierDUndoArrangement,
  swapTierDHandCard,
  shuffleTierDHand,
  resolveTierDGame,
  rollbackTierDGame,
  commitTierDCombo,
  applyTierDLevelOutcome,
  type TierDLevelState,
  type TierDArrangement,
  type TierDGameNumber,
  type TierDGameResolution,
} from './engine/tierDSolo'
import { isSharedArrangementFoul } from './engine/sharedCardRules'
import { analyzeTierDCompletedMatch, knownTierDOpponentsBeforeReveal, type TierDMatchAnalysis } from './engine/tierDAnalysis'
import { levelRewardSchedule, tierDLevelRewardPlan } from './engine/tierDRewards'
import { resolveGameRules, itemPolicyError, newMatchItemState, domainItem, type MatchItemState } from './engine/unifiedTierRules'
import { usePlayerStore, TIER_D_ITEM_KEYS, type TierDItemKey } from './playerStore'
import { submitFastestTime, submitLongestStreak } from '../services/playGamesService'
import { shouldShowSoloInterstitial } from '../ads/soloInterstitialSchedule'

export const TIER_D_SOLO_HUMAN_ID = 'local-player'

export type TierDSoloSession = {
  state: TierDLevelState
  currentGame: TierDGameNumber
  // Full System (มติลุงเยาะ 2026-12-05, แก้ไขรอบสอง): League AI 1 ตัว = 2 แมตซ์/เลเวล (ดู
  // dealTierDSoloMatch2) · League AI 2-3 ตัว = 3 แมตซ์/เลเวลเหมือนเดิม (ไพ่ไม่พอแจกแมตช์ 2 แบบใหม่ —
  // ดู tierDRiseTwoMatchActive/tierDRiseLastMatchNumber ใน engine/tierDSolo.ts)
  matchNumber: 1 | 2 | 3
  /** รวมคะแนนของทุก Match ใน Level เดียวกัน (แยกจาก state.scores ที่เป็นแค่ Match ปัจจุบัน) */
  cumulativeScores: Record<string, number>
  items: MatchItemState
  committedThrough: number
  levelStartedAt: number
  /** Post-match Analysis ของ Match ที่จบไปแล้วใน Level นี้ (สูงสุด 2 หรือ 3 ตาม tierDRiseLastMatchNumber
   * — ดู finishMatch) ฟรีให้ทุกคน ไม่ gate VIP แล้ว (มติลุงเยาะ 2026-12-04 — v1.0 ออฟไลน์ไม่มี concept
   * VIP/login อยู่แล้ว) */
  analysisSnapshots: TierDMatchAnalysis[]
}

/** รูปร่างขั้นต่ำที่ฟังก์ชัน arrange/reveal/item ด้านล่างต้องการจริงๆ (state/currentGame/committedThrough/
 * items) — TierDSoloSession เข้ากันได้อยู่แล้วโดยไม่ต้องแก้ไข tierDDuelLocalRuntime.ts's TierDDuelSession
 * ก็มี field ชุดเดียวกันนี้ (field อื่นต่างกันไปตาม Duel เอง) เลยเรียกฟังก์ชันพวกนี้ซ้ำได้ตรงๆ ไม่ต้อง
 * ก็อปโค้ด G1/G2/G3 arrange-reveal-commit ซ้ำสองชุด (Solo กับ Duel ใช้ loop เดียวกันเป๊ะ ต่างกันแค่ว่า
 * จบแล้วไปไหนต่อ) */
export interface TierDArrangeSession {
  state: TierDLevelState
  currentGame: TierDGameNumber
  committedThrough: number
  items: MatchItemState
}

function freshMatchState(level: number, random: () => number, comboBotId?: string): TierDLevelState {
  return createTierDLevel(level, TIER_D_SOLO_HUMAN_ID, random, comboBotId ? { comboBotId } : undefined)
}

function buildFreshSession(level: number, random: () => number): TierDSoloSession {
  const state = freshMatchState(level, random)
  return {
    state,
    currentGame: 1,
    matchNumber: 1,
    cumulativeScores: Object.fromEntries(state.seats.map((seat) => [seat.id, 0])),
    items: newMatchItemState(),
    committedThrough: 0,
    levelStartedAt: Date.now(),
    analysisSnapshots: [],
  }
}

// เก็บ session ที่คำนวณล่วงหน้าไว้ช่องเดียว (ไม่ persist ข้าม app restart) — ใช้คู่กับ
// prefetchTierDSoloLevel() ที่หน้า levelComplete เรียกผ่าน InteractionManager ระหว่างโชว์ผลลัพธ์
// กัน startTierDSoloLevel() ต้องรอ AI arrangement search (หนักขึ้นตาม level) สดตอนกดปุ่มเล่นต่อ
let prefetchedSession: { level: number; session: TierDSoloSession } | null = null

/** เริ่ม Level ใหม่จาก level ปัจจุบันใน playerStore (ไม่มี profile = เริ่มที่ level 1) — ใช้ของที่
 * prefetch ไว้ล่วงหน้าถ้า level ตรงกัน (รีเซ็ต levelStartedAt ให้ตรงเวลาที่ผู้เล่นเริ่มเล่นจริง)
 * random เป็น parameter แยกไว้ (เหมือน engine เอง) ให้เทสคุมผลลัพธ์แบบ deterministic ได้ */
export function startTierDSoloLevel(random: () => number = Math.random): TierDSoloSession {
  const level = usePlayerStore.getState().profile?.tierDSolo.level ?? 1
  if (prefetchedSession && prefetchedSession.level === level) {
    const session = prefetchedSession.session
    prefetchedSession = null
    session.levelStartedAt = Date.now()
    return session
  }
  return buildFreshSession(level, random)
}

/** คำนวณ session ของ level ปัจจุบันใน playerStore ล่วงหน้า (เรียกตอนโชว์หน้า levelComplete ผ่าน
 * InteractionManager — ตอนนั้น level ใน store ถูก clearSoloLevel/failSoloLevel อัปเดตแล้วเรียบร้อย
 * เลยตรงกับ level ที่ startTierDSoloLevel() จะอ่านจริงพอดี ไม่ว่าชนะ (เลื่อนไป N+1) หรือแพ้ (N เดิม) */
export function prefetchTierDSoloLevel(random: () => number = Math.random): void {
  const level = usePlayerStore.getState().profile?.tierDSolo.level ?? 1
  if (prefetchedSession?.level === level) return
  prefetchedSession = { level, session: buildFreshSession(level, random) }
}

/** ล้าง cache ที่ prefetch ไว้ — ใช้กันเทสชุดต่างๆ เห็น cache ค้างจากเคสก่อนหน้า */
export function clearTierDSoloPrefetch(): void {
  prefetchedSession = null
}

// เก็บ state ของ Match ถัดไปใน Level เดียวกัน (ตั้งแต่มติลุงเยาะ 2026-12-05 — ทั้งเส้นทาง 2 แมตซ์
// (League AI 1 ตัว, dealTierDSoloMatch2) และเส้นทางเดิม 3 แมตซ์ (League AI 2-3 ตัว, freshMatchState))
// ที่คำนวณล่วงหน้าไว้ — คนละช่องกับ prefetchedSession ด้านบน (นั่นคือ Level ถัดไป) บั๊กที่พบ 2026-12-05:
// finishMatch() เดิมเรียก freshMatchState()→createTierDLevel() (AI arrangement search เดียวกัน หนักขึ้น
// ตาม level) สดตอนกดปุ่ม "SEE MATCH RESULT" ตรงๆ ไม่มี prefetch คุมเหมือนตอนขึ้น Level ใหม่เลย ทำให้จอ
// ค้างยาวหลังกดปุ่ม — มิติเดียวกับที่ prefetchTierDSoloLevel แก้ไปแล้วแต่ไม่ครอบคลุม Match ถัดไปไว้ด้วย
let prefetchedNextMatchState: { level: number; matchNumber: 2 | 3; comboBotId?: string; state: TierDLevelState } | null = null

/** คำนวณ state ของ Match ถัดไปใน Level เดียวกันล่วงหน้า (เรียกตอน G3 ของ Match ปัจจุบันหงายผลแล้ว ผ่าน
 * InteractionManager ระหว่างที่ผู้เล่นยังดู WinnerHandShowcase/retire VFX อยู่ — มีเวลาหลายวินาทีให้
 * คำนวณเสร็จก่อนปุ่ม "SEE MATCH RESULT" จะโผล่เสมอ) ไม่มีผลถ้าเป็นแมตช์สุดท้ายของ Level แล้ว (ไม่มี
 * "Match ถัดไป" ให้ prefetch — จบ Level ไปใช้ prefetchTierDSoloLevel ที่มีอยู่แล้วแทน) */
export function prefetchTierDSoloNextMatch(session: TierDSoloSession, random: () => number = Math.random): void {
  const level = session.state.level
  const lastMatch = tierDRiseLastMatchNumber(level)
  if (session.matchNumber >= lastMatch) return
  const nextMatchNumber = (session.matchNumber + 1) as 2 | 3
  const comboBotId = session.state.comboBotId
  if (prefetchedNextMatchState && prefetchedNextMatchState.level === level && prefetchedNextMatchState.matchNumber === nextMatchNumber && prefetchedNextMatchState.comboBotId === comboBotId) return
  let state: TierDLevelState
  if (tierDRiseTwoMatchActive(level)) {
    state = dealTierDSoloMatch2(session.state, random)
  } else {
    state = freshMatchState(level, random, comboBotId)
    state.missionStreak = session.state.missionStreak
  }
  prefetchedNextMatchState = { level, matchNumber: nextMatchNumber, comboBotId, state }
}

/** ล้าง cache ที่ prefetch ไว้ — ใช้กันเทสชุดต่างๆ เห็น cache ค้างจากเคสก่อนหน้า (เหมือน clearTierDSoloPrefetch) */
export function clearTierDSoloNextMatchPrefetch(): void {
  prefetchedNextMatchState = null
}

export function submitArrangement(session: TierDArrangeSession, arrangement: TierDArrangement): void {
  submitTierDArrangement(session.state, TIER_D_SOLO_HUMAN_ID, arrangement)
}

export function submitUndoArrangement(session: TierDArrangeSession, arrangement: TierDArrangement, unlockedFrom: TierDGameNumber): void {
  submitTierDUndoArrangement(session.state, TIER_D_SOLO_HUMAN_ID, arrangement, unlockedFrom)
}

export function swapHandCard(session: TierDArrangeSession, cardIndex: number): void {
  swapTierDHandCard(session.state, TIER_D_SOLO_HUMAN_ID, cardIndex)
}

/** หา index ใน dealtHands (ลำดับแจกจริง) ของไพ่ใบที่กำลังโชว์อยู่ที่ตำแหน่งหนึ่งใน arrangement ของ UI —
 * ต้องหาด้วย identity เพราะผู้เล่นอาจสลับไพ่ข้ามกองมาก่อนแล้ว ตำแหน่งใน arrangement จึงไม่ตรงกับ dealtHands */
export function dealtHandIndexOf(session: TierDArrangeSession, card: { rank: string; suit: string }): number {
  return session.state.dealtHands[TIER_D_SOLO_HUMAN_ID].findIndex((c) => c.rank === card.rank && c.suit === card.suit)
}

/** ยกไพ่ 11 ใบทั้งมือคืน drawPile แล้วจับใหม่ทั้งชุด (item "shuffle") — ก่อน READY เท่านั้น */
export function shuffleHandLocal(session: TierDArrangeSession, random: () => number = Math.random): void {
  shuffleTierDHand(session.state, TIER_D_SOLO_HUMAN_ID, random)
}

/** เลือกกองที่จะคูณคะแนน ×2 (item "double_pile" / xX ใน unifiedTierRules) — ต้องเลือกก่อน READY
 * แล้วค่อยมีผลจริงตอน revealCurrentGame ของกองนั้นมาถึง */
export function setDoublePileTarget(session: TierDArrangeSession, pile: TierDGameNumber): void {
  session.items.xX = { effect: 'SCORE_MULTIPLIER', pile, multiplier: 2 }
}

export function revealCurrentGame(session: TierDArrangeSession): TierDGameResolution {
  const doubled = session.items.xX
  const options = doubled && doubled.pile === session.currentGame
    ? { doubledSeatId: TIER_D_SOLO_HUMAN_ID, doubledPile: session.currentGame }
    : undefined
  const resolution = resolveTierDGame(session.state, session.currentGame, options)
  // ล็อก item อื่นทั้งหมดไว้จนกว่าจะ Undo แก้ไข ถ้ากองนี้ (จาก Arrangement เดิม) กลายเป็นฟาวล์ —
  // ดู itemPolicyError ของ unifiedTierRules.ts ที่บังคับว่า foulPendingRecovery เคลียร์ได้ด้วย Undo เท่านั้น
  session.items.foulPendingRecovery = session.state.fouled[TIER_D_SOLO_HUMAN_ID] === true
  return resolution
}

/** เช็ค G1 < G2 < G3 สดก่อน submitArrangement จริง — submitTierDArrangement() ของ engine
 * ไม่ throw เมื่อ order ผิด (แค่บันทึกเป็น foul เงียบๆ) จุดนี้ให้ UI เตือนผู้เล่นได้ก่อนล็อกไพ่จริง */
export function isTierDArrangementLegal(session: TierDArrangeSession, arrangement: TierDArrangement): boolean {
  return !isSharedArrangementFoul(arrangement, session.state.communityPiles)
}

// ─── Match Timer (local-only — เดิมโดนตัดออกตอนพอร์ตออฟไลน์ เพราะไม่มี server round-trip ต้องกันไว้
// แล้ว ของเวอร์ชันนี้จับเวลาฝั่ง client ล้วนๆ ให้ item "freeze" มีความหมาย) ───────────────────────
/** เวลาที่ให้จัดไพ่ต่อ Match ก่อนระบบล็อก Arrangement ปัจจุบันให้อัตโนมัติ (ยังไม่ปรับจูนตาม League —
 * รอ playtest จริงเหมือน willBid% ของ 9 Sentinels ดู CLAUDE.md pending #1) */
export const TIER_D_ARRANGE_TIME_MS = 25_000
export const TIER_D_FREEZE_DURATION_MS = 15_000

/** ใช้ item "freeze" หยุดนาฬิกาจัดไพ่ไว้ชั่วคราว (ต้องใช้ก่อน READY เท่านั้นเหมือน item อื่น) */
export function activateFreeze(session: TierDArrangeSession, durationMs: number = TIER_D_FREEZE_DURATION_MS): void {
  session.items.freezeExpiresAt = Date.now() + durationMs
}

export function undoCurrentReveal(session: TierDArrangeSession, scoreSnapshot: Record<string, number>): void {
  rollbackTierDGame(session.state, session.currentGame, scoreSnapshot)
}

/** ยกเลิกผลเปิดไพ่กองปัจจุบัน (ที่ยังไม่ Commit) แล้วปลดล็อกให้แก้ Arrangement ใหม่จากกองนี้เป็นต้นไป
 * (item "undo") — เรียกหลัง revealCurrentGame เผยว่า Arrangement ฟาวล์แล้วอยากกลับไปจัดไพ่ใหม่ */
export function undoFoulRecovery(session: TierDArrangeSession, scoreSnapshot: Record<string, number>): void {
  undoCurrentReveal(session, scoreSnapshot)
  session.items.foulPendingRecovery = false
}

/** ปิด G ปัจจุบัน (รวม Combo/Super Combo) แล้วขยับไป G ถัดไป — คืน true ถ้ายังมี G เหลือใน Match (Solo) หรือ
 * Duel นี้ (เรียกจาก tierDDuelLocalRuntime.ts ซ้ำได้ตรงๆ — logic G1→G2→G3 เหมือนกันเป๊ะ ต่างกันแค่ว่าเมื่อ
 * ครบ G3 แล้วจะไปทำอะไรต่อ ซึ่งเป็นหน้าที่ของ caller ไม่ใช่ของฟังก์ชันนี้) */
export function commitCurrentGame(session: TierDArrangeSession, random: () => number = Math.random): boolean {
  if (session.committedThrough >= session.currentGame) return session.currentGame < 3
  session.committedThrough = session.currentGame
  commitTierDCombo(session.state, random, session.currentGame)
  if (session.currentGame < 3) {
    session.currentGame = (session.currentGame + 1) as TierDGameNumber
    return true
  }
  return false
}

export type TierDSoloMatchOutcome =
  | { kind: 'next_match'; session: TierDSoloSession }
  | { kind: 'level_complete'; playerWon: boolean; rewardedItems: { item: TierDItemKey; quantity: number }[]; milestoneTokensGranted: number; interstitialDue: boolean }

/** เรียกหลัง G3 ของ Match ถูก commit แล้ว (session.committedThrough===3) — รวมคะแนน Match นี้เข้า
 * cumulativeScores แล้วตัดสินว่าจะเดินต่อ Match ถัดไปใน Level เดียวกัน หรือจบ Level */
export function finishMatch(session: TierDSoloSession, random: () => number = Math.random): TierDSoloMatchOutcome {
  if (session.committedThrough < 3) throw new Error('Commit G3 before finishing the Match')
  for (const seat of session.state.seats) {
    session.cumulativeScores[seat.id] = (session.cumulativeScores[seat.id] ?? 0) + (session.state.scores[seat.id] ?? 0)
  }
  session.analysisSnapshots.push(analyzeTierDCompletedMatch(session.state, TIER_D_SOLO_HUMAN_ID, session.matchNumber, knownTierDOpponentsBeforeReveal(session.state)))

  const level = session.state.level
  const lastMatch = tierDRiseLastMatchNumber(level)
  if (session.matchNumber < lastMatch) {
    const nextMatchNumber = (session.matchNumber + 1) as 2 | 3
    const comboBotId = session.state.comboBotId
    const usePrefetched = prefetchedNextMatchState
      && prefetchedNextMatchState.level === level
      && prefetchedNextMatchState.matchNumber === nextMatchNumber
      && prefetchedNextMatchState.comboBotId === comboBotId
    // dealTierDSoloMatch2 สืบทอด missionStreak/community/seats/comboBotId จาก session.state เดิมให้แล้ว
    // ภายในตัว (ดู comment ที่ฟังก์ชัน) ไม่ต้อง copy ซ้ำเหมือน freshMatchState ด้านล่าง (League AI 2-3
    // ตัว, ไพ่ไม่พอแจกแมตช์ 2 แบบใหม่ — ยังใช้โครงสร้างเดิม 3 แมตซ์/เลเวล แจกใหม่สมมาตรทุกแมตช์)
    const nextState = usePrefetched ? prefetchedNextMatchState!.state
      : tierDRiseTwoMatchActive(level) ? dealTierDSoloMatch2(session.state, random)
      : (() => { const s = freshMatchState(level, random, comboBotId); s.missionStreak = session.state.missionStreak; return s })()
    prefetchedNextMatchState = null
    const nextSession: TierDSoloSession = {
      state: nextState,
      currentGame: 1,
      matchNumber: nextMatchNumber,
      cumulativeScores: session.cumulativeScores,
      items: newMatchItemState(),
      committedThrough: 0,
      levelStartedAt: session.levelStartedAt,
      analysisSnapshots: session.analysisSnapshots,
    }
    return { kind: 'next_match', session: nextSession }
  }

  const aiScores = session.state.seats.filter((seat) => seat.isBot).map((seat) => session.cumulativeScores[seat.id] ?? 0)
  const highestAiScore = aiScores.length ? Math.max(...aiScores) : 0
  const playerScore = session.cumulativeScores[TIER_D_SOLO_HUMAN_ID] ?? 0
  const playerWon = playerScore >= highestAiScore
  const elapsedMs = Math.max(0, Date.now() - session.levelStartedAt)
  return completeLevel(session.state.level, playerWon, elapsedMs, playerScore, random)
}

export function completeLevel(level: number, playerWon: boolean, elapsedMs: number, finalScore: number, random: () => number): TierDSoloMatchOutcome {
  const store = usePlayerStore.getState()
  if (!store.profile) return { kind: 'level_complete', playerWon, rewardedItems: [], milestoneTokensGranted: 0, interstitialDue: false } // status!=='ok' — ไม่มี profile ให้เขียนลง ถือว่าจบ level แบบไม่มีผลข้างเคียงใดๆ
  const beforeSolo = store.profile.tierDSolo
  store.recordTierDLevelResult({ won: playerWon, matchTimeMs: elapsedMs, matchScore: finalScore })

  // currentWinStreak/bestWinStreak ของจริงมาจาก applyTierDLevelOutcome() ของ engine เอง (คุม Bronze
  // exception ไว้แล้ว: level<51 ชนะก็ไม่นับ streak) ไม่คำนวณเองซ้ำที่นี่ — อ่านสดอีกรอบหลัง
  // recordTierDLevelResult (ไม่พึ่ง snapshot เดิมที่ถืออยู่ก่อนหน้า กันพังถ้าใครเพิ่ม logic ทีหลัง)
  // level ที่ engine คืนมาไม่ใช้แล้วตั้งแต่ Chunk 2 — clearSoloLevel/failSoloLevel ด้านล่างเป็นเจ้าของ
  // tierDSolo.level แต่ผู้เดียวต่อจากนี้ (shared ข้าม Rise/Stack ดู playerStore.ts's SoloProgressState)
  const prevSolo = usePlayerStore.getState().profile!.tierDSolo
  const { currentWinStreak, bestWinStreak } = applyTierDLevelOutcome(
    { level: prevSolo.level, currentWinStreak: prevSolo.currentWinStreak, bestWinStreak: prevSolo.bestWinStreak },
    playerWon
  )
  store.setTierDSoloProgress({ currentWinStreak, bestWinStreak })

  // Duel mode (level >= 1000) พอร์ตแล้วผ่าน tierDDuelLocalRuntime.ts — Rise เองไม่มี maxLevel อีก
  // ต่อไปแล้ว (เพดาน 999 เดิมเป็นแค่ของชั่วคราวระหว่างพอร์ต) ส่วน Stack ยังคงคล่อง 999 เหมือนเดิม
  // (stackSoloLocalRuntime.ts's completeStackLevel() ไม่แก้ — Stack ไม่มี Duel sub-mode ของตัวเอง
  // ดู mode-select.tsx ที่ปิดปุ่ม PLAY STACK ไปแล้วตอน level>=1000 กันคนละ cap มาชนกัน)
  if (playerWon) store.clearSoloLevel(level, 'D')
  else store.failSoloLevel()

  // Submit เฉพาะตอนทำสถิติใหม่จริงๆ (ไม่ใช่ทุกจบเลเวล) ขึ้น Play Games — ไม่มี tournament/reward
  // ใดๆ ผูกอยู่แล้ว แค่คะแนนเทียบกับผู้เล่นคนอื่นผ่าน native leaderboard UI
  const afterSolo = usePlayerStore.getState().profile!.tierDSolo
  if (afterSolo.bestMatchTimeMs !== null && afterSolo.bestMatchTimeMs !== beforeSolo.bestMatchTimeMs) submitFastestTime(afterSolo.bestMatchTimeMs)
  if (afterSolo.bestWinStreak > beforeSolo.bestWinStreak) submitLongestStreak(afterSolo.bestWinStreak)

  const rewardedItems: { item: TierDItemKey; quantity: number }[] = []
  let milestoneTokensGranted = 0

  if (playerWon) {
    for (const { item, quantity } of rollRewardItems(level, random)) {
      store.grantTierDItem(item, quantity)
      rewardedItems.push({ item, quantity })
    }
    // Milestone มินต์ token ที่ 250/500 เท่านั้น — claimTierDMilestone กันแจกซ้ำเองอยู่แล้ว (คืน false ถ้าเคลมไปแล้ว)
    if (level === 250 && store.claimTierDMilestone(250, 10_000)) milestoneTokensGranted += 10_000
    if (level === 500 && store.claimTierDMilestone(500, 10_000)) milestoneTokensGranted += 10_000
  }

  // Chunk 6: ยิง interstitial ได้เฉพาะตอนชนะเท่านั้น (ตาราง threshold เดียวกับ Stack เพราะแชร์
  // level counter เดียวกัน) — UI layer เป็นคนเรียก adProvider.showInterstitial() จริงตอนกดออกจาก
  // หน้า Level Cleared (natural break) ไม่ใช่ที่นี่ ที่นี่แค่ "ควรโชว์ไหม" เฉยๆ
  const interstitialDue = playerWon && shouldShowSoloInterstitial({
    level, now: Date.now(), lastInterstitialAt: usePlayerStore.getState().profile?.ad.lastInterstitialAt ?? null,
  })
  return { kind: 'level_complete', playerWon, rewardedItems, milestoneTokensGranted, interstitialDue }
}

// สร้างใหม่ตามรอยของ tierDRewardService.ts's grant_tier_d_level_random_item (ฝั่ง Supabase เดิม
// เป็น SQL stored procedure อ่าน "เลือก item ชนิดไหนยังไง" จริงๆ ไม่ได้ — โค้ดฝั่งนั้นมองไม่เห็น)
// ใช้กฎที่มีจริงแค่ 2 จุดคือ levelRewardSchedule (level นี้ได้ของไหม) กับ tierDLevelRewardPlan
// (ได้กี่ชนิด/ชนิดละกี่ชิ้น) แล้วสุ่มเลือกว่าชนิดไหนเองแบบง่ายที่สุดเท่าที่กฎที่มีอยู่จริงจะยืนยันได้
// — นี่คือการสร้างใหม่ (reconstruction) ไม่ใช่การพอร์ตของเดิม
export function rollRewardItems(level: number, random: () => number): { item: TierDItemKey; quantity: number }[] {
  const schedule = levelRewardSchedule(level, random)
  if (schedule.kind === 'none') return []
  const plan = tierDLevelRewardPlan(level)
  const pool = [...TIER_D_ITEM_KEYS]
  const picked: TierDItemKey[] = []
  for (let i = 0; i < plan.baseItemTypes && pool.length > 0; i++) {
    const index = Math.floor(random() * pool.length)
    picked.push(pool.splice(index, 1)[0])
  }
  return picked.map((item) => ({ item, quantity: plan.baseQuantityPerType === '1-2' ? (random() < 0.5 ? 1 : 2) : 1 }))
}

// ─── Item ────────────────────────────────────────────────────────────────
// playerCount ใช้ 4 คงที่ (เพดานสูงสุดของ Tier D Solo) ได้จริง เพราะ itemCapabilities/
// itemUsagePolicies ที่ resolveGameRules คืนมาไม่ได้แปรผันตามค่านี้เลย (ดู engine/unifiedTierRules.ts)
export const TIER_D_GAME_RULES = resolveGameRules({ tier: 'D', gameMode: 'SOLO', playerCount: 4 })

/** ใช้ item 1 ชิ้น — เช็คกฎการใช้งาน (unifiedTierRules) + สต็อกใน playerStore ก่อนหักจริง
 * รับแค่ { items } เฉยๆ (ไม่ใช่ TierDSoloSession เต็มตัว) ให้ tierDDuelLocalRuntime.ts's TierDDuelSession
 * (ที่มี items: MatchItemState เหมือนกันแต่ field อื่นต่างกัน) เรียกใช้ฟังก์ชันเดียวกันนี้ได้ตรงๆ */
export function useTierDItemLocal(session: { items: MatchItemState }, item: TierDItemKey): { ok: boolean; reason?: string } {
  const domain = domainItem(item)
  if (!domain) return { ok: false, reason: 'Unknown item.' }
  const policyError = itemPolicyError(TIER_D_GAME_RULES, session.items, domain)
  if (policyError) return { ok: false, reason: policyError }
  if (!usePlayerStore.getState().spendTierDItem(item)) return { ok: false, reason: 'No item in stock.' }
  session.items.usage[domain] = (session.items.usage[domain] ?? 0) + 1
  return { ok: true }
}
