import { AI_CONFIGS, FOUR_GODS, type AIConfig } from './aiEngine'
import { evaluateSharedPile, isSharedArrangementFoul } from './sharedCardRules'
import { createDeck, shuffleDeck, type Card } from './deck'
import { compareHands, evaluateBestFive, evaluateSoloG2BestFive, type BestFiveResult } from './handEvaluator'
import { TIER_D_PILE_BASE_SCORES, getCurrentLeague, tierDBotCountForLevel, type LeagueId } from './tierDLeague'
import { comboBonus, comboKind, generateMissions, generateOpenChallenge, missionResult, pileWinScore, type Mission, type OpenChallenge } from './leagueGameplay'
import { missionStreakBonus } from './tierCPlusScoring'
import { TIER_D_RISE_SOLO_PERSONALITIES, tierDRiseCandidateFraction, tierDRiseSeatPersonalitiesForLevel, tierDRiseVisiblePileWeights, type TierDRiseSoloPersonality, type TierDRiseVisibleContext } from './tierDRiseSoloPersonality'
import { createTierDDuelState, tierDDuelActive, tierDDuelRoster, tierDInitialHandStrength, type TierDDuelState } from './tierDRiseDuel'
import { selectTierDRiseSuperCombo, type TierDRiseSuperComboId, type TierDRiseSuperComboDifficulty } from './tierDRiseSuperCombo'

export const TIER_D = 'D' as const
export const TIER_D_GAME_POINTS = TIER_D_PILE_BASE_SCORES
/** Awarded once when the same seat wins G1, G2 and G3 in one match. */
export const TIER_D_TRIPLE_SWEEP_BONUS = 5

/** Legacy name: this is a PILE index, not a Game or Match index. */
export type TierDGameNumber = 1 | 2 | 3
export type TierDSeat = { id: string; isBot: boolean; bot?: AIConfig; difficulty: TierDDifficulty; risePersonality?: TierDRiseSoloPersonality }
export type TierDDifficulty = { band: 'rookie' | 'steady' | 'skilled' | 'elite' | 'master' | 'endless'; skill: number }

/**
 * Deliberately forgiving Solo AI ceiling. Higher Leagues remain harder through
 * more opponents, shorter timers and a narrower (but still human-like) choice
 * window instead of endlessly increasing perfect arrangement recognition.
 */
export const TIER_D_AI_SKILL_BY_LEAGUE: Readonly<Record<LeagueId, number>> = {
  bronze: 1,
  silver: 1,
  gold: 1,
  platinum: 2,
  diamond: 2,
  elite: 3,
  master: 3,
  grandmaster: 4,
  legend: 4,
  mythic: 5,
}

export const TIER_D_AI_CANDIDATE_FRACTION_BY_LEAGUE: Readonly<Record<LeagueId, number>> = {
  bronze: .90,
  silver: .85,
  gold: .80,
  platinum: .75,
  diamond: .70,
  elite: .65,
  master: .50,
  grandmaster: .40,
  legend: .30,
  mythic: .20,
}

// Below Lv.1000 the `personality` field only drives the bot's displayed name/emoji — see
// tierDBotHandsUtility, which only reads personality-specific weights when `rise` is set (Lv.1000+).
// A local roster (not the shared AI_CONFIGS, which many other Tiers index by exact position/length)
// adds Cortex as a 4th face so Sub-1000 Solo isn't always the same 3 names on repeat.
const TIER_D_SUB_1000_BOT_ROSTER: readonly AIConfig[] = [...AI_CONFIGS, FOUR_GODS.find(ai => ai.personality === 'cortex')!]

// Tier D keeps the designated P3 opponent at full 11-card search strength.
// Other seats receive at most ten percent of the same tier budget.
export const TIER_D_BOSS_SEARCH_BUDGET = 9_240
const TIER_D_SUPPORT_SEARCH_BUDGET = Math.floor(TIER_D_BOSS_SEARCH_BUDGET * .10)
export function tierDSearchBudgetForBotIndex(botIndex: number): number {
  return botIndex === 1 ? TIER_D_BOSS_SEARCH_BUDGET : TIER_D_SUPPORT_SEARCH_BUDGET
}

/** Display-only Solo roster. Names are selected server-side for each Level. */
export const TIER_D_ENGLISH_BOT_NAMES = [
  'Avery', 'Blake', 'Cameron', 'Dylan', 'Ellis', 'Finley', 'Harper', 'Jordan',
  'Logan', 'Morgan', 'Parker', 'Quinn', 'Riley', 'Rowan', 'Sawyer', 'Taylor',
  'Casey', 'Emerson', 'Hayden', 'Jamie', 'Kai', 'Lennon', 'Micah', 'Noel',
] as const

export interface TierDGameState {
  game: TierDGameNumber
  hands: Record<string, Card[]>
  communityCards: Card[]
  auctionCards: Record<string, Card | undefined>
  resolved: boolean
}

export interface TierDLevelState {
  tier: typeof TIER_D
  level: number
  seats: TierDSeat[]
  scores: Record<string, number>
  games: TierDGameState[]
  gameResults: TierDGameResolution[]
  /** All eleven cards are dealt before arranging, exactly as on the canonical table. */
  dealtHands: Record<string, Card[]>
  arrangements: Record<string, TierDArrangement | undefined>
  /** A player may reveal any physical layout; an out-of-order G1/G2/G3 layout is a foul. */
  fouled: Record<string, boolean>
  communityPiles: TierDCommunityPiles
  /** Shared and visible from deal time; never changes for this Match. */
  comboBotId?: string
  comboBonuses?: Record<string, number>
  missionStreak?: number
  missionStreakBonusAward?: number
  missions: Mission[]
  openChallenge?: OpenChallenge
  /** Rise Lv.1000+ replaces Open Challenge with three locked 1v1 Duels. */
  duel?: TierDDuelState
  riseSuperCombo?: { id: TierDRiseSuperComboId; difficulty: TierDRiseSuperComboDifficulty }
  /** Bronze only: piles exposed before arrangement for the approved tutorial curve. */
  guidedRevealPiles: TierDGameNumber[]
  /** Undealt cards remain authoritative so a Swap can draw a real card. */
  drawPile: Card[]
}

export type TierDArrangement = { pile1: Card[]; pile2: Card[]; pile3: Card[] }
export type TierDCommunityPiles = { pile1: Card[]; pile2: Card[]; pile3: Card[] }

export interface TierDGameResolution {
  game: TierDGameNumber
  points: number
  winnerId: string | null
  tiedSeatIds: string[]
  hands: Record<string, BestFiveResult>
  bonusPoints?: number
  missionScores: Record<string, number>
  missionPenalties: Record<string, number>
  fouled: Record<string, boolean>
}

export interface TierDLevelResolution {
  gameResults: TierDGameResolution[]
  scores: Record<string, number>
  winnerId: string | null
  tiedSeatIds: string[]
  playerWon: boolean
}

export function tierDBotCount(level: number): number {
  assertLevel(level)
  return tierDBotCountForLevel(level)
}

/** Full System (มติลุงเยาะ 2026-12-05 รอบสอง — แก้ไขมติแรกบางส่วน): การลดเหลือ 2 แมตช์/เลเวลของ Rise
 * Solo (deal ครั้งเดียว, แมตช์ 1 ให้ AI 3-3-4) ใช้ได้เฉพาะ League ที่มี AI 1 ตัวเท่านั้น — League ที่มี
 * AI 2-3 ตัว ไพ่ไม่พอแจกแมตช์ 2 แบบใหม่จริง (ตรวจแล้ว: AI 2 ตัวเหลือ 15 ใบ ต้องการ 33 / AI 3 ตัวเหลือ 5
 * ใบ ต้องการ 44 ทั้งคู่ไม่พอ) League เหล่านี้ตกกลับไปใช้โครงสร้างเดิมก่อนมติ 2026-12-05 คือ 3 แมตช์/เลเวล
 * แจกไพ่ใหม่สมมาตร 11 ใบทุกที่นั่งทุกแมตช์ (ดู freshMatchState ใน tierDSoloLocalRuntime.ts) */
export function tierDRiseTwoMatchActive(level: number): boolean {
  return !tierDDuelActive(level) && tierDBotCount(level) === 1
}

/** แมตช์สุดท้ายของ Level นี้ — 2 สำหรับ Rise Solo League AI ตัวเดียว (ดู tierDRiseTwoMatchActive) หรือ 3
 * สำหรับ League ที่มี AI 2-3 ตัว (โครงสร้างเดิม) — ใช้เฉพาะ Rise Solo (level<1000) เท่านั้น */
export function tierDRiseLastMatchNumber(level: number): 2 | 3 {
  return tierDRiseTwoMatchActive(level) ? 2 : 3
}

/** League-capped level bands; AI strength never grows beyond Mythic skill 5. */
export function tierDDifficulty(level: number): TierDDifficulty {
  assertLevel(level)
  const skill = TIER_D_AI_SKILL_BY_LEAGUE[getCurrentLeague(level).id]
  const band: TierDDifficulty['band'] = skill === 1 ? 'rookie'
    : skill === 2 ? 'steady'
      : skill === 3 ? 'skilled'
        : skill === 4 ? 'elite'
          : 'master'
  return { band, skill }
}

/** League-specific share of score-ranked valid arrangements used as the random pool. */
export function tierDAiCandidateFraction(level: number): number {
  assertLevel(level)
  return TIER_D_AI_CANDIDATE_FRACTION_BY_LEAGUE[getCurrentLeague(level).id]
}

/** Platinum's opening ten Levels teach multi-opponent Missions to the Player first. */
export function tierDAiMissionsEnabled(level: number): boolean { return level >= 161 }

/** Starts a Tier D level with one human and the level-appropriate number of AI seats. */
export function createTierDLevel(level: number, humanId: string, random: () => number = Math.random, lockedRules?: { comboBotId?: string; missions?: Mission[]; riseSuperCombo?: TierDLevelState['riseSuperCombo']; openChallenge?: OpenChallenge; guidedRevealPiles?: TierDGameNumber[] }): TierDLevelState {
  const difficulty = tierDDifficulty(level)
  const bots = tierDBotCount(level)
  const seats: TierDSeat[] = [{ id: humanId, isBot: false, difficulty }]
  const availableNames = [...TIER_D_ENGLISH_BOT_NAMES]
  const riseSeatPersonalities = level >= 1000 ? tierDRiseSeatPersonalitiesForLevel(level) : undefined
  for (let index = 0; index < bots; index++) {
    // The personality remains from the established AI architecture; only its
    // display identity is a fresh English Solo opponent name. Splicing makes
    // duplicate names impossible when future configs add more bot seats.
    const risePersonality = riseSeatPersonalities?.[index]
    const riseConfig = risePersonality ? TIER_D_RISE_SOLO_PERSONALITIES[risePersonality] : undefined
    const base = TIER_D_SUB_1000_BOT_ROSTER[(level + index) % TIER_D_SUB_1000_BOT_ROSTER.length]
    const nameIndex = Math.floor(random() * availableNames.length)
    const name = availableNames.splice(nameIndex, 1)[0] ?? `Opponent ${index + 1}`
    const bot: AIConfig = { ...base, id: `${base.id}_tier_d_${level}_${index + 1}`, name: riseConfig?.displayName ?? name, personality: riseConfig?.aiPersonality ?? base.personality }
    seats.push({ id: `tier-d-bot-${index + 1}`, isBot: true, bot, difficulty, risePersonality })
  }
  const aiSeats = seats.filter(seat => seat.isBot)
  const comboBotId = bots >= 2 && level >= 201 ? (aiSeats.some(seat => seat.id === lockedRules?.comboBotId) ? lockedRules!.comboBotId : aiSeats[Math.floor(random() * aiSeats.length)].id) : undefined
  const scores = Object.fromEntries(seats.map(seat => [seat.id, 0])) as Record<string, number>
  const riseSelection = tierDDuelActive(level) && !lockedRules?.missions ? selectTierDRiseSuperCombo(level, random) : undefined
  const missions = lockedRules?.missions ?? riseSelection?.missions ?? generateMissions(level, random)
  const openChallenge = tierDDuelActive(level) ? undefined : level > 1000 && lockedRules && 'openChallenge' in lockedRules ? lockedRules.openChallenge : generateOpenChallenge(level, random)
  const guidedRevealPiles: TierDGameNumber[] = lockedRules?.guidedRevealPiles ?? (level <= 20 ? [1, 2, 3] : level <= 40 ? [1, 2] : level <= 50 ? [1] : [])
  // 4 seats × 11 cards + 6 community cards is still a single standard deck (Rise Duel, level >= 1000,
  // ยังคงสมมาตร 11 ใบทุกที่นั่งเหมือนเดิม). Full System (มติลุงเยาะ 2026-12-05, แก้ไขรอบสองวันเดียวกัน
  // — ดู tierDRiseTwoMatchActive): เฉพาะ Rise Solo League ที่มี AI 1 ตัวเท่านั้นที่ลดจาก 3 เหลือ 2
  // แมตซ์/เลเวล แจกไพ่ครั้งเดียว — createTierDLevel นี้แจกเฉพาะ Match 1 เท่านั้น (Match 2 ไปทาง
  // dealTierDSoloMatch2 ด้านล่าง ไม่เรียกฟังก์ชันนี้ซ้ำ) Match 1 ให้ AI ไพ่น้อยกว่าผู้เล่น 1 ใบตั้งใจ
  // (10=3-3-4 vs ผู้เล่น 11=3-3-5) กองกลางยังคง 2-2-2 เท่าเดิมทุกกรณี · League ที่มี AI 2-3 ตัวไพ่ไม่พอ
  // แจกแมตช์ 2 แบบใหม่ ยังคงโครงสร้างเดิม 3 แมตช์/เลเวล แจกใหม่สมมาตร 11 ใบทุกที่นั่งเหมือน Duel
  // บางดีล (น้อยมาก) ไม่มีวิธีจัด G1 < G2 < G3 ได้เลยสำหรับบอท -> firstValidTierDArrangement throw
  // ทำให้ startTierDSolo พังทั้งด่าน: แจกใหม่ด้วย random ตัวเดิม (ยัง deterministic ตาม seed)
  const riseSoloMatch1 = tierDRiseTwoMatchActive(level)
  let deck: Card[] = []
  let cursor = 0
  let dealtHands: Record<string, Card[]> = {}
  let communityPiles: TierDCommunityPiles = { pile1: [], pile2: [], pile3: [] }
  let arrangements: Record<string, TierDArrangement | undefined> = {}
  for (let attempt = 1; ; attempt++) {
  deck = shuffleWith(deckCopy(), random)
  cursor = 0
  dealtHands = {}
  for (const seat of seats) {
    const handSize = riseSoloMatch1 && seat.isBot ? 10 : 11
    dealtHands[seat.id] = deck.slice(cursor, cursor + handSize)
    cursor += handSize
  }
  communityPiles = { pile1: deck.slice(cursor, cursor + 2), pile2: deck.slice(cursor + 2, cursor + 4), pile3: deck.slice(cursor + 4, cursor + 6) }
  cursor += 6
  arrangements = {}
  try {
  // Bots arrange immediately. Human cards are intentionally left uncommitted until READY.
  for (const seat of seats) if (seat.isBot) {
    // Every Mission-eligible bot evaluates the same public Missions. Difficulty
    // still controls candidate recognition; it must not remove part of the
    // public scoring objective from ordinary (non-specialist) opponents.
    const missionAware = tierDAiMissionsEnabled(level)
    const candidateFraction = seat.risePersonality ? tierDRiseCandidateFraction(level, seat.risePersonality) : tierDAiCandidateFraction(level)
    const botIndex = aiSeats.findIndex(aiSeat => aiSeat.id === seat.id)
    const searchBudget = tierDSearchBudgetForBotIndex(botIndex)
    arrangements[seat.id] = arrangeTierDBot(dealtHands[seat.id], communityPiles, seat.difficulty.skill, random, missionAware ? missions : [], seat.id === comboBotId, candidateFraction, seat.risePersonality ? { personality: seat.risePersonality, visible: { community: communityPiles } } : undefined, searchBudget)
  }
  break
  } catch (error) {
    if (attempt >= 20 || !(error instanceof Error) || !error.message.startsWith('No valid G1 < G2 < G3')) throw error
  }
  }
  const games: TierDGameState[] = [1, 2, 3].map(game => ({
    game: game as TierDGameNumber,
    hands: Object.fromEntries(seats.map(seat => [seat.id, cardsForGame(arrangements[seat.id] ?? defaultTierDArrangement(dealtHands[seat.id]), game as TierDGameNumber)])),
    communityCards: communityPiles[`pile${game}` as keyof TierDCommunityPiles], auctionCards: {}, resolved: false,
  }))
  const fouled = Object.fromEntries(seats.map(seat => [seat.id, false])) as Record<string, boolean>
  let duel: TierDDuelState | undefined
  if (tierDDuelActive(level)) {
    const roster=tierDDuelRoster(level,random)
    aiSeats.forEach((seat,index)=>{const config=roster[index];seat.bot={...config,id:`${config.id}_tier_d_${level}_${index+1}`};seat.risePersonality=config.personality==='cipher'?'cypher':config.personality==='reaper'||config.personality==='crag'?config.personality:undefined})
    const opponents=aiSeats.map(seat=>({id:seat.id,name:seat.bot!.name,emoji:seat.bot!.emoji,aiConfigId:roster[aiSeats.indexOf(seat)].id}))
    const strengths=Object.fromEntries(aiSeats.map(seat=>[seat.id,tierDInitialHandStrength(arrangements[seat.id]!,communityPiles)]))
    duel=createTierDDuelState(level,opponents,strengths,random)
  }
  const state: TierDLevelState = { tier: TIER_D, level, seats, scores, games, gameResults: [], dealtHands, arrangements, fouled, communityPiles, missions, comboBotId, openChallenge, duel, riseSuperCombo:lockedRules?.riseSuperCombo??(riseSelection?{id:riseSelection.id,difficulty:riseSelection.difficulty}:undefined), guidedRevealPiles, drawPile: deck.slice(cursor) }
  assertTierDCardConservation(state)
  return state
}

/** Physical-card invariant. Game hands/arrangements are views over these cards, not extra cards.
 * ไม่ fix จำนวนไว้ที่ 52 ตรงๆ อีกต่อไป (มติลุงเยาะ 2026-12-05 รอบสอง): Match 2 ของ Rise Solo League
 * ที่มี AI 1 ตัว มีไพ่ของ Match 1 ที่ถูกใช้ไปแล้วไม่อยู่ใน state นี้ตั้งใจ (ดู dealTierDSoloMatch2 —
 * เหลือแค่ 31 ใบ ไม่ใช่ 52) เช็คแทนว่า: ไม่เกิน 52 ใบ ไม่มีใบซ้ำ และทุกใบเป็นไพ่จริงจากสำรับมาตรฐาน
 * (กัน fabricate ไพ่ปลอมเข้ามา) — ยังจับบั๊ก index/slice พลาดได้เหมือนเดิมทุกกรณี */
export function assertTierDCardConservation(level: TierDLevelState): true {
  const physical=[...Object.values(level.dealtHands).flat(),...level.communityPiles.pile1,...level.communityPiles.pile2,...level.communityPiles.pile3,...level.drawPile]
  if(physical.length>52)throw new Error(`Tier D card conservation failed: too many physical cards (${physical.length})`)
  const identities=physical.map(cardIdentity)
  if(new Set(identities).size!==physical.length)throw new Error('Tier D card conservation failed: duplicate card identity')
  const canonical=new Map(createDeck().map(card=>[cardIdentity(card),card.value]))
  if(physical.some(card=>canonical.get(cardIdentity(card))!==card.value))throw new Error('Tier D card conservation failed: invalid physical card')
  for (const [seat, arrangement] of Object.entries(level.arrangements)) if (arrangement) {
    const cards = Object.values(arrangement).flat().map(cardIdentity).sort().join('|')
    if (cards !== level.dealtHands[seat].map(cardIdentity).sort().join('|')) throw new Error('Arrangement ownership does not match dealt hand')
  }
  return true
}

/** Full System (มติลุงเยาะ 2026-12-05): Rise Solo League ที่มี AI 1 ตัวเท่านั้น (ดู
 * tierDRiseTwoMatchActive — League AI 2-3 ตัวไพ่ไม่พอ ยังใช้ freshMatchState เดิมอยู่) Match 2 ของ Level
 * เดียวกัน — สืบทอด seats/communityPiles/comboBotId/missions/missionStreak/openChallenge/riseSuperCombo/
 * guidedRevealPiles เดิมจาก Match 1 ทั้งหมด (คืน object ใหม่ ไม่ mutate `from` เพื่อให้ prefetch ล่วงหน้า
 * ได้ปลอดภัยเหมือน freshMatchState เดิม — ดู prefetchTierDSoloNextMatch ใน tierDSoloLocalRuntime.ts)
 * แจกไพ่มือใหม่ 11 ใบ (3-3-5) เท่ากันทั้ง AI และผู้เล่น จาก drawPile ที่เหลือจาก Match 1 เท่านั้น ไม่
 * shuffle สำรับทั้งชุดใหม่ รวมไพ่ที่ใช้ตลอด Level: 6(กองกลาง)+10(AI m1)+11(ผู้เล่น m1)+11(AI m2)+
 * 11(ผู้เล่น m2)=49/52 ใบ */
export function dealTierDSoloMatch2(from: TierDLevelState, random: () => number = Math.random): TierDLevelState {
  if (!tierDRiseTwoMatchActive(from.level)) throw new Error('dealTierDSoloMatch2 ใช้ได้เฉพาะ Rise Solo League ที่มี AI 1 ตัวเท่านั้น')
  const seats = from.seats
  const aiSeats = seats.filter(seat => seat.isBot)
  const missions = from.missions
  const comboBotId = from.comboBotId
  const communityPiles = from.communityPiles
  let drawPile: Card[] = []
  let dealtHands: Record<string, Card[]> = {}
  let arrangements: Record<string, TierDArrangement | undefined> = {}
  for (let attempt = 1; ; attempt++) {
    const pool = shuffleWith(from.drawPile, random)
    if (pool.length < seats.length * 11) throw new Error('Not enough cards left in the deck for Match 2')
    let cursor = 0
    dealtHands = {}
    for (const seat of seats) { dealtHands[seat.id] = pool.slice(cursor, cursor + 11); cursor += 11 }
    drawPile = pool.slice(cursor)
    arrangements = {}
    try {
      for (const seat of seats) if (seat.isBot) {
        const missionAware = tierDAiMissionsEnabled(from.level)
        const candidateFraction = seat.risePersonality ? tierDRiseCandidateFraction(from.level, seat.risePersonality) : tierDAiCandidateFraction(from.level)
        const botIndex = aiSeats.findIndex(aiSeat => aiSeat.id === seat.id)
        const searchBudget = tierDSearchBudgetForBotIndex(botIndex)
        arrangements[seat.id] = arrangeTierDBot(dealtHands[seat.id], communityPiles, seat.difficulty.skill, random, missionAware ? missions : [], seat.id === comboBotId, candidateFraction, seat.risePersonality ? { personality: seat.risePersonality, visible: { community: communityPiles } } : undefined, searchBudget)
      }
      break
    } catch (error) {
      if (attempt >= 20 || !(error instanceof Error) || !error.message.startsWith('No valid G1 < G2 < G3')) throw error
    }
  }
  const games: TierDGameState[] = [1, 2, 3].map(game => ({
    game: game as TierDGameNumber,
    hands: Object.fromEntries(seats.map(seat => [seat.id, cardsForGame(arrangements[seat.id] ?? defaultTierDArrangement(dealtHands[seat.id]), game as TierDGameNumber)])),
    communityCards: communityPiles[`pile${game}` as keyof TierDCommunityPiles], auctionCards: {}, resolved: false,
  }))
  const scores = Object.fromEntries(seats.map(seat => [seat.id, 0])) as Record<string, number>
  const fouled = Object.fromEntries(seats.map(seat => [seat.id, false])) as Record<string, boolean>
  const state: TierDLevelState = {
    tier: TIER_D, level: from.level, seats, scores, games, gameResults: [], dealtHands, arrangements, fouled, communityPiles,
    missions, comboBotId, missionStreak: from.missionStreak, openChallenge: from.openChallenge, duel: undefined,
    riseSuperCombo: from.riseSuperCombo, guidedRevealPiles: from.guidedRevealPiles, drawPile,
  }
  // แมตช์ 2 ไม่ใช่สำรับ 52 ใบเต็มแล้ว (ไพ่ของแมตช์ 1 ถูกใช้ไปแล้ว ไม่อยู่ใน state นี้ตั้งใจ) —
  // assertTierDCardConservation เช็คกับสำรับเต็ม 52 ใบตรงๆ ใช้ไม่ได้ ต้องเช็คแทนว่าไพ่มือใหม่ + สำรับ
  // ที่เหลือ รวมกันแล้วตรงกับ drawPile ของแมตช์ 1 เป๊ะ (คนละใบไม่ซ้ำ ไม่หาย)
  const before = from.drawPile.map(cardIdentity).sort().join('|')
  const after = [...Object.values(dealtHands).flat(), ...drawPile].map(cardIdentity).sort().join('|')
  if (before !== after) throw new Error('Tier D Match 2 card conservation failed: dealt hands + draw pile must exactly match Match 1\'s remaining draw pile')
  for (const [seat, arrangement] of Object.entries(arrangements)) if (arrangement) {
    const cards = Object.values(arrangement).flat().map(cardIdentity).sort().join('|')
    if (cards !== dealtHands[seat].map(cardIdentity).sort().join('|')) throw new Error('Arrangement ownership does not match dealt hand')
  }
  return state
}

/** Exchange a chosen dealt card with one real card from the remaining deck. */
export function swapTierDHandCard(level: TierDLevelState, seatId: string, cardIndex: number): void {
  if (level.gameResults.length > 0 || level.arrangements[seatId]) throw new Error('Swap is available only before READY')
  const hand = level.dealtHands[seatId]
  if (!hand || cardIndex < 0 || cardIndex >= hand.length || level.drawPile.length === 0) throw new Error('Choose one card from your hand to swap')
  const drawn = level.drawPile.shift()!
  const replaced = hand[cardIndex]
  hand[cardIndex] = drawn
  level.drawPile.push(replaced)
  assertTierDCardConservation(level)
}

/** Return the whole 11-card hand to the draw pile and deal a fresh 11 from it (เหมือน Swap แต่ยกชุด). */
export function shuffleTierDHand(level: TierDLevelState, seatId: string, random: () => number): void {
  if (level.gameResults.length > 0 || level.arrangements[seatId]) throw new Error('Shuffle is available only before READY')
  const hand = level.dealtHands[seatId]
  if (!hand || level.drawPile.length < hand.length) throw new Error('Not enough cards left to shuffle')
  const returned = hand.splice(0, hand.length)
  const pool = shuffleWith([...level.drawPile, ...returned], random)
  level.dealtHands[seatId] = pool.slice(0, returned.length)
  level.drawPile = pool.slice(returned.length)
  assertTierDCardConservation(level)
}

/** Validate and commit the physical layout. An invalid G1 < G2 < G3 order is revealed as a foul, never rearranged. */
export function submitTierDArrangement(level: TierDLevelState, seatId: string, arrangement: TierDArrangement): void {
  const dealt = level.dealtHands[seatId]
  if (!dealt) throw new Error('Unknown Tier D seat')
  if (level.gameResults.length > 0) throw new Error('Tier D arrangement is locked after the first reveal')
  if (arrangement.pile1.length !== 3 || arrangement.pile2.length !== 3 || arrangement.pile3.length !== 5) throw new Error('Tier D piles must contain 3, 3 and 5 cards')
  const expected = dealt.map(cardIdentity).sort().join('|')
  const received = [...arrangement.pile1, ...arrangement.pile2, ...arrangement.pile3].map(cardIdentity).sort().join('|')
  if (expected !== received) throw new Error('Tier D arrangement must use each dealt card exactly once')
  level.fouled[seatId] = isSharedArrangementFoul(arrangement, level.communityPiles)
  level.arrangements[seatId] = { pile1: [...arrangement.pile1], pile2: [...arrangement.pile2], pile3: [...arrangement.pile3] }
  for (const game of level.games) game.hands[seatId] = cardsForGame(level.arrangements[seatId]!, game.game)
  assertTierDCardConservation(level)
}

/** Reuses the one authoritative deal while opening the next locked Rise Duel. */
export function resetTierDForNextDuel(level: TierDLevelState, random: () => number = Math.random): void {
  if (!level.duel || level.duel.current >= 2) throw new Error('No next Rise Duel')
  level.duel.current = (level.duel.current + 1) as 1 | 2
  level.duel.phase = 'REARRANGE'
  level.scores = Object.fromEntries(level.seats.map(seat => [seat.id, 0]))
  level.gameResults = []
  level.comboBonuses = undefined
  level.fouled = Object.fromEntries(level.seats.map(seat => [seat.id, false]))
  // A defeated opponent whose card was purchased never plays again. Its old
  // arrangement is intentionally discarded; do not synchronously solve a new
  // eleven-card arrangement for an eliminated seat during the socket action.
  level.games = ([1, 2, 3] as TierDGameNumber[]).map(game => ({
    game,
    hands: Object.fromEntries(level.seats.map(seat => [seat.id, cardsForGame(level.arrangements[seat.id] ?? defaultTierDArrangement(level.dealtHands[seat.id]), game)])),
    communityCards: level.communityPiles[`pile${game}` as keyof TierDCommunityPiles], auctionCards: {}, resolved: false,
  }))
  assertTierDCardConservation(level)
}

/** One fresh deal per G keeps every 1–4 seat game inside a standard 52-card deck. */
export function dealTierDGame(game: TierDGameNumber, seats: readonly TierDSeat[], random: () => number = Math.random): TierDGameState {
  const deck = shuffleWith(deckCopy(), random)
  const hands: Record<string, Card[]> = {}
  let cursor = 0
  for (const seat of seats) {
    hands[seat.id] = deck.slice(cursor, cursor + 5)
    cursor += 5
  }
  return { game, hands, communityCards: deck.slice(cursor, cursor + 2), auctionCards: {}, resolved: false }
}

/** Auction ownership is per G and strictly capped at one card per player. */
export function assignTierDAuctionCard(game: TierDGameState, seatId: string, card: Card): void {
  if (!(seatId in game.hands)) throw new Error('Unknown Tier D seat')
  if (game.game !== 2) throw new Error('Auction Card applies to G2 only')
  if (game.resolved) throw new Error('Cannot assign an Auction Card after resolution')
  if (game.auctionCards[seatId]) throw new Error('A Tier D player may own only one Auction Card per game')
  game.auctionCards[seatId] = card
}

export function resolveTierDGame(level: TierDLevelState, gameNumber: TierDGameNumber, options?: { doubledSeatId?: string; doubledPile?: TierDGameNumber }): TierDGameResolution {
  const game = level.games[gameNumber - 1]
  if (game.resolved) throw new Error('Tier D game already resolved')
  const duelOpponentId=level.duel?.order[level.duel.current]?.id
  const eligible = level.seats.filter(seat => !level.fouled[seat.id] && (!duelOpponentId || !seat.isBot || seat.id===duelOpponentId))
  // A Rise Duel is strictly 1v1. Defeated opponents keep their physical cards
  // for ownership conservation but no longer have an active arrangement and
  // must not be evaluated or included in a later Duel reveal.
  const evaluatedSeats = duelOpponentId ? eligible : level.seats
  const hands: Record<string, BestFiveResult> = {}
  for (const seat of evaluatedSeats) {
    hands[seat.id] = game.game === 2
      ? evaluateSoloG2BestFive(game.hands[seat.id], game.communityCards, game.auctionCards[seat.id])
      : evaluateBestFive([...game.hands[seat.id], ...game.communityCards])
  }
  const best = eligible.reduce<BestFiveResult | undefined>((current, seat) => {
    const hand = hands[seat.id]
    return !current || compareHands(hand, current) > 0 ? hand : current
  }, undefined)
  const tiedSeatIds = best ? eligible.filter(seat => compareHands(hands[seat.id], best) === 0).map(seat => seat.id) : []
  // Canon exception: a Player tie beats every AI tied for the best hand.
  // AI-only ties remain ties and award no pile.
  const human = eligible.find(seat => !seat.isBot)
  const winnerId = human && tiedSeatIds.includes(human.id) ? human.id : tiedSeatIds.length === 1 ? tiedSeatIds[0] : null
  const doubled = !!winnerId && options?.doubledSeatId === winnerId && options.doubledPile === gameNumber
  const points = winnerId ? pileWinScore(level.level, gameNumber, hands[winnerId].rank, doubled) : 0
  if (winnerId) level.scores[winnerId] += points
  const mission = level.missions.find(entry => entry.pile === gameNumber)
  const missionScores = Object.fromEntries(level.seats.map(seat => [seat.id, 0])) as Record<string, number>
  const missionPenalties = Object.fromEntries(level.seats.map(seat => [seat.id, 0])) as Record<string, number>
  if (mission) for (const seat of evaluatedSeats.filter(seat => !seat.isBot || tierDAiMissionsEnabled(level.level))) {
    const result = missionResult(mission, hands[seat.id].rank)
    missionScores[seat.id] = result.score; missionPenalties[seat.id] = result.penalty
    if (eligible.some(candidate => candidate.id === seat.id)) level.scores[seat.id] += result.score + result.penalty
  }
  game.resolved = true
  const resolution: TierDGameResolution = { game: gameNumber, points, winnerId, tiedSeatIds, hands, missionScores, missionPenalties, fouled: { ...level.fouled } }
  level.gameResults.push(resolution)
  if (gameNumber === 3 && winnerId && level.gameResults.length === 3 && level.gameResults.every(result => result.winnerId === winnerId)) {
    level.scores[winnerId] += TIER_D_TRIPLE_SWEEP_BONUS
    resolution.bonusPoints = TIER_D_TRIPLE_SWEEP_BONUS
  }
  assertTierDCardConservation(level)
  return resolution
}

/** Roll Combo/Super Combo only after G3 is committed, never on provisional reveal. */
export function commitTierDCombo(level: TierDLevelState, random: () => number = Math.random, committedThrough = 3): Record<string, number> {
  if (committedThrough === 3 && level.gameResults.length !== 3) throw new Error('Commit all three piles before Combo resolution')
  if (level.comboBonuses) return level.comboBonuses
  const bonuses = Object.fromEntries(level.seats.map(seat => [seat.id, 0])) as Record<string, number>
  if (level.missions.length < 2 || level.missions.some(mission => mission.pile > committedThrough || !level.gameResults.some(result => result.game === mission.pile))) return bonuses
  const duelOpponentId=level.duel?.order[level.duel.current]?.id
  const comboSeats=duelOpponentId?level.seats.filter(seat=>!seat.isBot||seat.id===duelOpponentId):level.seats
  for (const seat of comboSeats) {
    if (level.fouled[seat.id]) { if(!seat.isBot){level.missionStreak=0;level.missionStreakBonusAward=0} continue }
    if (seat.isBot && !tierDAiMissionsEnabled(level.level)) continue
    const complete = level.missions.map(missionEntry => {
      const result = level.gameResults.find(gameResult => gameResult.game === missionEntry.pile)!
      return missionResult(missionEntry, result.hands[seat.id].rank).complete
    })
    const bonus = comboBonus(level.missions, complete, random)
    bonuses[seat.id] = bonus
    level.scores[seat.id] += bonus
    if(!seat.isBot){const streak=missionStreakBonus(complete,level.missionStreak);level.missionStreak=streak.streak;level.missionStreakBonusAward=streak.bonus;level.scores[seat.id]+=streak.bonus}
  }
  level.comboBonuses = bonuses
  return bonuses
}

/** Combo labels for seats actually evaluated in this Match/Duel. Eliminated
 * Rise opponents intentionally have no hand rows in later Duel results. */
export function tierDComboKinds(level: TierDLevelState): Record<string, 'COMBO' | 'SUPER_COMBO' | undefined> {
  return Object.fromEntries(level.seats.map(seat => [seat.id, comboKind(level.missions.map(mission => {
    const game = level.gameResults.find(result => result.game === mission.pile)
    const hand = game?.hands[seat.id]
    return !!game && !!hand && !game.fouled?.[seat.id] && missionResult(mission, hand.rank).complete
  }))]))
}

/** Undo cancels the current provisional result without generating reverse VFX. */
export function rollbackTierDGame(level: TierDLevelState, gameNumber: TierDGameNumber, scoreSnapshot: Record<string, number>): void {
  const latest = level.gameResults[level.gameResults.length - 1]
  if (!latest || latest.game !== gameNumber) throw new Error('Only the current provisional pile can be undone')
  level.scores = { ...scoreSnapshot }
  level.gameResults.pop()
  level.games[gameNumber - 1].resolved = false
  assertTierDCardConservation(level)
}

/** Resubmit after Undo while preserving every already committed earlier pile. */
export function submitTierDUndoArrangement(level: TierDLevelState, seatId: string, arrangement: TierDArrangement, unlockedFrom: TierDGameNumber): void {
  const previous = level.arrangements[seatId]
  if (!previous) throw new Error('No arrangement is available to Undo')
  for (let pile = 1 as TierDGameNumber; pile < unlockedFrom; pile = (pile + 1) as TierDGameNumber) {
    const key = `pile${pile}` as keyof TierDArrangement
    if (previous[key].map(cardIdentity).join('|') !== arrangement[key].map(cardIdentity).join('|')) throw new Error(`G${pile} is already committed`)
  }
  const committedResults = level.gameResults
  level.gameResults = []
  try { submitTierDArrangement(level, seatId, arrangement) }
  finally { level.gameResults = committedResults }
}

export function resolveTierDLevel(level: TierDLevelState, humanId: string): TierDLevelResolution {
  if (level.games.some(game => !game.resolved)) throw new Error('Resolve all Tier D games before resolving the level')
  const topScore = Math.max(...Object.values(level.scores))
  const tiedSeatIds = level.seats.filter(seat => level.scores[seat.id] === topScore).map(seat => seat.id)
  const winnerId = tiedSeatIds.includes(humanId) ? humanId : tiedSeatIds.length === 1 ? tiedSeatIds[0] : null
  return { gameResults: [...level.gameResults], scores: { ...level.scores }, winnerId, tiedSeatIds, playerWon: tiedSeatIds.includes(humanId) }
}

/** Open Challenge is a Level-pass gate: every Open Match must be swept. */
export function openChallengeMatchPassed(level: TierDLevelState, humanId: string): boolean {
  return level.level <= 1000 || !level.openChallenge || level.gameResults.length === 3 && level.gameResults.every(result => result.winnerId === humanId)
}

export type TierDProgress = { level: number; currentWinStreak: number; bestWinStreak: number }

/** Bronze คือลีกสอนเล่น (level < 51) — ชนะแล้วไม่ได้ streak credit ทั้ง tierDSolo.currentWinStreak
 * (ด้านล่าง) และ soloProgress.streak ที่ใช้ร่วมกับ Stack (clearSoloLevel ใน playerStore.ts) —
 * export เป็น constant เดียวให้ทั้งสองที่ import ใช้ กันค่าตัวเลขเพี้ยนไปคนละทางถ้ามีการปรับทีหลัง */
export const TIER_D_BRONZE_MAX_LEVEL = 51

/** Pure, item-agnostic progression. A win advances exactly one level; a loss never does. */
export function applyTierDLevelOutcome(progress: TierDProgress, won: boolean): TierDProgress {
  if (!Number.isInteger(progress.level) || progress.level < 1) throw new Error('Tier D level must be a positive integer')
  // Bronze is the guided teaching league: its visible AI cards must not earn streak credit.
  if (progress.level < TIER_D_BRONZE_MAX_LEVEL) return { level: won ? progress.level + 1 : progress.level, currentWinStreak: 0, bestWinStreak: progress.bestWinStreak }
  if (won) {
    const currentWinStreak = progress.currentWinStreak + 1
    return { level: progress.level + 1, currentWinStreak, bestWinStreak: Math.max(progress.bestWinStreak, currentWinStreak) }
  }
  return { ...progress, currentWinStreak: 0 }
}

function assertLevel(level: number): void {
  if (!Number.isInteger(level) || level < 1) throw new Error('Tier D level must be a positive integer')
}
function deckCopy(): Card[] { return createDeck() }
function cardIdentity(card: Card) { return `${card.rank}-${card.suit}` }
export function defaultTierDArrangement(cards: Card[]): TierDArrangement {
  return { pile1: cards.slice(0, 3), pile2: cards.slice(3, 6), pile3: cards.slice(6, 11) }
}
function evaluatePile(arrangement: TierDArrangement, community: TierDCommunityPiles, game: TierDGameNumber): BestFiveResult {
  return evaluateSharedPile(arrangement, community, game)
}

/** Random traversal stops at the first legal layout, without scoring/optimizing it. */
export function automaticTierDArrangement(cards: Card[], community: TierDCommunityPiles, random: () => number = Math.random): TierDArrangement {
  return firstValidTierDArrangement(shuffleWith([...cards], random), community)
}

/**
 * Tier D AI sees its own 11 cards plus the three public community piles only.
 * It enumerates legal G1/G2/G3 layouts, then skill chooses how near the best
 * scoring legal plan it can reliably recognise. This changes decision quality,
 * never card dealing, hidden information, or the core ordering rule.
 */
export function arrangeTierDBot(cards: Card[], community: TierDCommunityPiles, skill: number, random: () => number = Math.random, missions: readonly Mission[] = [], comboFocus = false, candidateFraction = .90, rise?: { personality: TierDRiseSoloPersonality; visible: TierDRiseVisibleContext }, maxEvaluations = TIER_D_BOSS_SEARCH_BUDGET): TierDArrangement {
  type Candidate = { arrangement: TierDArrangement; total: number; hands: BestFiveResult[] }
  const candidates: Candidate[] = []
  let evaluated = 0
  forEachCombination(cards, 3, pile1 => {
    const afterP1 = withoutCards(cards, pile1)
    const completed = forEachCombination(afterP1, 3, pile2 => {
      if (evaluated++ >= maxEvaluations) return false
      const pile3 = withoutCards(afterP1, pile2)
      const arrangement = { pile1, pile2, pile3 }
      // Use the same authoritative pile evaluator as foul detection and reveal.
      // Keeping arrangement search on this path prevents a future G2 rule change
      // (for example an eligible Auction card) from creating a layout that looks
      // legal to the bot but reveals as G1 >= G2 or G2 >= G3.
      const h1 = evaluatePile(arrangement, community, 1)
      const h2 = evaluatePile(arrangement, community, 2)
      const h3 = evaluatePile(arrangement, community, 3)
      if (compareHands(h1, h2) >= 0 || compareHands(h2, h3) >= 0) return
      const hands = [h1,h2,h3]
      candidates.push({ arrangement, hands, total: tierDBotHandsUtility(hands, skill, missions, comboFocus, rise) })
    })
    if (!completed) return false
  })
  // A small search budget can expire before encountering a legal layout. Never
  // leak the raw 3/3/5 deal-order split: it has no G1 < G2 < G3 guarantee and
  // was the source of AI revealing a stronger G1 than G2. Correctness takes
  // priority over strategy quality, so fall back to the first verified layout.
  if (!candidates.length) return firstValidTierDArrangement(cards, community)
  candidates.sort((a, b) => b.total - a.total)
  const boundedFraction = Math.min(1, Math.max(.01, candidateFraction))
  const window = Math.max(1, Math.ceil(candidates.length * boundedFraction))
  // Rise/Four Gods use the fully scored best legal plan. Personality remains
  // encoded in utility weights; randomness must not discard an obvious made hand.
  const selected = rise ? candidates[0] : candidates[Math.min(window - 1, Math.floor(random() * window))]
  if (rise && process.env.NODE_ENV === 'development') {
    const ranks = selected.hands.map(hand => hand.rank).join('/')
    console.debug(`[TIER_D_RISE_AI] personality=${rise.personality} reason=${riseDecisionReason(rise.personality, selected.hands, missions)} ranks=${ranks} pool=${window}/${candidates.length}`)
  }
  return selected.arrangement
}

/** Score only information legally available to the AI when it locks its layout. */
export function tierDBotArrangementUtility(arrangement: TierDArrangement, community: TierDCommunityPiles, skill: number, missions: readonly Mission[] = [], comboFocus = false): number {
  const hands=([1,2,3] as TierDGameNumber[]).map(game=>evaluatePile(arrangement,community,game))
  return tierDBotHandsUtility(hands,skill,missions,comboFocus)
}

function tierDBotHandsUtility(hands: BestFiveResult[], skill: number, missions: readonly Mission[], comboFocus = false, rise?: { personality: TierDRiseSoloPersonality; visible: TierDRiseVisibleContext }): number {
  const base=[TIER_D_GAME_POINTS[1],TIER_D_GAME_POINTS[2],TIER_D_GAME_POINTS[3]]
  const normalized = hands.map(hand => hand.rankIndex + 1 + (hand.score % 100000000000) / 100000000000)
  let strength=hands.reduce((sum,hand,index)=>sum+base[index]*normalized[index],0)
  if (rise) {
    const config = TIER_D_RISE_SOLO_PERSONALITIES[rise.personality]
    const weights = tierDRiseVisiblePileWeights(rise.personality, rise.visible)
    strength = normalized.reduce((sum, value, index) => sum + base[index] * weights[index] * value, 0)
    const weakest = Math.min(...normalized), strongest = Math.max(...normalized)
    strength += config.ceilingWeight * normalized[2] * normalized[2]
      + config.weakPileWeight * weakest
      - config.balanceWeight * (strongest - weakest)
  }
  if(missions.length===0)return strength
  const outcomes=missions.map(mission=>missionResult(mission,hands[mission.pile-1].rank))
  const missionValue=outcomes.reduce((sum,result)=>sum+result.score+result.penalty,0)
  const allComplete=outcomes.every(result=>result.complete)
  const comboExpected=allComplete?(missions.length===2?6:missions.length===3?12.5:0):0
  // All difficulty bands combine public Mission points and Combo/Super Combo
  // with hand strength. Lower bands remain forgiving through their much wider
  // candidate window and a smaller strategy weight, not by ignoring a visible
  // scoring rule. The specialist retains a stronger preference without seeing
  // any opponent cards or undealt cards.
  const normalWeight=.25+Math.min(5,Math.max(1,skill))*.10
  const strategyWeight=(comboFocus?1.5:normalWeight)*(rise ? TIER_D_RISE_SOLO_PERSONALITIES[rise.personality].comboWeight : 1)
  return strength+strategyWeight*(missionValue+comboExpected)
}

function riseDecisionReason(personality: TierDRiseSoloPersonality, hands: BestFiveResult[], missions: readonly Mission[]): string {
  if (personality === 'reaper') return missions.length ? 'G3 ceiling and combo upside' : 'G3 ceiling'
  if (personality === 'crag') return 'weak-pile protection and balance'
  const strongest = hands.reduce((best, hand, index) => hand.rankIndex > hands[best].rankIndex ? index : best, 0)
  return `visible-board adaptation toward G${strongest + 1}`
}

/** Timeout fallback: first legal layout in deal order, with no score objective. */
export function firstValidTierDArrangement(cards: Card[], community: TierDCommunityPiles): TierDArrangement {
  let found: TierDArrangement | undefined
  forEachCombination(cards, 3, pile1 => {
    if (found) return
    const afterP1 = withoutCards(cards, pile1)
    forEachCombination(afterP1, 3, pile2 => {
      if (found) return
      const pile3 = withoutCards(afterP1, pile2)
      const candidate = { pile1, pile2, pile3 }
      const h1 = evaluatePile(candidate, community, 1)
      const h2 = evaluatePile(candidate, community, 2)
      const h3 = evaluatePile(candidate, community, 3)
      if (compareHands(h1, h2) < 0 && compareHands(h2, h3) < 0) found = candidate
    })
  })
  if (!found) throw new Error('No valid G1 < G2 < G3 arrangement exists for this deal')
  return found
}

/**
 * Inventory Auto Sort's canonical selector.  It shares Tier D's existing
 * Best-5/7 evaluator and legal G1 < G2 < G3 rule; it never scores a match or
 * presses Reveal.  `undefined` means no legal rearrangement can be made.
 */
export function strongestTierDArrangement(cards: Card[], community: TierDCommunityPiles): TierDArrangement | undefined {
  let strongest: TierDArrangement | undefined
  let strongestValue = -Infinity
  forEachCombination(cards, 3, pile1 => {
    const afterP1 = withoutCards(cards, pile1)
    forEachCombination(afterP1, 3, pile2 => {
      const pile3 = withoutCards(afterP1, pile2)
      const candidate = { pile1, pile2, pile3 }
      const hands = ([1, 2, 3] as TierDGameNumber[]).map(game => evaluatePile(candidate, community, game))
      if (compareHands(hands[0], hands[1]) >= 0 || compareHands(hands[1], hands[2]) >= 0) return
      // Preserve the normal pile-value emphasis while using the evaluator's
      // full tie-breaking score to select a deterministic strongest legal plan.
      const value = hands.reduce((total, hand, index) => total + TIER_D_GAME_POINTS[index + 1 as TierDGameNumber] * (hand.rankIndex * 1_000_000_000_000 + hand.score), 0)
      if (value > strongestValue) { strongest = candidate; strongestValue = value }
    })
  })
  return strongest
}

function forEachCombination(cards: readonly Card[], size: number, visit: (selection: Card[]) => boolean | void): boolean {
  const choose = (start: number, selected: Card[]): boolean => {
    if (selected.length === size) return visit(selected) !== false
    for (let index = start; index <= cards.length - (size - selected.length); index++) {
      if (!choose(index + 1, [...selected, cards[index]])) return false
    }
    return true
  }
  return choose(0, [])
}
function withoutCards(source: readonly Card[], removed: readonly Card[]): Card[] {
  const identities = new Set(removed.map(cardIdentity))
  return source.filter(card => !identities.has(cardIdentity(card)))
}
function cardsForGame(arrangement: TierDArrangement, game: TierDGameNumber): Card[] {
  return game === 1 ? arrangement.pile1 : game === 2 ? arrangement.pile2 : arrangement.pile3
}
export function shuffleWith(deck: Card[], random: () => number): Card[] {
  const shuffled = [...deck]
  for (let i = shuffled.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]] }
  return shuffled
}
