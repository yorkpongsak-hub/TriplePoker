// index.ts
// Barrel export — พื้นผิวสาธารณะของ Stack engine เทียบเท่า export surface ของ Stack module ต้นฉบับ
// ใน docs/reference/stack_prototype.html (ชื่อเดิม → ชื่อที่นี่: LAYOUTS, bestScoreWild=R, handRank=Z,
// scorePile=L0, getLevel=w0, getDailyLevel=T0, isRandomLevel=m0, jokersForLevel=X, setsForLevel=k0,
// createPlayerSalt=M0, dailyDateKey=l0)

export { hashSeed, rng } from './rng'

export type { StackCard, StackDeckLetter, StackCardDeck } from './cards'
export { isJoker, faceKey, label, makeJoker, buildDeck, RANK_LABEL } from './cards'

export type { StackSlot, StackLayout } from './layout'
export { LAYOUTS, coverMap, freeChecker } from './layout'

export type { StackPileResult } from './scoring'
export { bestOfFive, bestScoreWild, categoryOf, handRank, scorePile } from './scoring'

export type { StackPile, StackPileSet, StackBoardResult } from './generator'
export { generateBoard, findDuplicateCardIndices } from './generator'

export { quickSolve } from './quickSolve'

export type { LevelDef } from './levelData'
export { LEVELS } from './levelData'

export type { EndlessTierMeta, TierWinrateRow } from './endlessTiers'
export { ENDLESS_TIERS, ENDLESS_TIER_WINRATE } from './endlessTiers'

export { targetWinRate, endlessTierForLevel, layoutFor } from './curve'

export {
  getLevel,
  getDailyLevel,
  isRandomLevel,
  jokersForLevel,
  setsForLevel,
  createPlayerSalt,
  dailyDateKey,
} from './levelSource'

export type {
  StackGameState, StackPlayedCard, StackHistEntry, StackClearLevelResult,
  StackPendingWin, StackAfterPlaceResult, StackWinCommitResult,
  StackTapResult, StackUseJokerResult, StackHintResult,
} from './stackRuntime'
export {
  UX, UY, HAND_RANK_LABELS, rankName, hiddenRatio,
  getCachedLevel, clearStackLevelCache, createStackGame,
  isFree, isCovTop, lockedB, isFaceDown, comm, ai, pileCards, dupAOn,
  usableExists, tapCard, useJoker, undo, shuffleBoard, hint,
  commitWin, applyPurge,
} from './stackRuntime'
