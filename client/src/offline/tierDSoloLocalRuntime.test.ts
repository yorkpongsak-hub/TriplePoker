// tierDSoloLocalRuntime.test.ts
// เทส local runtime ของ Tier D Solo — ใช้ seeded PRNG (mulberry32) แทน Math.random ตรงๆ
// เพื่อให้ผลการเล่น (เด็ค/การตัดสินใจของ AI) reproducible ข้ามรอบรันเทส
//
// ทุกเคส resetModules() ก่อน แล้วเขียน AsyncStorage ก่อน require('./playerStore') ใหม่ (ตาม
// pattern เดียวกับ playerStore.test.ts) เพราะ hydrate() ของ zustand persist เริ่มทำงานทันทีตอน
// require module ครั้งแรก — ถ้า require ก่อนเขียนข้อมูล จะ hydrate จากของเก่า/ว่างเปล่าแทน
// ต้อง require('./tierDSoloLocalRuntime') ใหม่ในสโคปเดียวกันด้วยเสมอ ไม่งั้นมันจะถือ usePlayerStore
// instance เก่าจากรอบก่อนหน้าแทน (คนละ instance กับที่เพิ่งเขียนข้อมูลใหม่ลงไป)

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)

// นำเข้า pure helper เฉยๆ ที่ top-level ได้ปลอดภัย (ไม่ผูกกับ usePlayerStore instance ไหน)
import { createDefaultProfile } from './playerStore'

const STORAGE_KEY = 'triplepoker.player.v1'

function mulberry32(seed: number): () => number {
  let a = seed
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** reset module registry, เขียนโปรไฟล์เริ่มต้นที่ level ที่กำหนดลง AsyncStorage ก่อน แล้วค่อย
 * require('./playerStore')/('./tierDSoloLocalRuntime')/('./engine/tierDSolo') ใหม่ในสโคปเดียวกัน
 * คืน { store, runtime, engine } ที่ผูกกับ instance เดียวกันทั้งหมด */
async function freshRuntimeAtLevel(level: number) {
  jest.resetModules()
  const AsyncStorage = require('@react-native-async-storage/async-storage')
  const profile = createDefaultProfile('2026-11-23')
  profile.tierDSolo.level = level
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify({ state: { profile }, version: 2 }))
  const { usePlayerStore } = require('./playerStore')
  await new Promise<void>((resolve) => {
    if (!usePlayerStore.getState()._hydrating) return resolve()
    const unsub = usePlayerStore.subscribe((s: { _hydrating: boolean }) => {
      if (!s._hydrating) {
        unsub()
        resolve()
      }
    })
  })
  const runtime = require('./tierDSoloLocalRuntime')
  const engine = require('./engine/tierDSolo')
  return { store: usePlayerStore, runtime, engine }
}

/** เล่นจนจบ 1 Level เต็ม (วนหลาย Match จนกว่าจะได้ 'level_complete') ด้วยไพ่จัดแบบถูกกฎทุกครั้ง
 * (ใช้ automaticTierDArrangement ของ engine เอง — ไม่ optimize ฝั่งผู้เล่น ผลแพ้/ชนะจึงขึ้นกับ seed) */
function playOutLevel(runtime: any, engine: any, random: () => number) {
  let session = runtime.startTierDSoloLevel(random)
  for (;;) {
    const arrangement = engine.automaticTierDArrangement(session.state.dealtHands[runtime.TIER_D_SOLO_HUMAN_ID], session.state.communityPiles, random)
    runtime.submitArrangement(session, arrangement)
    runtime.revealCurrentGame(session)
    runtime.commitCurrentGame(session, random)
    runtime.revealCurrentGame(session)
    runtime.commitCurrentGame(session, random)
    runtime.revealCurrentGame(session)
    runtime.commitCurrentGame(session, random)
    const outcome = runtime.finishMatch(session, random)
    if (outcome.kind === 'next_match') {
      session = outcome.session
      continue
    }
    return outcome
  }
}

describe('startTierDSoloLevel', () => {
  test('deal เป็น legal state จริง (ไม่ throw จาก card-conservation ของ engine เอง)', async () => {
    const { runtime } = await freshRuntimeAtLevel(1)
    const session = runtime.startTierDSoloLevel(mulberry32(1))
    expect(session.state.level).toBe(1)
    expect(session.state.dealtHands[runtime.TIER_D_SOLO_HUMAN_ID]).toHaveLength(11)
    expect(session.matchNumber).toBe(1)
    expect(session.currentGame).toBe(1)
  })
})

describe('finishMatch / completeLevel — win/loss contract', () => {
  test('ไม่ว่าผลจะแพ้หรือชนะ (ตาม seed) level ใน playerStore ต้องตรงกับ playerWon เสมอ: ชนะ = level+1, แพ้ = level เท่าเดิม', async () => {
    const { store, runtime, engine } = await freshRuntimeAtLevel(1)
    const outcome = playOutLevel(runtime, engine, mulberry32(42))
    expect(outcome.kind).toBe('level_complete')
    const newLevel = store.getState().profile!.tierDSolo.level
    expect(newLevel).toBe(outcome.playerWon ? 2 : 1)
    // level 1 อยู่ใน Bronze (level<51) — ตาม engine's applyTierDLevelOutcome() ชนะก็ไม่นับ streak เลย
    expect(store.getState().profile!.tierDSolo.currentWinStreak).toBe(0)
  })

  test('Bronze (level<51) ไม่นับ win streak แม้จะชนะ แต่ league อื่น (level>=51) นับปกติ', async () => {
    let bronzeWin: { store: any } | undefined
    for (let seed = 1; seed < 200 && !bronzeWin; seed++) {
      const { store, runtime, engine } = await freshRuntimeAtLevel(1)
      const outcome = playOutLevel(runtime, engine, mulberry32(seed))
      if (outcome.kind === 'level_complete' && outcome.playerWon) bronzeWin = { store }
    }
    expect(bronzeWin).toBeDefined()
    expect(bronzeWin!.store.getState().profile!.tierDSolo.currentWinStreak).toBe(0)

    let silverWin: { store: any } | undefined
    for (let seed = 1; seed < 200 && !silverWin; seed++) {
      const { store, runtime, engine } = await freshRuntimeAtLevel(51)
      const outcome = playOutLevel(runtime, engine, mulberry32(seed))
      if (outcome.kind === 'level_complete' && outcome.playerWon) silverWin = { store }
    }
    expect(silverWin).toBeDefined()
    expect(silverWin!.store.getState().profile!.tierDSolo.currentWinStreak).toBe(1)
    expect(silverWin!.store.getState().profile!.tierDSolo.bestWinStreak).toBe(1)
  })

  test('ชนะแล้วได้ reward ตรงกับ tierDLevelRewardPlan ของ level นั้น (ถ้า schedule จ่ายของ)', async () => {
    let found: { outcome: any; seed: number } | undefined
    for (let seed = 1; seed < 200 && !found; seed++) {
      const { runtime, engine } = await freshRuntimeAtLevel(1)
      const outcome = playOutLevel(runtime, engine, mulberry32(seed))
      if (outcome.kind === 'level_complete' && outcome.playerWon) found = { outcome, seed }
    }
    expect(found).toBeDefined()
    const { runtime } = await freshRuntimeAtLevel(1) // แค่เอา engine helper มาใช้เทียบ schedule ซ้ำ
    const rewards = require('./engine/tierDRewards')
    const schedule = rewards.levelRewardSchedule(1, mulberry32(found!.seed))
    if (schedule.kind === 'none') {
      expect(found!.outcome.rewardedItems).toHaveLength(0)
    } else {
      const plan = rewards.tierDLevelRewardPlan(1)
      expect(found!.outcome.rewardedItems.length).toBeGreaterThan(0)
      expect(found!.outcome.rewardedItems.length).toBeLessThanOrEqual(plan.baseItemTypes)
    }
    void runtime
  })
})

describe('interstitialDue (Chunk 6) — ตาราง threshold เดียวกับ Stack, ยิงได้เฉพาะตอนชนะ', () => {
  test('ชนะที่ level ไม่ตรง threshold (เช่น level 1-29) ต้อง interstitialDue=false เสมอ', async () => {
    let win: { outcome: any } | undefined
    for (let seed = 1; seed < 200 && !win; seed++) {
      const { runtime, engine } = await freshRuntimeAtLevel(1)
      const outcome = playOutLevel(runtime, engine, mulberry32(seed))
      if (outcome.kind === 'level_complete' && outcome.playerWon) win = { outcome }
    }
    expect(win).toBeDefined()
    expect(win!.outcome.interstitialDue).toBe(false)
  })

  test('ชนะที่ level ตรง threshold (30) และยังไม่เคยโชว์มาก่อน ต้อง interstitialDue=true', async () => {
    let win: { outcome: any } | undefined
    for (let seed = 1; seed < 200 && !win; seed++) {
      const { runtime, engine } = await freshRuntimeAtLevel(30)
      const outcome = playOutLevel(runtime, engine, mulberry32(seed))
      if (outcome.kind === 'level_complete' && outcome.playerWon) win = { outcome }
    }
    expect(win).toBeDefined()
    expect(win!.outcome.interstitialDue).toBe(true)
  })

  test('ชนะที่ level ตรง threshold แต่โชว์ interstitial ไปแล้วไม่ถึง 5 นาที ต้อง interstitialDue=false (กัน double-fire)', async () => {
    let result: { outcome: any } | undefined
    for (let seed = 1; seed < 200 && !result; seed++) {
      const { store, runtime, engine } = await freshRuntimeAtLevel(30)
      store.getState().markInterstitialShown() // จำลองว่าเพิ่งโชว์ไปหมาดๆก่อนเริ่มเล่น
      const outcome = playOutLevel(runtime, engine, mulberry32(seed))
      if (outcome.kind === 'level_complete' && outcome.playerWon) result = { outcome }
    }
    expect(result).toBeDefined()
    expect(result!.outcome.interstitialDue).toBe(false)
  })

  test('แพ้ (ไม่ว่า level ไหน) ต้อง interstitialDue=false เสมอ', async () => {
    let loss: { outcome: any } | undefined
    for (let seed = 1; seed < 200 && !loss; seed++) {
      const { runtime, engine } = await freshRuntimeAtLevel(75)
      const outcome = playOutLevel(runtime, engine, mulberry32(seed))
      if (outcome.kind === 'level_complete' && !outcome.playerWon) loss = { outcome }
    }
    expect(loss).toBeDefined()
    expect(loss!.outcome.interstitialDue).toBe(false)
  })
})

describe('Milestone token grant', () => {
  test('ชนะ level 250 แจก token 10,000 ครั้งเดียว', async () => {
    let result: { store: any; outcome: any } | undefined
    for (let seed = 1; seed < 200 && !result; seed++) {
      const { store, runtime, engine } = await freshRuntimeAtLevel(250)
      const outcome = playOutLevel(runtime, engine, mulberry32(seed))
      if (outcome.kind === 'level_complete' && outcome.playerWon) result = { store, outcome }
    }
    expect(result).toBeDefined()
    expect(result!.outcome.milestoneTokensGranted).toBe(10_000)
    expect(result!.store.getState().profile!.tokens).toBe(10_000)
    expect(result!.store.getState().profile!.tierDSolo.milestonesClaimed).toContain(250)
  })

  test('ชนะ level ที่ไม่ใช่ 250/500 ต้องไม่แจก milestone token เลย', async () => {
    let result: { store: any; outcome: any } | undefined
    for (let seed = 1; seed < 200 && !result; seed++) {
      const { store, runtime, engine } = await freshRuntimeAtLevel(1)
      const outcome = playOutLevel(runtime, engine, mulberry32(seed))
      if (outcome.kind === 'level_complete' && outcome.playerWon) result = { store, outcome }
    }
    expect(result).toBeDefined()
    expect(result!.outcome.milestoneTokensGranted).toBe(0)
    expect(result!.store.getState().profile!.tokens).toBe(0)
  })
})

describe('prefetchTierDSoloLevel / startTierDSoloLevel cache (Chunk 3)', () => {
  test('prefetch ด้วย seed คงที่ แล้ว startTierDSoloLevel() (ไม่ส่ง random) ต้องได้ไพ่ตรงกับ session ที่คำนวณสดด้วย seed เดียวกัน — พิสูจน์ว่าใช้ของจาก cache จริง ไม่คำนวณสดซ้ำ', async () => {
    const { runtime: runtimeA } = await freshRuntimeAtLevel(5)
    runtimeA.prefetchTierDSoloLevel(mulberry32(123))
    const cached = runtimeA.startTierDSoloLevel()

    const { runtime: runtimeB } = await freshRuntimeAtLevel(5)
    const fresh = runtimeB.startTierDSoloLevel(mulberry32(123))

    expect(cached.state.dealtHands).toEqual(fresh.state.dealtHands)
    expect(cached.state.communityPiles).toEqual(fresh.state.communityPiles)
  })

  test('cache เป็น one-shot ใช้แล้วหาย — เรียก startTierDSoloLevel() ครั้งที่สองต้องคำนวณสดใหม่ ไม่ใช่ของเดิมที่ prefetch ไว้', async () => {
    const { runtime } = await freshRuntimeAtLevel(5)
    runtime.prefetchTierDSoloLevel(mulberry32(123))
    const first = runtime.startTierDSoloLevel()
    const second = runtime.startTierDSoloLevel()
    expect(second.state.dealtHands).not.toEqual(first.state.dealtHands)
  })

  test('prefetch ของ level ที่ไม่ตรงกับ level ปัจจุบันใน store (เช่น level เปลี่ยนไปแล้วหลัง prefetch) ต้องไม่ถูกใช้ — คำนวณสดของ level จริงแทน', async () => {
    const { store, runtime } = await freshRuntimeAtLevel(5)
    runtime.prefetchTierDSoloLevel(mulberry32(123)) // prefetch ไว้สำหรับ level 5
    store.setState((s: any) => ({ profile: { ...s.profile, tierDSolo: { ...s.profile.tierDSolo, level: 6 } } }))
    const session = runtime.startTierDSoloLevel(mulberry32(999))
    expect(session.state.level).toBe(6)
  })

  test('clearTierDSoloPrefetch() ล้าง cache ทิ้ง — startTierDSoloLevel() หลังเคลียร์ต้องไม่ใช้ของที่ prefetch ไว้อีก', async () => {
    const { runtime } = await freshRuntimeAtLevel(5)
    runtime.prefetchTierDSoloLevel(mulberry32(123))
    runtime.clearTierDSoloPrefetch()
    const afterClear = runtime.startTierDSoloLevel()

    const { runtime: runtimeB } = await freshRuntimeAtLevel(5)
    const seededReference = runtimeB.startTierDSoloLevel(mulberry32(123))

    expect(afterClear.state.dealtHands).not.toEqual(seededReference.state.dealtHands)
  })
})

describe('useTierDItemLocal', () => {
  test('ใช้ item โดยไม่มีของในสต็อก ต้อง reject', async () => {
    const { runtime } = await freshRuntimeAtLevel(1)
    const session = runtime.startTierDSoloLevel(mulberry32(1))
    const result = runtime.useTierDItemLocal(session, 'shuffle')
    expect(result.ok).toBe(false)
  })

  test('มีของในสต็อก ใช้ได้ และสต็อกลดลงจริง', async () => {
    const { store, runtime } = await freshRuntimeAtLevel(1)
    store.getState().grantTierDItem('shuffle', 1)
    const session = runtime.startTierDSoloLevel(mulberry32(1))
    const result = runtime.useTierDItemLocal(session, 'shuffle')
    expect(result.ok).toBe(true)
    expect(store.getState().profile!.tierDSolo.items.shuffle).toBe(0)
  })
})

describe('shuffleHandLocal (item: shuffle)', () => {
  test('จับไพ่ใหม่ทั้ง 11 ใบ การ์ดรวมยังครบ 52 ใบเดิม และมือใหม่ต่างจากมือเดิม', async () => {
    const { runtime } = await freshRuntimeAtLevel(1)
    const session = runtime.startTierDSoloLevel(mulberry32(7))
    const before = [...session.state.dealtHands[runtime.TIER_D_SOLO_HUMAN_ID]]
    runtime.shuffleHandLocal(session, mulberry32(99))
    const after = session.state.dealtHands[runtime.TIER_D_SOLO_HUMAN_ID]
    expect(after).toHaveLength(11)
    expect(after).not.toEqual(before)
    expect(() => require('./engine/tierDSolo').assertTierDCardConservation(session.state)).not.toThrow()
  })

  test('ใช้ไม่ได้อีกหลัง submitArrangement (ห้ามแก้มือหลังล็อก Arrangement แล้ว)', async () => {
    const { runtime, engine } = await freshRuntimeAtLevel(1)
    const session = runtime.startTierDSoloLevel(mulberry32(7))
    const arrangement = engine.automaticTierDArrangement(session.state.dealtHands[runtime.TIER_D_SOLO_HUMAN_ID], session.state.communityPiles, mulberry32(7))
    runtime.submitArrangement(session, arrangement)
    expect(() => runtime.shuffleHandLocal(session, mulberry32(99))).toThrow()
  })
})

describe('setDoublePileTarget + revealCurrentGame (item: double_pile)', () => {
  test('กองที่เลือก Double แล้วผู้เล่นชนะ ต้องได้คะแนนตรงกับ pileWinScore(doubled=true) เป๊ะ', async () => {
    let found: { resolution: any; humanId: string } | undefined
    for (let seed = 1; seed < 300 && !found; seed++) {
      const { runtime, engine } = await freshRuntimeAtLevel(1)
      const session = runtime.startTierDSoloLevel(mulberry32(seed))
      const arrangement = engine.automaticTierDArrangement(session.state.dealtHands[runtime.TIER_D_SOLO_HUMAN_ID], session.state.communityPiles, mulberry32(seed))
      runtime.setDoublePileTarget(session, 1)
      runtime.submitArrangement(session, arrangement)
      const resolution = runtime.revealCurrentGame(session)
      if (resolution.winnerId === runtime.TIER_D_SOLO_HUMAN_ID) found = { resolution, humanId: runtime.TIER_D_SOLO_HUMAN_ID }
    }
    expect(found).toBeDefined()
    const { pileWinScore } = require('./engine/leagueGameplay')
    const winnerRank = found!.resolution.hands[found!.humanId].rank
    expect(found!.resolution.points).toBe(pileWinScore(1, 1, winnerRank, true))
  })

  test('กองที่ไม่ได้เลือก Double ไม่ได้รับผลคูณ 2 เลย', async () => {
    let found: { resolution: any; humanId: string } | undefined
    for (let seed = 1; seed < 300 && !found; seed++) {
      const { runtime, engine } = await freshRuntimeAtLevel(1)
      const session = runtime.startTierDSoloLevel(mulberry32(seed))
      const arrangement = engine.automaticTierDArrangement(session.state.dealtHands[runtime.TIER_D_SOLO_HUMAN_ID], session.state.communityPiles, mulberry32(seed))
      runtime.setDoublePileTarget(session, 2) // เลือก G2 แต่เราจะเช็คผล G1
      runtime.submitArrangement(session, arrangement)
      const resolution = runtime.revealCurrentGame(session) // นี่คือ G1
      if (resolution.winnerId === runtime.TIER_D_SOLO_HUMAN_ID) found = { resolution, humanId: runtime.TIER_D_SOLO_HUMAN_ID }
    }
    expect(found).toBeDefined()
    const { pileWinScore } = require('./engine/leagueGameplay')
    const winnerRank = found!.resolution.hands[found!.humanId].rank
    expect(found!.resolution.points).toBe(pileWinScore(1, 1, winnerRank, false))
  })
})

describe('activateFreeze (item: freeze) + Match Timer constants', () => {
  test('ตั้ง freezeExpiresAt ไปข้างหน้าตามระยะเวลาที่กำหนด และใช้ได้ครั้งเดียวต่อ Match (maxPerMatch:1)', async () => {
    const { store, runtime } = await freshRuntimeAtLevel(1)
    store.getState().grantTierDItem('freeze', 2)
    const session = runtime.startTierDSoloLevel(mulberry32(1))
    const before = Date.now()
    expect(runtime.useTierDItemLocal(session, 'freeze').ok).toBe(true)
    runtime.activateFreeze(session, runtime.TIER_D_FREEZE_DURATION_MS)
    expect(session.items.freezeExpiresAt).toBeGreaterThanOrEqual(before + runtime.TIER_D_FREEZE_DURATION_MS)
    // ใช้ซ้ำในแมตช์เดียวกันไม่ได้ ถึงจะมีสต็อกเหลือก็ตาม (itemUsagePolicies.freeze.maxPerMatch===1)
    expect(runtime.useTierDItemLocal(session, 'freeze').ok).toBe(false)
  })
})

describe('undoFoulRecovery (item: undo) — กู้ Arrangement ที่ฟาวล์', () => {
  test('ฟาวล์แล้ว foulPendingRecovery เป็น true, item อื่นใช้ไม่ได้จนกว่าจะ Undo, Undo แล้วแก้ Arrangement ใหม่ให้หายฟาวล์ได้จริง', async () => {
    let foulSeed: number | undefined
    let session: any
    let runtime: any
    let engine: any
    let store: any
    for (let seed = 1; seed < 300 && !foulSeed; seed++) {
      const fresh = await freshRuntimeAtLevel(1)
      const candidateSession = fresh.runtime.startTierDSoloLevel(mulberry32(seed))
      const naiveArrangement = fresh.engine.defaultTierDArrangement(candidateSession.state.dealtHands[fresh.runtime.TIER_D_SOLO_HUMAN_ID])
      if (!fresh.runtime.isTierDArrangementLegal(candidateSession, naiveArrangement)) {
        foulSeed = seed; session = candidateSession; runtime = fresh.runtime; engine = fresh.engine; store = fresh.store
      }
    }
    expect(foulSeed).toBeDefined()

    const foulArrangement = engine.defaultTierDArrangement(session.state.dealtHands[runtime.TIER_D_SOLO_HUMAN_ID])
    runtime.submitArrangement(session, foulArrangement)
    expect(session.state.fouled[runtime.TIER_D_SOLO_HUMAN_ID]).toBe(true)
    const scoreSnapshot = { ...session.state.scores }
    runtime.revealCurrentGame(session)
    expect(session.items.foulPendingRecovery).toBe(true)

    // item อื่น (มีสต็อกก็ตาม) ใช้ไม่ได้ขณะรอกู้ฟาวล์
    store.getState().grantTierDItem('shuffle', 1)
    expect(runtime.useTierDItemLocal(session, 'shuffle').ok).toBe(false)

    // ไม่มี undo ในสต็อก ใช้ไม่ได้
    expect(runtime.useTierDItemLocal(session, 'undo').ok).toBe(false)
    store.getState().grantTierDItem('undo', 1)
    expect(runtime.useTierDItemLocal(session, 'undo').ok).toBe(true)

    runtime.undoFoulRecovery(session, scoreSnapshot)
    expect(session.items.foulPendingRecovery).toBe(false)
    expect(session.state.games[0].resolved).toBe(false)

    const legalArrangement = engine.automaticTierDArrangement(session.state.dealtHands[runtime.TIER_D_SOLO_HUMAN_ID], session.state.communityPiles, mulberry32(foulSeed! + 1))
    runtime.submitUndoArrangement(session, legalArrangement, session.currentGame)
    expect(session.state.fouled[runtime.TIER_D_SOLO_HUMAN_ID]).toBe(false)
    expect(() => runtime.revealCurrentGame(session)).not.toThrow()
  })
})
