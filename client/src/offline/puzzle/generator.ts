// generator.ts
// Board generator ของ Stack engine — พอร์ตตรงจาก docs/reference/stack_prototype.html's Stack module
// (generateBoard=P/N0/H0, buildFixedCategoryPileSet=_0, buildEndlessPileSet=z0,
// findRandomTripleMatching=i0, findDuplicateCardIndices=G) ห้ามแก้ลำดับการสุ่ม/ลำดับการเอาไพ่ออกจาก
// pool แม้แต่จุดเดียว เพราะ RNG เดินตามลำดับ call แบบ sequential — สลับลำดับแล้วผลจะไม่ตรงกับต้นฉบับ
// ทันทีแม้ logic ดูเหมือนเดิม (ยืนยันด้วย golden test)

import { buildDeck, faceKey, isJoker, makeJoker, type StackCard } from './cards'
import { rng, shuffle } from './rng'
import { bestOfFive, categoryOf } from './scoring'
import { LAYOUTS, type StackSlot } from './layout'
import { generateOrganicSlots } from './organicLayout'

export interface StackPile {
  cards: StackCard[]
  score: number
}

export interface StackPileSet {
  piles: [StackPile, StackPile, StackPile]
  rest: StackCard[]
}

export interface StackBoardResult {
  seed: number
  subSeed: number
  layout: number
  difficulty: number
  community: [StackCard[], StackCard[], StackCard[]]
  aiSets: Array<[StackPile, StackPile, StackPile]> // ต่อผู้เล่น 0-3 (0,1=A-group, 2,3=B-group)
  slots: StackSlot[]
  board: StackCard[] // board[i] คู่กับ slots[i]
}

function withoutCardIds(pool: StackCard[], used: StackCard[]): StackCard[] {
  const ids = new Set(used.map(c => c.id))
  return pool.filter(c => !ids.has(c.id))
}

/** ด่าน 1-100 (fixed table): หา triple ที่ category ของกอง 3 ตรง [min,max] แล้วค่อยสุ่มเลือก + สุ่มกอง 1/2
 * ให้ไล่ระดับ pile1<=pile2<=pile3 จริง — ใช้ตอน floors=[0,0] (ไม่ใช่ endless mode) */
function buildFixedCategoryPileSet(
  pool: StackCard[],
  community: [StackCard[], StackCard[], StackCard[]],
  targetRange: [number, number],
  random: () => number
): StackPileSet | null {
  const [minCat, maxCat] = targetRange
  const candidates: StackCard[][] = []
  const n = pool.length
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++)
      for (let k = j + 1; k < n; k++) {
        const triple = [pool[i], pool[j], pool[k]]
        const category = categoryOf(bestOfFive([...triple, ...community[2]]))
        if (category >= minCat && category <= maxCat) candidates.push(triple)
      }
  if (!candidates.length) return null
  for (let attempt = 0; attempt < 200; attempt++) {
    const pile3Cards = candidates[Math.floor(random() * candidates.length)]
    const pile3Score = bestOfFive([...pile3Cards, ...community[2]])
    const remaining = withoutCardIds(pool, pile3Cards)
    for (let inner = 0; inner < 300; inner++) {
      const six = shuffle(remaining, random).slice(0, 6)
      const pile1Cards = six.slice(0, 3)
      const pile2Cards = six.slice(3, 6)
      const pile1Score = bestOfFive([...pile1Cards, ...community[0]])
      const pile2Score = bestOfFive([...pile2Cards, ...community[1]])
      if (!(pile1Score <= pile2Score && pile2Score <= pile3Score)) continue
      const usedAll = [...pile1Cards, ...pile2Cards, ...pile3Cards]
      return {
        piles: [
          { cards: pile1Cards, score: pile1Score },
          { cards: pile2Cards, score: pile2Score },
          { cards: pile3Cards, score: pile3Score },
        ],
        rest: withoutCardIds(pool, usedAll),
      }
    }
  }
  return null
}

/** เลือก 3 index ไม่ซ้ำกันจาก [0,poolSize) ด้วย 3 ครั้งสุ่ม ตามเทคนิค shift-index (ไม่ใช่ shuffle เต็ม
 * สำรับ) เพื่อให้จำนวนครั้งที่ดึง random() ต่อการลองแต่ละครั้งคงที่ (คง sequence ของ RNG ให้ตรงต้นฉบับ) */
function pickThreeDistinctIndices(poolSize: number, random: () => number): [number, number, number] {
  const u = Math.floor(random() * poolSize)
  let a = Math.floor(random() * (poolSize - 1))
  if (a >= u) a++
  let d = Math.floor(random() * (poolSize - 2))
  const lo = Math.min(u, a)
  const hi = Math.max(u, a)
  if (d >= lo) d++
  if (d >= hi) d++
  return [u, a, d]
}

function findRandomTripleMatching(
  pool: StackCard[],
  community: StackCard[],
  matches: (score: number) => boolean,
  random: () => number,
  maxAttempts = 4000
): StackPile | null {
  if (pool.length < 3) return null
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const [u, a, d] = pickThreeDistinctIndices(pool.length, random)
    const cards = [pool[u], pool[a], pool[d]]
    const score = bestOfFive([...cards, ...community])
    if (matches(score)) return { cards, score }
  }
  return null
}

/** ด่าน endless (>=101): สุ่มหา triple ที่ category ของกอง 3 ตรง targetCategory เป๊ะก่อน แล้วค่อยถอยไปหา
 * กอง 2/1 ที่ category >= floors ของ tier และ score <= กองก่อนหน้า (ไล่ระดับ pile1<=pile2<=pile3) */
function buildEndlessPileSet(
  pool: StackCard[],
  community: [StackCard[], StackCard[], StackCard[]],
  targetCategory: number,
  floors: [number, number],
  random: () => number
): StackPileSet | null {
  for (let retry = 0; retry < 20; retry++) {
    const pile3 = findRandomTripleMatching(pool, community[2], score => categoryOf(score) === targetCategory, random, 6000)
    if (!pile3) return null
    const afterPile3 = withoutCardIds(pool, pile3.cards)
    const pile2 = findRandomTripleMatching(afterPile3, community[1], score => categoryOf(score) >= floors[1] && score <= pile3.score, random, 2500)
    if (!pile2) continue
    const afterPile2 = withoutCardIds(afterPile3, pile2.cards)
    const pile1 = findRandomTripleMatching(afterPile2, community[0], score => categoryOf(score) >= floors[0] && score <= pile2.score, random, 2500)
    if (!pile1) continue
    const rest = withoutCardIds(afterPile2, pile1.cards)
    return { piles: [pile1, pile2, pile3], rest }
  }
  return null
}

function generateBoardAttempt(
  seed: number,
  aiCatsRanges: Array<[number, number]>,
  difficulty: number,
  jokerCount: number,
  floors: [number, number],
  layoutIndex: number
): Omit<StackBoardResult, 'subSeed' | 'layout'> | null {
  const random = rng(seed)
  const shuffledA = shuffle(buildDeck('A'), random)
  const communityFlat = shuffledA.slice(0, 6)
  const community: [StackCard[], StackCard[], StackCard[]] = [
    communityFlat.slice(0, 2), communityFlat.slice(2, 4), communityFlat.slice(4, 6),
  ]
  let poolA = shuffledA.slice(6)
  const communityFaces = new Set(communityFlat.map(faceKey))
  let poolB = shuffle(buildDeck('B').filter(c => !communityFaces.has(faceKey(c))), random)

  const aiSets: Array<[StackPile, StackPile, StackPile]> = []
  const usesFloors = floors[0] > 0 || floors[1] > 0
  for (let player = 0; player < 4; player++) {
    const range = aiCatsRanges[player]
    const pool = player < 2 ? poolA : poolB
    const result = usesFloors
      ? buildEndlessPileSet(pool, community, range[0], floors, random)
      : buildFixedCategoryPileSet(pool, community, range, random)
    if (!result) return null
    aiSets.push(result.piles)
    if (player < 2) poolA = result.rest
    else poolB = result.rest
  }

  const slots = LAYOUTS[layoutIndex].slots()
  const shuffledPoolA = shuffle(poolA, random)
  const shuffledPoolB = shuffle(poolB, random)
  let aIndex = 0
  let bIndex = 0
  const board = slots.map(slot => (slot.deck === 'A' ? shuffledPoolA[aIndex++] : shuffledPoolB[bIndex++]))

  const jokerEligible = shuffle(
    slots.map((slot, i) => (slot.deck === 'A' && slot.z === 1 ? i : -1)).filter(i => i >= 0),
    random
  )
  for (let j = 0; j < jokerCount; j++) board[jokerEligible[j]] = makeJoker(j + 1)

  return { seed, difficulty, community, aiSets, slots, board }
}

function generateBoardWithRetries(
  seed: number,
  aiCatsRanges: Array<[number, number]>,
  difficulty: number,
  jokerCount: number,
  floors: [number, number],
  layoutIndex: number
): StackBoardResult | null {
  for (let subSeed = 0; subSeed < 20; subSeed++) {
    const attempt = generateBoardAttempt(seed * 100 + subSeed, aiCatsRanges, difficulty, jokerCount, floors, layoutIndex)
    if (attempt) return { ...attempt, seed, subSeed, layout: layoutIndex }
  }
  return null
}

/** Public entry: aiCats = 4 เลข category เป้าของ AI แต่ละคน (0-8, ไม่ใช่ range — ขยายเป็น [x,x] ให้เอง) */
export function generateBoard(
  seed: number,
  aiCats: number[],
  jokerCount = 0,
  floors: [number, number] = [0, 0],
  layoutIndex = 5
): StackBoardResult | null {
  const ranges: Array<[number, number]> = aiCats.map(cat => [cat, cat])
  return generateBoardWithRetries(seed, ranges, 0, jokerCount, floors, layoutIndex)
}

/** เหมือน generateBoardAttempt เป๊ะ (deck pool/community/aiSets เดียวกัน) ต่างแค่จุดเดียว: ใช้รูปทรง
 * กระดานอินทรีย์สุ่มใหม่ (generateOrganicSlots) แทน LAYOUTS[layoutIndex].slots() คงที่ — แยกฟังก์ชันไว้
 * ไม่รวมกับ generateBoardAttempt เดิม กัน Endless mode ใหม่กระทบ golden test ของ 100 เลเวลแรก */
function generateOrganicBoardAttempt(
  seed: number,
  aiCatsRanges: Array<[number, number]>,
  jokerCount: number,
  floors: [number, number]
): Omit<StackBoardResult, 'subSeed' | 'layout'> | null {
  const random = rng(seed)
  const shuffledA = shuffle(buildDeck('A'), random)
  const communityFlat = shuffledA.slice(0, 6)
  const community: [StackCard[], StackCard[], StackCard[]] = [
    communityFlat.slice(0, 2), communityFlat.slice(2, 4), communityFlat.slice(4, 6),
  ]
  let poolA = shuffledA.slice(6)
  const communityFaces = new Set(communityFlat.map(faceKey))
  let poolB = shuffle(buildDeck('B').filter(c => !communityFaces.has(faceKey(c))), random)

  const aiSets: Array<[StackPile, StackPile, StackPile]> = []
  const usesFloors = floors[0] > 0 || floors[1] > 0
  for (let player = 0; player < 4; player++) {
    const range = aiCatsRanges[player]
    const pool = player < 2 ? poolA : poolB
    const result = usesFloors
      ? buildEndlessPileSet(pool, community, range[0], floors, random)
      : buildFixedCategoryPileSet(pool, community, range, random)
    if (!result) return null
    aiSets.push(result.piles)
    if (player < 2) poolA = result.rest
    else poolB = result.rest
  }

  const slots = generateOrganicSlots(random)
  if (!slots) return null
  const shuffledPoolA = shuffle(poolA, random)
  const shuffledPoolB = shuffle(poolB, random)
  let aIndex = 0
  let bIndex = 0
  const board = slots.map(slot => (slot.deck === 'A' ? shuffledPoolA[aIndex++] : shuffledPoolB[bIndex++]))

  const jokerEligible = shuffle(
    slots.map((slot, i) => (slot.deck === 'A' && slot.z === 1 ? i : -1)).filter(i => i >= 0),
    random
  )
  for (let j = 0; j < jokerCount; j++) board[jokerEligible[j]] = makeJoker(j + 1)

  return { seed, difficulty: 0, community, aiSets, slots, board }
}

/** Public entry สำหรับ Endless mode เท่านั้น (level >= 101) — รูปทรงกระดานสุ่มแบบอินทรีย์ใหม่ทุกครั้งแทน 1
 * ใน 6 LAYOUTS คงที่ (100 เลเวลแรกยังใช้ generateBoard()/LAYOUTS เดิมไม่เปลี่ยนแปลง) layout:-1 ในผลลัพธ์
 * หมายถึง "ไม่ใช่ fixed layout index ใดๆ" — ผู้เรียกฝั่ง levelSource.ts/curve.ts ต้องข้าม
 * pickAiCatsComboForEndless/ENDLESS_TIER_WINRATE (ผูกกับ 6 layout index ตรงๆ ไม่มีข้อมูลของรูปทรงอินทรีย์)
 * ไปใช้ quickSolve อย่างเดียวตัดสินว่าบอร์ดนี้ใช้ได้ไหม (มติลุงเยาะ 2026-12-05: MVP ยังไม่คาลิเบรต win-rate
 * ให้รูปทรงอินทรีย์ด้วย Monte-Carlo ใหม่) */
export function generateOrganicBoard(
  seed: number,
  aiCats: number[],
  jokerCount = 0,
  floors: [number, number] = [0, 0]
): StackBoardResult | null {
  const ranges: Array<[number, number]> = aiCats.map(cat => [cat, cat])
  for (let subSeed = 0; subSeed < 20; subSeed++) {
    const attempt = generateOrganicBoardAttempt(seed * 100 + subSeed, ranges, jokerCount, floors)
    if (attempt) return { ...attempt, seed, subSeed, layout: -1 }
  }
  return null
}

/** ไพ่บนบอร์ด (deck A, ไม่ใช่ Joker) ที่หน้าตรงกับไพ่ deck B บางใบ — ใช้เป็น "ไพ่ซ้ำ" ที่เกมจะดึงออกถม
 * ทิ้งตอนเริ่มกลุ่มผู้เล่น B (player index 2) */
export function findDuplicateCardIndices(board: StackBoardResult): number[] {
  const bFaces = new Set(board.board.filter(c => c.deck === 'B').map(faceKey))
  return board.board.flatMap((card, i) =>
    card.deck === 'A' && !isJoker(card) && bFaces.has(faceKey(card)) ? [i] : []
  )
}
