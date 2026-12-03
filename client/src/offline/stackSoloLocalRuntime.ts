// stackSoloLocalRuntime.ts
// ชั้นเชื่อม Stack (puzzle mode) เข้ากับ playerStore — คู่กับ tierDSoloLocalRuntime.ts ของ Rise
// engine บริสุทธิ์อยู่ที่ puzzle/stackRuntime.ts (ไม่ import playerStore เลย) ไฟล์นี้ทำหน้าที่อ่าน
// shared level + playerSalt จาก store ตอนเริ่มด่าน แล้วเขียนผลกลับตอนจบด่าน (ชนะ/แพ้) เท่านั้น
//
// มติลุงเยาะ (Chunk 4): ชนะผ่าน Stack ต้องได้ item/milestone token (250/500) เหมือนชนะผ่าน Rise
// ทุกอย่าง เพราะใช้ level counter เดียวกัน — reuse rollRewardItems ของ tierDSoloLocalRuntime.ts ตรงๆ
// ไม่เขียนสุ่ม item ซ้ำอีกชุด

import { createStackGame, type StackClearLevelResult, type StackGameState } from './puzzle/stackRuntime'
import { dailyDateKey } from './puzzle/levelSource'
import { usePlayerStore, type TierDItemKey } from './playerStore'
import { rollRewardItems } from './tierDSoloLocalRuntime'
import { TIER_D_DUEL_MIN_LEVEL } from './engine/tierDRiseDuel'
import { shouldShowSoloInterstitial } from '../ads/soloInterstitialSchedule'
import { submitDailyChallengeScore } from '../services/playGamesService'

/** เริ่ม session Stack ใหม่จาก shared level ปัจจุบันใน playerStore (ไม่มี profile = level 1) —
 * Stack ไม่มี Duel sub-mode (level>=1000) ของตัวเอง แต่ level เป็น counter เดียวกันกับ Rise จึงยังต้อง
 * คล่อง maxLevel ตอนจบด่าน (ดู completeStackLevel) กัน Stack ดันเลขทะลุเข้าโซน Duel ที่ Rise ยังไม่พอร์ต */
export function startStackLevel(): StackGameState {
  const profile = usePlayerStore.getState().profile
  const level = profile?.tierDSolo.level ?? 1
  const salt = profile?.stackSolo.playerSalt ?? ''
  return createStackGame(level, false, salt)
}

/** Chunk 7: เริ่ม session Stack ของ "ด่านเก่าที่เคลียร์ไปแล้ว" ตรงๆ ไม่อ่าน frontier เลย —
 * ใช้จาก Level Map ตอนแตะด่านเก่าเพื่อเล่นซ้ำ (ไม่ว่าด่านนั้นเคลียร์ด้วย Rise หรือ Stack มาก่อน) */
export function startStackLevelReplay(level: number): StackGameState {
  const profile = usePlayerStore.getState().profile
  const salt = profile?.stackSolo.playerSalt ?? ''
  return createStackGame(level, false, salt)
}

export type StackLevelCompleteOutcome = {
  rewardedItems: { item: TierDItemKey; quantity: number }[]
  milestoneTokensGranted: number
  /** Chunk 6: ตารางเดียวกับ Rise (shouldShowSoloInterstitial) เพราะแชร์ level counter เดียวกัน —
   * UI layer เป็นคนเรียก adProvider.showInterstitial() จริงตอนกดออกจากหน้า Level Cleared */
  interstitialDue: boolean
  /** Chunk 7: true ถ้า session.level ไม่ตรง frontier ปัจจุบัน (เล่นซ้ำด่านเก่าผ่าน Level Map) —
   * UI ใช้ตัดสินใจว่าจะโชว์ปุ่ม "BACK TO MAP" แทนปุ่มเดินหน้าปกติ */
  isReplay: boolean
}

/** เรียกตอนเคลียร์ด่านสำเร็จ (stackRuntime's clearLevel() คืนผลมาแล้ว) — เลื่อน shared level,
 * บันทึกสถิติต่อ level ของ Stack เอง (stars/bestScore/bestTimeMs) แล้วแจก item/milestone เหมือน Rise
 * Chunk 7: ถ้าเป็นการเล่นซ้ำด่านเก่า (level ไม่ตรง frontier) ไม่แจก item/milestone/interstitial ซ้ำ —
 * แต่ยังอัปเดต best stars/score/time ได้ตามปกติ (recordStackLevelResult ใช้ Math.max อยู่แล้ว ปลอดภัย) */
export function completeStackLevel(session: StackGameState, cleared: StackClearLevelResult, random: () => number = Math.random): StackLevelCompleteOutcome {
  const store = usePlayerStore.getState()
  if (!store.profile) return { rewardedItems: [], milestoneTokensGranted: 0, interstitialDue: false, isReplay: false }
  const level = session.level
  const isReplay = level !== store.profile.tierDSolo.level
  // level เป็น counter เดียวกันกับ Rise — ต้องคล่อง maxLevel แบบเดียวกัน (ดู tierDSoloLocalRuntime.ts's
  // completeLevel()) กันชนะ Stack ที่เลเวล 999 แล้วดันเลขรวมทะลุเข้าโซน Duel mode ที่ยังไม่พอร์ต
  store.clearSoloLevel(level, 'S', TIER_D_DUEL_MIN_LEVEL - 1)
  store.recordStackLevelResult(level, { stars: cleared.stars, score: cleared.score, timeMs: cleared.elapsedMs })

  if (isReplay) {
    return { rewardedItems: [], milestoneTokensGranted: 0, interstitialDue: false, isReplay: true }
  }

  const rewardedItems: { item: TierDItemKey; quantity: number }[] = []
  for (const { item, quantity } of rollRewardItems(level, random)) {
    store.grantTierDItem(item, quantity)
    rewardedItems.push({ item, quantity })
  }
  let milestoneTokensGranted = 0
  if (level === 250 && store.claimTierDMilestone(250, 10_000)) milestoneTokensGranted += 10_000
  if (level === 500 && store.claimTierDMilestone(500, 10_000)) milestoneTokensGranted += 10_000

  const interstitialDue = shouldShowSoloInterstitial({
    level, now: Date.now(), lastInterstitialAt: usePlayerStore.getState().profile?.ad.lastInterstitialAt ?? null,
  })

  return { rewardedItems, milestoneTokensGranted, interstitialDue, isReplay: false }
}

/** เรียกตอนด่านล้มเหลว (ไพ่ครบ 5 แล้วยังแพ้ / ไม่มีไพ่เล่นได้) — level เดิม เลื่อน mode ได้จาก mode-select
 * เหมือน Rise เป๊ะ (เขียนไว้ที่ Chunk 3)
 * Chunk 7: level เป็น required param และเป็น gate เดียวเท่านั้นที่คุมว่าจะรีเซ็ต streak จริงไหม —
 * ถ้าแพ้ตอนเล่นซ้ำด่านเก่า (replay, level!==frontier) หรือ Daily Challenge (level=0 sentinel) จะไม่
 * ตรงกับ frontier ปัจจุบันเลยไม่ทำอะไร เรียกจาก UI ได้ตรงๆ ทุกครั้งโดยไม่ต้องเช็ค isSideMode เองซ้ำ */
export function failStackLevel(level: number): void {
  const store = usePlayerStore.getState()
  if (!store.profile) return
  if (level !== store.profile.tierDSolo.level) return
  store.failSoloLevel()
}

// ─── Chunk 8: Daily Challenge — ไม่มี frontier ของตัวเอง ไม่แตะ tierDSolo.level/soloProgress เลย
// (เหมือน replay ของ Chunk 7) ด่านเหมือนกันทุกคนทั่วโลกในวันเดียวกัน (getDailyLevel ผูกกับวันที่
// Asia/Bangkok ล้วนๆ ไม่ผูก playerSalt) — เล่นซ้ำได้ไม่จำกัดครั้งต่อวัน เก็บ best คะแนน/เวลาไว้โชว์ ───

/** เริ่ม session Daily Challenge ของวันนี้ (Asia/Bangkok) — level เป็นค่า sentinel (ไม่ถูกใช้สร้าง
 * บอร์ดเลยเมื่อ daily=true ดู createStackGame) UI ต้องเช็ค session.daily ไม่ใช่ session.level */
export function startDailyChallenge(): StackGameState {
  const profile = usePlayerStore.getState().profile
  const salt = profile?.stackSolo.playerSalt ?? ''
  return createStackGame(0, true, salt)
}

export type DailyChallengeCompleteOutcome = {
  dateKey: string
  score: number
  isNewBest: boolean
}

/** เรียกตอนเคลียร์ Daily Challenge สำเร็จ — บันทึก best score/time ของวันนี้ (Math.max/Math.min เหมือน
 * recordStackLevelResult) แล้วส่งขึ้น leaderboard เฉพาะตอนทำลายสถิติเดิมจริง (ตาม pattern
 * submitFastestTime/submitLongestStreak ของ Rise — ไม่ยิงซ้ำทุกครั้งที่เล่น) */
export function completeDailyChallenge(session: StackGameState, cleared: StackClearLevelResult): DailyChallengeCompleteOutcome {
  const store = usePlayerStore.getState()
  const dateKey = dailyDateKey()
  if (!store.profile) return { dateKey, score: cleared.score, isNewBest: false }
  const prevBest = store.profile.stackSolo.dailyBest[dateKey]?.score ?? 0
  const isNewBest = cleared.score > prevBest
  store.recordDailyChallengeResult(dateKey, { score: cleared.score, timeMs: cleared.elapsedMs })
  if (isNewBest) submitDailyChallengeScore(cleared.score)
  return { dateKey, score: cleared.score, isNewBest }
}
