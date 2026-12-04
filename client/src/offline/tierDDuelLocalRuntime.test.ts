// tierDDuelLocalRuntime.test.ts
// เทส local runtime ของ Rise Duel (Lv.1000+) — ใช้ seeded PRNG (mulberry32) เดียวกับ
// tierDSoloLocalRuntime.test.ts (pattern เดียวกัน: resetModules + เขียน AsyncStorage ก่อน require)

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)

import { createDefaultProfile } from './playerStore'
import { TIER_D_DUEL_ECONOMY } from './engine/tierDRiseDuel'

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

/** เหมือน tierDSoloLocalRuntime.test.ts's freshRuntimeAtLevel แต่เพิ่ม tokens เริ่มต้นและ
 * require('./tierDDuelLocalRuntime') ด้วย — ทุก module ผูกกับ usePlayerStore instance เดียวกัน */
async function freshDuelRuntimeAtLevel(level: number, tokens: number) {
  jest.resetModules()
  const AsyncStorage = require('@react-native-async-storage/async-storage')
  const profile = createDefaultProfile('2026-12-04')
  profile.tierDSolo.level = level
  profile.tokens = tokens
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify({ state: { profile }, version: 2 }))
  const { usePlayerStore } = require('./playerStore')
  await new Promise<void>((resolve) => {
    if (!usePlayerStore.getState()._hydrating) return resolve()
    const unsub = usePlayerStore.subscribe((s: { _hydrating: boolean }) => {
      if (!s._hydrating) { unsub(); resolve() }
    })
  })
  const soloRuntime = require('./tierDSoloLocalRuntime')
  const duelRuntime = require('./tierDDuelLocalRuntime')
  const engine = require('./engine/tierDSolo')
  return { store: usePlayerStore, soloRuntime, duelRuntime, engine }
}

/** เล่นดวลปัจจุบันจบทั้ง G1-G3 (ไพ่จัดแบบถูกกฎแต่ไม่ optimize — เหมือน playOutLevel ของ Solo) แล้ว
 * settle จริง — คืนผล settleCurrentDuel ให้ caller ตัดสินใจต่อ (skip/trade แล้ว advance) */
function playOutCurrentDuel(soloRuntime: any, duelRuntime: any, engine: any, session: any, random: () => number) {
  const arrangement = engine.automaticTierDArrangement(session.state.dealtHands[soloRuntime.TIER_D_SOLO_HUMAN_ID], session.state.communityPiles, random)
  soloRuntime.submitArrangement(session, arrangement)
  soloRuntime.revealCurrentGame(session)
  soloRuntime.commitCurrentGame(session, random)
  soloRuntime.revealCurrentGame(session)
  soloRuntime.commitCurrentGame(session, random)
  soloRuntime.revealCurrentGame(session)
  soloRuntime.commitCurrentGame(session, random)
  return duelRuntime.settleCurrentDuel(session, random)
}

/** เล่นทั้ง Level (สูงสุด 3 ดวล) จนกว่าจะได้ duel_failed หรือ level_complete — skip trade เสมอ
 * เพื่อให้ test การันตี advance ไปดวลถัดไปได้แน่นอนไม่ขึ้นกับการเลือกไพ่ */
function playOutDuelLevel(soloRuntime: any, duelRuntime: any, engine: any, session: any, random: () => number) {
  for (;;) {
    const outcome = playOutCurrentDuel(soloRuntime, duelRuntime, engine, session, random)
    if (outcome.kind !== 'duel_won_swap') return outcome
    duelRuntime.resolveTierDDuelAiExchange(session)
    duelRuntime.advanceToNextTierDDuel(session, random)
  }
}

const RESERVE = TIER_D_DUEL_ECONOMY.buyIn + TIER_D_DUEL_ECONOMY.stakes.reduce((sum, stake) => sum + stake, 0)

describe('startTierDDuelLevel — entry gate', () => {
  test('เงินไม่พอ (ต่ำกว่า ENTRY_RESERVE) คืน {ok:false} และไม่หักเงินเลย', async () => {
    const { store, duelRuntime } = await freshDuelRuntimeAtLevel(1000, RESERVE - 1)
    const result = duelRuntime.startTierDDuelLevel(mulberry32(1))
    expect(result.ok).toBe(false)
    expect(store.getState().profile!.tokens).toBe(RESERVE - 1)
  })

  test('เงินพอเป๊ะ (เท่า ENTRY_RESERVE) เข้าได้ หัก buy-in + เดิมพันดวลแรกจริง', async () => {
    const { store, duelRuntime } = await freshDuelRuntimeAtLevel(1000, 2000)
    expect(duelRuntime.TIER_D_DUEL_ENTRY_RESERVE).toBe(2000)
    const result = duelRuntime.startTierDDuelLevel(mulberry32(2))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.session.state.duel?.current).toBe(0)
    expect(result.session.currentGame).toBe(1)
    const expectedSpent = TIER_D_DUEL_ECONOMY.buyIn + TIER_D_DUEL_ECONOMY.stakes[0]
    expect(store.getState().profile!.tokens).toBe(2000 - expectedSpent)
  })

  test('level ต้อง >= 1000 ไม่งั้น throw', async () => {
    const { duelRuntime } = await freshDuelRuntimeAtLevel(999, 10_000)
    expect(() => duelRuntime.startTierDDuelLevel(mulberry32(1))).toThrow()
  })
})

describe('settleCurrentDuel — win/loss branching', () => {
  test('แพ้ดวลไหนก็ตาม จบ Level ทันทีเป็น duel_failed ไม่มีการหักเดิมพันดวลต่อไป', async () => {
    let found: { tokensBefore: number; tokensAfter: number; store: any } | undefined
    for (let seed = 1; seed < 400 && !found; seed++) {
      const { store, soloRuntime, duelRuntime, engine } = await freshDuelRuntimeAtLevel(1000, 50_000)
      const start = duelRuntime.startTierDDuelLevel(mulberry32(seed))
      if (!start.ok) continue
      const tokensBefore = store.getState().profile!.tokens
      const outcome = playOutDuelLevel(soloRuntime, duelRuntime, engine, start.session, mulberry32(seed + 1))
      if (outcome.kind !== 'duel_failed') continue
      found = { tokensBefore, tokensAfter: store.getState().profile!.tokens, store }
    }
    expect(found).toBeDefined()
    // แพ้ = level เท่าเดิม (ไม่ clearSoloLevel)
    expect(found!.store.getState().profile!.tierDSolo.level).toBe(1000)
    // net เงินที่เปลี่ยนไปต้อง >= -(เดิมพันของดวลที่แพ้) เสมอ (settleTierDDuel คืนอย่างน้อยเท่าเดิมพัน
    // ไม่มีทางเสียมากกว่าเดิมพันก้อนเดียวต่อดวล — ยืนยัน invariant ของ ENTRY_RESERVE)
    expect(found!.tokensAfter).toBeGreaterThanOrEqual(found!.tokensBefore - TIER_D_DUEL_ECONOMY.stakes[2])
  })

  test('ชนะทั้ง 3 ดวล จบ Level เป็น level_complete, level+1 จริง และ tokens สุทธิตรงกับ finalProfit - buyIn', async () => {
    let found: { session: any; store: any; tokensBefore: number; tokensAfterBuyIn: number } | undefined
    for (let seed = 1; seed < 500 && !found; seed++) {
      const { store, soloRuntime, duelRuntime, engine } = await freshDuelRuntimeAtLevel(1000, 50_000)
      const tokensBefore = store.getState().profile!.tokens
      const start = duelRuntime.startTierDDuelLevel(mulberry32(seed))
      if (!start.ok) continue
      const tokensAfterBuyIn = store.getState().profile!.tokens
      const outcome = playOutDuelLevel(soloRuntime, duelRuntime, engine, start.session, mulberry32(seed + 1))
      if (outcome.kind !== 'level_complete') continue
      found = { session: start.session, store, tokensBefore, tokensAfterBuyIn }
    }
    expect(found).toBeDefined()
    expect(found!.store.getState().profile!.tierDSolo.level).toBe(1001)
    const duel = found!.session.state.duel
    expect(duel.results).toHaveLength(3)
    expect(duel.results.every((r: any) => r.won)).toBe(true)
    const { tierDDuelFinalProfit } = require('./engine/tierDRiseDuel')
    const finalProfit = tierDDuelFinalProfit(duel)
    const expectedTokensNow = found!.tokensBefore - TIER_D_DUEL_ECONOMY.buyIn + finalProfit
    expect(found!.store.getState().profile!.tokens).toBe(expectedTokensNow)
  })
})

describe('advanceToNextTierDDuel — stake timing', () => {
  test('ชนะดวลแรกแล้ว skip trade: duel.current เพิ่มเป็น 1 และหักเดิมพันดวลที่สองจริง (ไม่ใช่ดวลแรกซ้ำ)', async () => {
    let found: { store: any; tokensBeforeAdvance: number } | undefined
    for (let seed = 1; seed < 400 && !found; seed++) {
      const { store, soloRuntime, duelRuntime, engine } = await freshDuelRuntimeAtLevel(1000, 50_000)
      const start = duelRuntime.startTierDDuelLevel(mulberry32(seed))
      if (!start.ok) continue
      const outcome = playOutCurrentDuel(soloRuntime, duelRuntime, engine, start.session, mulberry32(seed + 1))
      if (outcome.kind !== 'duel_won_swap') continue
      const tokensBeforeAdvance = store.getState().profile!.tokens
      duelRuntime.resolveTierDDuelAiExchange(start.session)
      duelRuntime.advanceToNextTierDDuel(start.session, mulberry32(seed + 2))
      expect(start.session.state.duel.current).toBe(1)
      expect(start.session.currentGame).toBe(1)
      found = { store, tokensBeforeAdvance }
      expect(store.getState().profile!.tokens).toBe(tokensBeforeAdvance - TIER_D_DUEL_ECONOMY.stakes[1])
    }
    expect(found).toBeDefined()
  })
})

describe('requestTierDDuelExchange — card trade after a won duel', () => {
  test('แลกไพ่สำเร็จ: หักค่าธรรมเนียมจริง + สลับไพ่จริง (การ์ดรวมยังครบ 52 ใบไม่ซ้ำ/หาย)', async () => {
    let found = false
    for (let seed = 1; seed < 400 && !found; seed++) {
      const { store, soloRuntime, duelRuntime, engine } = await freshDuelRuntimeAtLevel(1000, 50_000)
      const start = duelRuntime.startTierDDuelLevel(mulberry32(seed))
      if (!start.ok) continue
      const outcome = playOutCurrentDuel(soloRuntime, duelRuntime, engine, start.session, mulberry32(seed + 1))
      if (outcome.kind !== 'duel_won_swap' || !outcome.exchangeablePiles) continue
      found = true
      const tokensBefore = store.getState().profile!.tokens
      const playerCard = start.session.state.dealtHands[soloRuntime.TIER_D_SOLO_HUMAN_ID][0]
      const opponentCard = outcome.exchangeablePiles.pile1[0]
      const playerIndex = duelRuntime.seatDealtHandIndexOf(start.session, soloRuntime.TIER_D_SOLO_HUMAN_ID, playerCard)
      const opponentIndex = duelRuntime.seatDealtHandIndexOf(start.session, outcome.opponentId, opponentCard)
      const ok = duelRuntime.requestTierDDuelExchange(start.session, outcome.opponentId, playerIndex, opponentIndex, outcome.exchangeFee)
      expect(ok).toBe(true)
      expect(store.getState().profile!.tokens).toBe(tokensBefore - outcome.exchangeFee)
      expect(start.session.state.dealtHands[soloRuntime.TIER_D_SOLO_HUMAN_ID][playerIndex]).toEqual(opponentCard)
      engine.assertTierDCardConservation(start.session.state)
    }
    expect(found).toBe(true)
  })

  test('เงินไม่พอค่าธรรมเนียม: คืน false ไม่หักเงิน ไม่สลับไพ่', async () => {
    // ชนะดวลแรกจากเงินเริ่มต้น >= ENTRY_RESERVE จะได้ grossPayout คืนมามากกว่าเดิมพันเสมอ (ดู
    // settleTierDDuel) ยอดคงเหลือจริงจึงไม่มีทางต่ำกว่าค่าธรรมเนียม (50/100) ได้เองตามธรรมชาติ —
    // บังคับยอดคงเหลือให้ต่ำกว่าค่าธรรมเนียมตรงๆ ผ่าน store หลังชนะ เพื่อเทส guard ของ
    // requestTierDDuelExchange เองล้วนๆ (ไม่ได้เทส economy ตามธรรมชาติ)
    let found = false
    for (let seed = 1; seed < 400 && !found; seed++) {
      const { store, soloRuntime, duelRuntime, engine } = await freshDuelRuntimeAtLevel(1000, RESERVE)
      const start = duelRuntime.startTierDDuelLevel(mulberry32(seed))
      if (!start.ok) continue
      const outcome = playOutCurrentDuel(soloRuntime, duelRuntime, engine, start.session, mulberry32(seed + 1))
      if (outcome.kind !== 'duel_won_swap' || !outcome.exchangeablePiles) continue
      found = true
      store.setState({ profile: { ...store.getState().profile!, tokens: outcome.exchangeFee - 1 } })
      const tokensBefore = store.getState().profile!.tokens
      const playerCard = start.session.state.dealtHands[soloRuntime.TIER_D_SOLO_HUMAN_ID][0]
      const opponentCard = outcome.exchangeablePiles.pile1[0]
      const playerIndex = duelRuntime.seatDealtHandIndexOf(start.session, soloRuntime.TIER_D_SOLO_HUMAN_ID, playerCard)
      const opponentIndex = duelRuntime.seatDealtHandIndexOf(start.session, outcome.opponentId, opponentCard)
      const ok = duelRuntime.requestTierDDuelExchange(start.session, outcome.opponentId, playerIndex, opponentIndex, outcome.exchangeFee)
      expect(ok).toBe(false)
      expect(store.getState().profile!.tokens).toBe(tokensBefore)
      expect(start.session.state.dealtHands[soloRuntime.TIER_D_SOLO_HUMAN_ID][playerIndex]).toEqual(playerCard)
    }
    expect(found).toBe(true)
  })
})
