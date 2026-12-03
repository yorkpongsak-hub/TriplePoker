// stackSoloLocalRuntime.test.ts
// เทสชั้นเชื่อม Stack เข้า playerStore — คุมสัญญาเดียวกับ Rise (tierDSoloLocalRuntime.test.ts):
// ชนะ = shared level+1 (clearedBy='S') + stars/score/time ต่อ level ของ Stack เอง + item/milestone
// เหมือน Rise ทุกอย่าง (มติ Chunk 4), แพ้ = level เท่าเดิม + streak รีเซ็ต

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)

import { createDefaultProfile } from './playerStore'
import { dailyDateKey } from './puzzle/levelSource'

const STORAGE_KEY = 'triplepoker.player.v1'

async function freshStackRuntimeAtLevel(level: number) {
  jest.resetModules()
  const AsyncStorage = require('@react-native-async-storage/async-storage')
  const profile = createDefaultProfile('2026-12-03')
  profile.tierDSolo.level = level
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify({ state: { profile }, version: 4 }))
  const { usePlayerStore } = require('./playerStore')
  await new Promise<void>((resolve) => {
    if (!usePlayerStore.getState()._hydrating) return resolve()
    const unsub = usePlayerStore.subscribe((s: { _hydrating: boolean }) => {
      if (!s._hydrating) { unsub(); resolve() }
    })
  })
  const runtime = require('./stackSoloLocalRuntime')
  const puzzle = require('./puzzle/stackRuntime')
  return { store: usePlayerStore, runtime, puzzle }
}

/** เล่นจนจบ 1 ด่านจริงผ่าน hint() (เหมือน puzzle/stackRuntime.test.ts) คืน { session, cleared }
 * Chunk 5: การชนะกองไม่ mutate ทันทีอีกแล้ว (afterPlace คืน pending_win เฉยๆ) — เทสนี้ไม่สน VFX
 * timing เลยเรียก commitWin()/applyPurge() ทันทีที่เจอ pending_win ของจริงที่ UI ต้องรอ VFX ก่อน */
function playOutLevel(runtime: any, puzzle: any) {
  const session = runtime.startStackLevel()
  return playOutSession(session, puzzle)
}

/** Chunk 7: เหมือน playOutLevel แต่เริ่มจาก startStackLevelReplay(level) ตรงๆ ไม่อ่าน frontier */
function playOutReplayLevel(runtime: any, puzzle: any, level: number) {
  const session = runtime.startStackLevelReplay(level)
  return playOutSession(session, puzzle)
}

function playOutSession(session: any, puzzle: any) {
  let cleared: any = null
  let guard = 0
  while (!session.done && guard++ < 400) {
    const h = puzzle.hint(session)
    if (h.kind === 'none') throw new Error('hint หาทางชนะไม่เจอ')
    if (h.kind === 'play_joker') { puzzle.useJoker(session); continue }
    const result = puzzle.tapCard(session, h.index)
    if (result.kind === 'played' && result.after.kind === 'failed') throw new Error('แพ้: ' + result.after.reason)
    if (result.kind === 'played' && result.after.kind === 'pending_win') {
      const commit = puzzle.commitWin(session, result.after.pending.result)
      if (commit.pendingPurgeIds.length) puzzle.applyPurge(session, commit.pendingPurgeIds)
      if (commit.levelCleared) cleared = commit.levelCleared
    }
  }
  if (!cleared) throw new Error('ไม่เคลียร์ด่าน')
  return { session, cleared }
}

describe('startStackLevel', () => {
  test('อ่าน level ปัจจุบัน + playerSalt จาก playerStore จริง', async () => {
    const { store, runtime } = await freshStackRuntimeAtLevel(5)
    const session = runtime.startStackLevel()
    expect(session.level).toBe(5)
    expect(session.daily).toBe(false)
    expect(store.getState().profile!.stackSolo.playerSalt).toBeTruthy()
  })
})

describe('completeStackLevel — ชนะผ่าน Stack ต้องเหมือน Rise ทุกอย่าง (มติ Chunk 4)', () => {
  test('เลื่อน shared level +1, streak ร่วม+1, clearedBy=S, บันทึก stackSolo.levels[level]', async () => {
    const { store, runtime, puzzle } = await freshStackRuntimeAtLevel(52) // เกิน Bronze (51) กันไปชน streak=0 exception โดยไม่ตั้งใจ
    const { session, cleared } = playOutLevel(runtime, puzzle)
    const outcome = runtime.completeStackLevel(session, cleared)
    expect(store.getState().profile!.tierDSolo.level).toBe(53)
    expect(store.getState().profile!.soloProgress.streak).toBe(1)
    expect(store.getState().profile!.soloProgress.clearedBy[52]).toBe('S')
    expect(store.getState().profile!.stackSolo.levels[52]).toEqual({
      stars: cleared.stars, bestScore: cleared.score, bestTimeMs: cleared.elapsedMs,
    })
    expect(outcome.rewardedItems).toBeInstanceOf(Array)
    expect(typeof outcome.milestoneTokensGranted).toBe('number')
  })

  test('ชนะ level 250 แจก milestone token 10,000 เหมือน Rise', async () => {
    const { store, runtime, puzzle } = await freshStackRuntimeAtLevel(250)
    const { session, cleared } = playOutLevel(runtime, puzzle)
    const outcome = runtime.completeStackLevel(session, cleared)
    expect(outcome.milestoneTokensGranted).toBe(10_000)
    expect(store.getState().profile!.tokens).toBe(10_000)
  })

  test('ชนะที่ level 998 (ยังไม่ชน maxLevel) เลื่อน level ปกติเป็น 999', async () => {
    const { store, runtime, puzzle } = await freshStackRuntimeAtLevel(998)
    const { session, cleared } = playOutLevel(runtime, puzzle)
    runtime.completeStackLevel(session, cleared)
    expect(store.getState().profile!.tierDSolo.level).toBe(999)
  }, 20000)

  test('ชนะที่ level 999 ต้องคล่อง maxLevel เหมือน Rise — ไม่ดันเลขทะลุเข้าโซน Duel mode ที่ยังไม่พอร์ต', async () => {
    const { store, runtime, puzzle } = await freshStackRuntimeAtLevel(999)
    const { session, cleared } = playOutLevel(runtime, puzzle)
    runtime.completeStackLevel(session, cleared)
    expect(store.getState().profile!.tierDSolo.level).toBe(999) // clamp แล้วไม่ขยับเป็น 1000
  }, 20000)
})

describe('interstitialDue (Chunk 6) — ตาราง threshold เดียวกับ Rise เพราะแชร์ level counter เดียวกัน', () => {
  test('ชนะที่ level ไม่ตรง threshold (1) ต้อง interstitialDue=false', async () => {
    const { runtime, puzzle } = await freshStackRuntimeAtLevel(1)
    const { session, cleared } = playOutLevel(runtime, puzzle)
    const outcome = runtime.completeStackLevel(session, cleared)
    expect(outcome.interstitialDue).toBe(false)
  })

  test('ชนะที่ level ตรง threshold (30) และยังไม่เคยโชว์มาก่อน ต้อง interstitialDue=true', async () => {
    const { runtime, puzzle } = await freshStackRuntimeAtLevel(30)
    const { session, cleared } = playOutLevel(runtime, puzzle)
    const outcome = runtime.completeStackLevel(session, cleared)
    expect(outcome.interstitialDue).toBe(true)
  }, 20000)

  test('ชนะที่ level ตรง threshold แต่โชว์ไปแล้วไม่ถึง 5 นาที ต้อง interstitialDue=false (กัน double-fire)', async () => {
    const { store, runtime, puzzle } = await freshStackRuntimeAtLevel(30)
    store.getState().markInterstitialShown()
    const { session, cleared } = playOutLevel(runtime, puzzle)
    const outcome = runtime.completeStackLevel(session, cleared)
    expect(outcome.interstitialDue).toBe(false)
  }, 20000)

  test('ทุก level ตั้งแต่ 75 เป็นต้นไป ต้อง interstitialDue=true', async () => {
    const { runtime, puzzle } = await freshStackRuntimeAtLevel(75)
    const { session, cleared } = playOutLevel(runtime, puzzle)
    const outcome = runtime.completeStackLevel(session, cleared)
    expect(outcome.interstitialDue).toBe(true)
  }, 20000)
})

describe('failStackLevel', () => {
  test('level เท่าเดิม, streak รีเซ็ตเป็น 0', async () => {
    const { store, runtime } = await freshStackRuntimeAtLevel(52) // เกิน Bronze (51) กันไปชน streak=0 exception โดยไม่ตั้งใจ
    store.getState().clearSoloLevel(52, 'S') // frontier ขยับเป็น 53
    expect(store.getState().profile!.soloProgress.streak).toBe(1)
    runtime.failStackLevel(53) // แพ้ตรง frontier จริง (53) — gate เดียวใน failStackLevel ผ่าน
    expect(store.getState().profile!.tierDSolo.level).toBe(53)
    expect(store.getState().profile!.soloProgress.streak).toBe(0)
  })

  test('Chunk 7: ส่ง level ที่ไม่ตรง frontier (แพ้ตอน replay) ต้องไม่รีเซ็ต streak เลย', async () => {
    const { store, runtime } = await freshStackRuntimeAtLevel(52) // เกิน Bronze (51) กันไปชน streak=0 exception โดยไม่ตั้งใจ
    store.getState().clearSoloLevel(52, 'S') // frontier ขยับเป็น 53, streak=1
    expect(store.getState().profile!.soloProgress.streak).toBe(1)
    runtime.failStackLevel(51) // แพ้ตอน replay level 51 เก่า ไม่ใช่ frontier (53)
    expect(store.getState().profile!.tierDSolo.level).toBe(53)
    expect(store.getState().profile!.soloProgress.streak).toBe(1)
  })
})

describe('startStackLevelReplay + completeStackLevel isReplay guard (Chunk 7 — Level Map เล่นซ้ำด่านเก่า)', () => {
  test('startStackLevelReplay(level) ได้ level ตรงตามที่ขอ ไม่สนใจ frontier ปัจจุบันเลย', async () => {
    const { store, runtime } = await freshStackRuntimeAtLevel(50)
    const session = runtime.startStackLevelReplay(3)
    expect(session.level).toBe(3)
    expect(store.getState().profile!.tierDSolo.level).toBe(50) // ไม่ขยับ
  })

  test('ชนะ replay ด่านเก่า: ไม่แจก item/milestone/interstitial, ไม่ขยับ frontier/streak', async () => {
    const { store, runtime, puzzle } = await freshStackRuntimeAtLevel(251) // frontier ผ่าน 250 ไปแล้ว
    const { session, cleared } = playOutReplayLevel(runtime, puzzle, 250) // replay ด่าน milestone เก่า
    const outcome = runtime.completeStackLevel(session, cleared)
    expect(outcome.isReplay).toBe(true)
    expect(outcome.rewardedItems).toEqual([])
    expect(outcome.milestoneTokensGranted).toBe(0)
    expect(outcome.interstitialDue).toBe(false)
    expect(store.getState().profile!.tierDSolo.level).toBe(251) // ไม่ขยับ
    expect(store.getState().profile!.soloProgress.streak).toBe(0) // ไม่เพิ่ม
    expect(store.getState().profile!.tokens).toBe(0) // ไม่ได้ milestone token ซ้ำ
  }, 20000)

  test('ชนะ replay ยังอัปเดต best stars/score/time ของด่านนั้นได้ตามปกติ (ดีขึ้นกว่าเดิม)', async () => {
    const { store, runtime, puzzle } = await freshStackRuntimeAtLevel(10)
    store.getState().recordStackLevelResult(5, { stars: 0, score: 1, timeMs: 999999 })
    const { session, cleared } = playOutReplayLevel(runtime, puzzle, 5)
    runtime.completeStackLevel(session, cleared)
    const after = store.getState().profile!.stackSolo.levels[5]
    expect(after.stars).toBe(cleared.stars)
    expect(after.bestScore).toBe(cleared.score)
  }, 20000)

  test('ชนะ level ตรง frontier จริง (ไม่ใช่ replay) ยังทำงานปกติ isReplay=false', async () => {
    const { runtime, puzzle } = await freshStackRuntimeAtLevel(1)
    const { session, cleared } = playOutLevel(runtime, puzzle)
    const outcome = runtime.completeStackLevel(session, cleared)
    expect(outcome.isReplay).toBe(false)
  })
})

describe('startDailyChallenge + completeDailyChallenge (Chunk 8 — ไม่มี frontier ของตัวเองเลย)', () => {
  test('startDailyChallenge() ได้ session.daily=true ไม่ขยับ/ไม่อ่าน frontier เลย', async () => {
    const { store, runtime } = await freshStackRuntimeAtLevel(777)
    const session = runtime.startDailyChallenge()
    expect(session.daily).toBe(true)
    expect(store.getState().profile!.tierDSolo.level).toBe(777) // ไม่ขยับ
  })

  test('ชนะ Daily Challenge ครั้งแรกของวัน: isNewBest=true, บันทึก dailyBest, ไม่แตะ frontier/streak', async () => {
    const { store, runtime, puzzle } = await freshStackRuntimeAtLevel(5)
    const session = runtime.startDailyChallenge()
    const { cleared } = playOutSession(session, puzzle)
    const outcome = runtime.completeDailyChallenge(session, cleared)
    const dateKey = dailyDateKey()
    expect(outcome.isNewBest).toBe(true)
    expect(outcome.dateKey).toBe(dateKey)
    expect(outcome.score).toBe(cleared.score)
    expect(store.getState().profile!.stackSolo.dailyBest[dateKey]).toEqual({ score: cleared.score, timeMs: cleared.elapsedMs })
    expect(store.getState().profile!.tierDSolo.level).toBe(5)
    expect(store.getState().profile!.soloProgress.streak).toBe(0)
  }, 20000)

  test('เล่นซ้ำวันเดียวกันได้คะแนนไม่ดีกว่าสถิติเดิม: isNewBest=false, dailyBest ไม่ถูกเขียนทับให้แย่ลง', async () => {
    const { store, runtime, puzzle } = await freshStackRuntimeAtLevel(5)
    const dateKey = dailyDateKey()
    store.getState().recordDailyChallengeResult(dateKey, { score: 999_999, timeMs: 1 })
    const session = runtime.startDailyChallenge()
    const { cleared } = playOutSession(session, puzzle)
    const outcome = runtime.completeDailyChallenge(session, cleared)
    expect(outcome.isNewBest).toBe(false)
    expect(store.getState().profile!.stackSolo.dailyBest[dateKey]).toEqual({ score: 999_999, timeMs: 1 })
  }, 20000)
})
