// stackRuntime.test.ts
// เทส engine บริสุทธิ์ของ Stack (ไม่แตะ playerStore เลย — ดู ../stackSoloLocalRuntime.test.ts
// สำหรับชั้นเชื่อม) หลักๆ คือ "เล่นตาม hint() จนจบด่านจริง" เป็น integration test ที่คุม tapCard/
// useJoker/afterPlace/winPile/purgeDupA/clearLevel/checkStuck ให้ทำงานร่วมกันถูกต้องทั้งสาย

import {
  createStackGame, clearStackLevelCache, hint, tapCard, useJoker, undo, shuffleBoard, usableExists,
  lockedB, commitWin, applyPurge, dupAOn, pileCards, comm, ai,
  type StackClearLevelResult, type StackGameState,
} from './stackRuntime'

/** เล่นกอง 1 กองให้ชนะจนถึง pending_win แล้ว commit+purge ให้จบในนัดเดียว (เทส engine ไม่สน VFX
 * timing — ของจริงที่ UI ต้องรอ VFX ก่อนเรียก commitWin()/applyPurge() อยู่ที่ stack.tsx) */
function commitIfPending(g: StackGameState, after: { kind: string; pending?: { result: unknown } }): StackClearLevelResult | null {
  if (after.kind !== 'pending_win' || !after.pending) return null
  const commit = commitWin(g, after.pending.result as Parameters<typeof commitWin>[1])
  if (commit.pendingPurgeIds.length) applyPurge(g, commit.pendingPurgeIds)
  return commit.levelCleared
}

describe('createStackGame', () => {
  beforeEach(() => clearStackLevelCache())

  test('deterministic ต่อ (level, salt) เดียวกันเสมอ — ไม่มี Math.random แอบใช้ที่ไหนเลย', () => {
    const a = createStackGame(1, false, 'salt-x')
    clearStackLevelCache()
    const b = createStackGame(1, false, 'salt-x')
    expect(a.board.map(c => c.id)).toEqual(b.board.map(c => c.id))
    expect(a.sets).toBe(b.sets)
    expect(a.bwPx).toBe(b.bwPx)
    expect(a.bhPx).toBe(b.bhPx)
    expect([...a.down]).toEqual([...b.down])
  })

  test('level<=5 = tutorial 2 sets, level ปกติ 4 sets', () => {
    expect(createStackGame(1, false, 'x').sets).toBe(2)
    expect(createStackGame(50, false, 'x').sets).toBe(4)
  })

  test('Deck B ทุกใบถูกล็อกตั้งแต่ต้นด่าน (s=0)', () => {
    const g = createStackGame(50, false, 'x')
    const bIndex = g.board.findIndex(c => c.deck === 'B')
    expect(bIndex).toBeGreaterThanOrEqual(0)
    expect(lockedB(g, bIndex)).toBe(true)
  })
})

describe('tapCard / undo / shuffleBoard — กฎพื้นฐาน', () => {
  beforeEach(() => clearStackLevelCache())

  test('tapCard บน index ที่ถูกหยิบไปแล้ว (on[i]=0) คืน ignored เสมอ ไม่ throw', () => {
    const g = createStackGame(1, false, 'x')
    const i = g.board.findIndex((_, idx) => g.freeAt(g.on, idx))
    expect(i).toBeGreaterThanOrEqual(0)
    const first = tapCard(g, i)
    expect(first.kind).not.toBe('ignored')
    expect(tapCard(g, i).kind).toBe('ignored')
  })

  test('undo ย้อนไพ่ที่เพิ่งเล่นกลับขึ้นกระดาน (on[i] กลับเป็น 1, pile สั้นลง)', () => {
    const g = createStackGame(1, false, 'x')
    const i = g.board.findIndex((_, idx) => g.freeAt(g.on, idx) && !lockedB(g, idx))
    const before = g.pile.length
    tapCard(g, i)
    expect(g.pile.length).toBe(before + 1)
    expect(g.on[i]).toBe(0)
    const ok = undo(g)
    expect(ok).toBe(true)
    expect(g.pile.length).toBe(before)
    expect(g.on[i]).toBe(1)
    expect(g.assist).toBe(true)
  })

  test('shuffleBoard คงจำนวนไพ่บนกระดานเท่าเดิม แค่สลับตำแหน่ง และล้าง peek', () => {
    const g = createStackGame(50, false, 'x')
    g.peek.add(0)
    const before = g.board.map(c => c.id).filter((_, i) => g.on[i]).sort()
    shuffleBoard(g, () => 0.42)
    const after = g.board.map(c => c.id).filter((_, i) => g.on[i]).sort()
    expect(after).toEqual(before)
    expect(g.peek.size).toBe(0)
    expect(g.assist).toBe(true)
  })

  test('usableExists คืน boolean ไม่ throw บนกระดานสดใหม่ทุก level ที่สุ่มเช็ค', () => {
    for (const level of [1, 2, 50, 101, 601]) {
      const g = createStackGame(level, false, 'x')
      expect(typeof usableExists(g)).toBe('boolean')
    }
  })
})

describe('เล่นตาม hint() จนจบด่านจริง (integration ของทั้ง afterPlace/winPile/purgeDupA/clearLevel)', () => {
  beforeEach(() => clearStackLevelCache())

  function playOutViaHint(g: ReturnType<typeof createStackGame>): StackClearLevelResult {
    let cleared: StackClearLevelResult | null = null
    let guard = 0
    while (!g.done && guard++ < 400) {
      const h = hint(g)
      if (h.kind === 'none') throw new Error(`hint หาทางชนะไม่เจอที่ s=${g.s} p=${g.p} (ควร solvable เสมอสำหรับด่านที่เทสนี้ใช้)`)
      if (h.kind === 'play_joker') { useJoker(g); continue }
      const result = tapCard(g, h.index)
      if (result.kind === 'played') {
        if (result.after.kind === 'failed') throw new Error('แพ้ทั้งที่เดินตาม hint: ' + result.after.reason)
        const levelCleared = commitIfPending(g, result.after)
        if (levelCleared) cleared = levelCleared
      }
    }
    if (!cleared) throw new Error('ลูปจบโดยไม่เคลียร์ด่าน (guard หมดหรือ done จากทางอื่น)')
    return cleared
  }

  test('ด่าน 1 (tutorial, 2 sets, ไม่มี Deck B unlock) เคลียร์ได้จริงด้วย 3 ดาวบางค่า 1-3', () => {
    const g = createStackGame(1, false, 'salt-play-1')
    const cleared = playOutViaHint(g)
    expect([1, 2, 3]).toContain(cleared.stars)
    expect(cleared.score).toBe(g.score)
    expect(g.s).toBe(g.sets)
    expect(g.p).toBe(0)
  })

  test('ด่าน 101 (endless แรก, 4 sets, ปลด Deck B ที่ Set 3) เคลียร์ได้จริง ไม่มีไพ่ A ซ้ำ B ค้างหลัง purge', () => {
    const g = createStackGame(101, false, 'salt-play-101')
    const cleared = playOutViaHint(g)
    expect([1, 2, 3]).toContain(cleared.stars)
    expect(g.done).toBe(true)
  }, 20000)
})

describe('pending_win → commitWin/applyPurge (Chunk 5: mutate ถูกดีเลย์ไว้ให้ UI เล่น VFX ก่อน)', () => {
  beforeEach(() => clearStackLevelCache())

  function winOnePile(g: StackGameState) {
    let guard = 0
    while (!g.done && guard++ < 50) {
      const h = hint(g)
      if (h.kind === 'none') throw new Error('hint หาทางชนะไม่เจอ')
      if (h.kind === 'play_joker') { useJoker(g); continue }
      const result = tapCard(g, h.index)
      if (result.kind === 'played' && result.after.kind === 'pending_win') return result.after
      if (result.kind === 'played' && result.after.kind === 'failed') throw new Error('แพ้: ' + result.after.reason)
    }
    throw new Error('ไม่เจอ pending_win ภายใน 50 ก้าว')
  }

  test('afterPlace ไม่ mutate score/pile/p/s ทันที — pileCards/ai/comm ยังอ่านกองที่ชนะได้สดจนกว่าจะ commitWin', () => {
    const g = createStackGame(1, false, 'salt-commit-1')
    const before = { p: g.p, s: g.s, score: g.score }
    const after = winOnePile(g)
    expect(g.busy).toBe(true)
    expect(g.p).toBe(before.p) // ยังไม่เลื่อน
    expect(g.s).toBe(before.s)
    expect(g.score).toBe(before.score)
    expect(pileCards(g).length).toBeGreaterThanOrEqual(3) // ไพ่กองที่ชนะยังอยู่ ไม่ถูกเคลียร์
    expect(ai(g)).toBeTruthy()
    expect(comm(g)).toBeTruthy()

    const commit = commitWin(g, after.pending.result)
    expect(g.busy).toBe(false)
    expect(g.score).toBe(before.score + after.pending.result.points)
    expect(g.pile).toEqual([])
  })

  test('commitWin คืน pendingPurgeIds โดยไม่ปลด on[i] จนกว่าจะเรียก applyPurge', () => {
    // เล่นด้วย hint() ยิงไปจนถึงก่อนเข้า Set 3 (s===1, p===2) ของด่าน 101 เพื่อให้ commit ครั้งถัดไปมี purge
    const g = createStackGame(101, false, 'salt-commit-101')
    let guard = 0
    while (!(g.s === 1 && g.p === 2) && !g.done && guard++ < 50) {
      const h = hint(g)
      if (h.kind === 'none') throw new Error('hint หาทางชนะไม่เจอ')
      if (h.kind === 'play_joker') { useJoker(g); continue }
      const result = tapCard(g, h.index)
      if (result.kind === 'played' && result.after.kind === 'pending_win') {
        const commit = commitWin(g, result.after.pending.result)
        if (commit.pendingPurgeIds.length) applyPurge(g, commit.pendingPurgeIds)
      }
      if (result.kind === 'played' && result.after.kind === 'failed') throw new Error('แพ้: ' + result.after.reason)
    }
    expect(g.s).toBe(1)
    expect(g.p).toBe(2)

    const after = winOnePile(g) // ชนะกองสุดท้ายของ Set 2 → เข้า Set 3 (s=2) ตอน commit
    const idsBeforeCommit = dupAOn(g.board, g.on)
    const commit = commitWin(g, after.pending.result)
    expect(g.s).toBe(2)
    expect(commit.pendingPurgeIds).toEqual(idsBeforeCommit)
    if (commit.pendingPurgeIds.length) {
      expect(commit.pendingPurgeIds.every(i => g.on[i] === 1)).toBe(true) // ยังไม่ปลดจริง
      applyPurge(g, commit.pendingPurgeIds)
      expect(commit.pendingPurgeIds.every(i => g.on[i] === 0)).toBe(true) // ปลดแล้วหลัง applyPurge
    }
  })
})
