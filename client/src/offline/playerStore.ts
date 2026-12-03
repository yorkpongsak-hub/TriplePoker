// playerStore.ts
// Local-first player state สำหรับ Offline Pivot (Phase 2 / Step 1 — Foundation)
// Pattern เดียวกับ client/src/launch/store.ts: Zustand + persist ผ่าน AsyncStorage
//
// ยังไม่ต่อเข้ากับหน้าเกมใดๆ ในขั้นนี้ (ตาม Phase 2 Step 1 scope) — ไฟล์นี้เป็นแค่ foundation
//
// กฎสำคัญของ hydration (ตามที่ลุงเยาะสั่ง):
//   - 'new'   = ไม่เคยมีข้อมูลใน AsyncStorage เลย (เครื่องใหม่/ลงแอปครั้งแรกจริงๆ) → เริ่มค่า default แล้วเขียนลงทันที
//   - 'ok'    = อ่านข้อมูลเดิมสำเร็จ (หรือ migrate schemaVersion เก่าสำเร็จแล้ว)
//   - 'error' = อ่านไม่ได้ หรือ parse/shape ไม่ตรง → ห้าม fallback เป็นค่า default และห้ามเขียนทับของเดิมเด็ดขาด
//               (ผู้เล่นอาจมีข้อมูลจริงอยู่ข้างในที่ยังกู้ได้ด้วยมือ) — หน้าจอ error เป็นงานขั้นถัดไป ที่นี่แค่ expose status

import AsyncStorage from '@react-native-async-storage/async-storage'
import { create } from 'zustand'
import { persist, type PersistStorage, type StorageValue } from 'zustand/middleware'
import { getTierFromToken, type TierKey } from '../config/tierConfig'
import { createPlayerSalt } from './puzzle'
import { TIER_D_BRONZE_MAX_LEVEL } from './engine/tierDSolo'

export const CURRENT_SCHEMA_VERSION = 4
const STORAGE_KEY = 'triplepoker.player.v1'

export type HydrationStatus = 'new' | 'ok' | 'error'

export type StreakState = {
  streakCount: number
  bestStreakCount: number
  lastPlayedDate: string | null // YYYY-MM-DD เวลาเครื่อง (local) ไม่ใช่ Bangkok-anchor แบบ server เดิม
  claimedMilestone: number // milestone (วัน) ล่าสุดที่เคลมรางวัลไปแล้ว เช่น 3/5/7
}

export type DailyPs = {
  date: string // YYYY-MM-DD เวลาเครื่อง — วันที่ค่า value นี้นับอยู่
  value: number
}

export type AdState = {
  handsSinceInstall: number // รวมทั้งหมดตั้งแต่ลงแอป ใช้กับเงื่อนไข "3 hands แรกไม่มีโฆษณา"
  lastInterstitialAt: number | null // epoch ms (เวลาเครื่อง) ครั้งล่าสุดที่โชว์ interstitial
}

// ต้องตรงกับ ItemKey ใน client/app/game/tier-d/index.tsx เป๊ะ (ขั้นถัดไปจะเปลี่ยนมา import จากที่นี่แทน)
export type TierDItemKey = 'shuffle' | 'swap' | 'double_pile' | 'freeze' | 'auto_sort' | 'undo'

export type TierDSoloState = {
  level: number // level สูงสุดที่ไต่ถึง (ceiling model เดียวกับ tokens — ไม่มีทางลดลง)
  items: Record<TierDItemKey, number>
  bestMatchTimeMs: number | null
  currentWinStreak: number // จำนวน level ที่ชนะติดกันล่าสุด (คนละอย่างกับ StreakState ที่นับวันเล่นต่อเนื่อง)
  bestWinStreak: number
  bestMatchScore: number
  milestonesClaimed: number[] // level ที่เคยแจก token milestone ไปแล้ว (เช่น 250, 500) กันแจกซ้ำ
}

// Stack ใช้ level เดียวกับ Rise ("the single shared level" เก็บที่ tierDSolo.level ตัวเดียว ดู
// SoloProgressState) — ไฟล์นี้เก็บแค่สถิติต่อเลเวลของ Stack เอง (ดาว/คะแนน/เวลา) ไม่มี "level สูงสุด" ซ้ำ
export type StackLevelProgress = {
  stars: number // 1-3 (ไม่ใช้ assist = 3 ดาวได้; assist cap ไว้ที่ 2 ดาวตาม spec — ดู stackRuntime.ts's clearLevel()/undo())
  bestScore: number
  bestTimeMs: number | null
}

export type StackSoloState = {
  levels: Record<number, StackLevelProgress>
  dailyBest: Record<string, { score: number; timeMs: number }> // key = YYYY-MM-DD (Bangkok, ตรงกับ dailyDateKey() ของ puzzle engine)
  playerSalt: string // สร้างครั้งเดียวตอน schema migrate เข้า v4 ผ่าน createPlayerSalt() ของ puzzle engine
}

export type SoloMode = 'D' | 'S' // D=Rise (Tier D Solo), S=Stack

// Progress ที่ใช้ร่วมกันข้าม Rise/Stack บน level เดียวกัน (tierDSolo.level) — คนละตัวกับ
// tierDSolo.currentWinStreak/bestWinStreak ที่เป็นสถิติเฉพาะของ Rise เอง (ส่งขึ้น GPGS leaderboard)
export type SoloProgressState = {
  streak: number // เคลียร์ติดกันกี่เลเวล ไม่ว่าจะสลับโหมดไหนก็ตาม — แพ้โหมดไหนก็รีเซ็ตเป็น 0
  bestStreak: number
  clearedBy: Record<number, SoloMode> // level -> โหมดที่ใช้เคลียร์ด่านนั้นสำเร็จครั้งแรก (เขียนครั้งเดียว ไม่ทับ)
  milestonesClaimed: number[] // level ที่หาร 10 ลงตัวที่เคยแจก milestone ไปแล้ว (คนละชุดกับ tierDSolo.milestonesClaimed ที่เป็น token 250/500 ของ Rise เอง)
}

export type PlayerProfile = {
  schemaVersion: number
  displayName: string | null
  avatarId: string | null
  tokens: number
  careerPs: number
  dailyPs: DailyPs
  streak: StreakState
  handsPlayed: number
  ad: AdState
  tierDSolo: TierDSoloState
  stackSolo: StackSoloState
  soloProgress: SoloProgressState
}

export const TIER_D_ITEM_KEYS: readonly TierDItemKey[] = ['shuffle', 'swap', 'double_pile', 'freeze', 'auto_sort', 'undo']

function createDefaultTierDSoloState(): TierDSoloState {
  return {
    level: 1,
    items: { shuffle: 0, swap: 0, double_pile: 0, freeze: 0, auto_sort: 0, undo: 0 },
    bestMatchTimeMs: null,
    currentWinStreak: 0,
    bestWinStreak: 0,
    bestMatchScore: 0,
    milestonesClaimed: [],
  }
}

function createDefaultStackSoloState(): StackSoloState {
  return { levels: {}, dailyBest: {}, playerSalt: createPlayerSalt() }
}

function createDefaultSoloProgressState(): SoloProgressState {
  return { streak: 0, bestStreak: 0, clearedBy: {}, milestonesClaimed: [] }
}

// ─── Pure helpers (เทสตรงๆ ได้โดยไม่ต้องยุ่งกับ Zustand/AsyncStorage) ──────────────────────

// ใช้ local date component (getFullYear/getMonth/getDate) ไม่ใช่ toISOString()/Date.parse()
// เพราะสองตัวนั้นตีความเป็น UTC ได้วันที่เพี้ยนไปจากที่ผู้เล่นเห็นบนเครื่องจริง
export function todayLocalDateString(d: Date = new Date()): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function parseLocalDateString(s: string): Date {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}

function diffDaysLocal(fromDate: string, toDate: string): number {
  const ms = parseLocalDateString(toDate).getTime() - parseLocalDateString(fromDate).getTime()
  return Math.round(ms / 86_400_000)
}

export function createDefaultProfile(today: string = todayLocalDateString()): PlayerProfile {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    displayName: null,
    avatarId: null,
    tokens: 0,
    careerPs: 0,
    dailyPs: { date: today, value: 0 },
    streak: { streakCount: 0, bestStreakCount: 0, lastPlayedDate: null, claimedMilestone: 0 },
    handsPlayed: 0,
    ad: { handsSinceInstall: 0, lastInterstitialAt: null },
    tierDSolo: createDefaultTierDSoloState(),
    stackSolo: createDefaultStackSoloState(),
    soloProgress: createDefaultSoloProgressState(),
  }
}

// อัปเดต streak ตอนเล่นจบมือ (เรียกวันละครั้งพอ ไม่ว่าจะเล่นกี่มือ) — เทียบ "เมื่อวาน" แบบ local date
export function computeStreakOnPlay(prev: StreakState, today: string = todayLocalDateString()): StreakState {
  if (prev.lastPlayedDate === today) return prev // เล่นไปแล้ววันนี้ ไม่นับซ้ำ
  const gap = prev.lastPlayedDate ? diffDaysLocal(prev.lastPlayedDate, today) : null
  const nextCount = gap === 1 ? prev.streakCount + 1 : 1 // ต่อเนื่องจากเมื่อวาน หรือเริ่มใหม่
  return {
    streakCount: nextCount,
    bestStreakCount: Math.max(prev.bestStreakCount, nextCount),
    lastPlayedDate: today,
    claimedMilestone: prev.claimedMilestone,
  }
}

// รวม PS วันนี้ — ถ้าข้ามวันแล้วให้เริ่มนับ dailyPs ใหม่ (ของเก่าควรถูกส่งขึ้น GPGS ไปแล้วก่อนข้ามวัน — งานขั้นถัดไป)
export function rollDailyPs(prev: DailyPs, amount: number, today: string = todayLocalDateString()): DailyPs {
  if (prev.date === today) return { date: today, value: prev.value + amount }
  return { date: today, value: amount }
}

type PersistedShape = { profile: PlayerProfile }

function isPlainObject(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x)
}

// เช็คแค่ "เปลือก" ของ StorageValue<T> ({state, version}) — ไม่เช็คลึกถึง field ข้างในของ profile
// ที่นี่ เพราะ schemaVersion เก่ากว่าปัจจุบันมี shape ต่างกันได้ตามธรรมชาติ ปล่อยให้ migrate() จัดการต่อ
function looksLikeStorageEnvelope(x: unknown): x is StorageValue<PersistedShape> {
  return isPlainObject(x) && 'state' in x && 'version' in x && typeof x.version === 'number'
}

// เช็ค shape ของ PlayerProfile แบบเข้มเฉพาะตอน schemaVersion ตรงกับปัจจุบันเป๊ะ (กันข้อมูล corrupt
// ที่ version เลขตรงแต่ field เพี้ยนจากบั๊ก/แก้ไฟล์มือ) — เวอร์ชันเก่ากว่าข้าม เพราะ migrateProfile จะคุมเอง
function isValidCurrentProfile(x: unknown): x is PlayerProfile {
  if (!isPlainObject(x)) return false
  if (x.schemaVersion !== CURRENT_SCHEMA_VERSION) return false
  if (typeof x.tokens !== 'number' || typeof x.careerPs !== 'number' || typeof x.handsPlayed !== 'number') return false
  if (!isPlainObject(x.dailyPs) || typeof x.dailyPs.date !== 'string' || typeof x.dailyPs.value !== 'number') return false
  if (!isPlainObject(x.streak)) return false
  if (!isPlainObject(x.ad)) return false
  if (!isPlainObject(x.tierDSolo) || typeof x.tierDSolo.level !== 'number' || !isPlainObject(x.tierDSolo.items) || !Array.isArray(x.tierDSolo.milestonesClaimed)) return false
  if (!isPlainObject(x.stackSolo) || !isPlainObject(x.stackSolo.levels) || !isPlainObject(x.stackSolo.dailyBest) || typeof x.stackSolo.playerSalt !== 'string') return false
  if (!isPlainObject(x.soloProgress) || typeof x.soloProgress.streak !== 'number' || typeof x.soloProgress.bestStreak !== 'number' || !isPlainObject(x.soloProgress.clearedBy) || !Array.isArray(x.soloProgress.milestonesClaimed)) return false
  return true
}

export class PlayerDataCorruptError extends Error {
  constructor(reason: string) {
    super(`PLAYER_DATA_CORRUPT: ${reason}`)
    this.name = 'PlayerDataCorruptError'
  }
}

// migrate ข้อมูลเก่าแบบไล่ทีละขั้น (v0→v1→v2→...) แทนที่จะรวมเป็นฟังก์ชันเดียว — แต่ละขั้นรับผิดชอบ
// แค่ delta ของตัวเอง ใช้ typeof guard ทุก field ไม่ throw แม้ shape เก่าจะขาดบาง field ไป
// เพิ่มขั้นใหม่ทุกครั้งที่ขยับ CURRENT_SCHEMA_VERSION ในอนาคต ห้ามลบขั้นเก่าทิ้ง

// v0 (ไม่มี schemaVersion เลย) → v1: ยังไม่เคยมี dailyPs/streak จริงจึงรีเซ็ตเป็น default ได้ปลอดภัย
function migrateV0ToV1(persisted: unknown) {
  const old = isPlainObject(persisted) ? persisted : {}
  return {
    schemaVersion: 1,
    displayName: typeof old.displayName === 'string' ? old.displayName : null,
    avatarId: typeof old.avatarId === 'string' ? old.avatarId : null,
    tokens: typeof old.tokens === 'number' ? old.tokens : 0,
    careerPs: typeof old.careerPs === 'number' ? old.careerPs : 0,
    dailyPs: { date: todayLocalDateString(), value: 0 },
    streak: { streakCount: 0, bestStreakCount: 0, lastPlayedDate: null, claimedMilestone: 0 },
    handsPlayed: typeof old.handsPlayed === 'number' ? old.handsPlayed : 0,
    ad: { handsSinceInstall: 0, lastInterstitialAt: null },
  }
}

// v1 → v2: เพิ่ม tierDSolo เป็น field ใหม่ล้วนๆ ของเดิม (dailyPs/streak/ad ของจริงจาก v1) ต้องรักษาไว้ ไม่ใช่รีเซ็ต
function migrateV1ToV2(persisted: unknown): Omit<PlayerProfile, 'stackSolo' | 'soloProgress'> {
  const old = isPlainObject(persisted) ? persisted : {}
  const dailyPsOld = isPlainObject(old.dailyPs) ? old.dailyPs : undefined
  const streakOld = isPlainObject(old.streak) ? old.streak : undefined
  const adOld = isPlainObject(old.ad) ? old.ad : undefined
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    displayName: typeof old.displayName === 'string' ? old.displayName : null,
    avatarId: typeof old.avatarId === 'string' ? old.avatarId : null,
    tokens: typeof old.tokens === 'number' ? old.tokens : 0,
    careerPs: typeof old.careerPs === 'number' ? old.careerPs : 0,
    dailyPs: dailyPsOld && typeof dailyPsOld.date === 'string' && typeof dailyPsOld.value === 'number'
      ? { date: dailyPsOld.date, value: dailyPsOld.value } : { date: todayLocalDateString(), value: 0 },
    streak: {
      streakCount: typeof streakOld?.streakCount === 'number' ? streakOld.streakCount : 0,
      bestStreakCount: typeof streakOld?.bestStreakCount === 'number' ? streakOld.bestStreakCount : 0,
      lastPlayedDate: typeof streakOld?.lastPlayedDate === 'string' ? streakOld.lastPlayedDate : null,
      claimedMilestone: typeof streakOld?.claimedMilestone === 'number' ? streakOld.claimedMilestone : 0,
    },
    handsPlayed: typeof old.handsPlayed === 'number' ? old.handsPlayed : 0,
    ad: {
      handsSinceInstall: typeof adOld?.handsSinceInstall === 'number' ? adOld.handsSinceInstall : 0,
      lastInterstitialAt: typeof adOld?.lastInterstitialAt === 'number' ? adOld.lastInterstitialAt : null,
    },
    tierDSolo: createDefaultTierDSoloState(), // v1 ไม่เคยมี field นี้มาก่อนแน่ๆ ไม่มีอะไรให้กู้
  }
}

// v2 → v3: เพิ่ม stackSolo เป็น field ใหม่ล้วนๆ — ของเดิมทุก field จาก v2 (รวม tierDSolo) ต้องรักษาไว้
// (รูปร่าง stackSolo ของ v3 นี้เป็น WIP แบบ run-based เดิม — v4 ด้านล่างจะทิ้งมันไปทั้งหมด)
function migrateV2ToV3(persisted: unknown): Omit<PlayerProfile, 'stackSolo' | 'soloProgress'> & { stackSolo?: unknown } {
  const old = isPlainObject(persisted) ? (persisted as Omit<PlayerProfile, 'stackSolo' | 'soloProgress'>) : ({} as Partial<Omit<PlayerProfile, 'stackSolo' | 'soloProgress'>>)
  return {
    schemaVersion: 3,
    displayName: old.displayName ?? null,
    avatarId: old.avatarId ?? null,
    tokens: typeof old.tokens === 'number' ? old.tokens : 0,
    careerPs: typeof old.careerPs === 'number' ? old.careerPs : 0,
    dailyPs: old.dailyPs ?? { date: todayLocalDateString(), value: 0 },
    streak: old.streak ?? { streakCount: 0, bestStreakCount: 0, lastPlayedDate: null, claimedMilestone: 0 },
    handsPlayed: typeof old.handsPlayed === 'number' ? old.handsPlayed : 0,
    ad: old.ad ?? { handsSinceInstall: 0, lastInterstitialAt: null },
    tierDSolo: old.tierDSolo ?? createDefaultTierDSoloState(),
    // v2 ไม่เคยมี field นี้มาก่อนแน่ๆ ไม่มีอะไรให้กู้ — ปล่อยเป็น undefined ให้ v4 เห็นว่าไม่มีของเดิมด้วย
  }
}

// v3 → v4 (มติลุงเยาะ 2026-12-03): stackSolo ของ v3 เป็น WIP score-attack เดิม (bestScore/bestTimeMs/
// runsCompleted) ที่ถูกยกเลิกไปแล้ว ไม่มีอะไรให้กู้ — ทิ้งทั้งหมด สร้างรูปร่างใหม่ per-level ว่างๆ พร้อม
// playerSalt ใหม่ + เพิ่ม soloProgress เป็น field ใหม่ล้วนๆ (shared streak/clearedBy/milestone)
// ของเดิมทุก field อื่นจาก v3 (รวม tierDSolo) ต้องรักษาไว้เหมือนทุกขั้นก่อนหน้า
function migrateV3ToV4(persisted: unknown): PlayerProfile {
  const old = isPlainObject(persisted) ? (persisted as Omit<PlayerProfile, 'stackSolo' | 'soloProgress'>) : ({} as Partial<Omit<PlayerProfile, 'stackSolo' | 'soloProgress'>>)
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    displayName: old.displayName ?? null,
    avatarId: old.avatarId ?? null,
    tokens: typeof old.tokens === 'number' ? old.tokens : 0,
    careerPs: typeof old.careerPs === 'number' ? old.careerPs : 0,
    dailyPs: old.dailyPs ?? { date: todayLocalDateString(), value: 0 },
    streak: old.streak ?? { streakCount: 0, bestStreakCount: 0, lastPlayedDate: null, claimedMilestone: 0 },
    handsPlayed: typeof old.handsPlayed === 'number' ? old.handsPlayed : 0,
    ad: old.ad ?? { handsSinceInstall: 0, lastInterstitialAt: null },
    tierDSolo: old.tierDSolo ?? createDefaultTierDSoloState(),
    stackSolo: createDefaultStackSoloState(),
    soloProgress: createDefaultSoloProgressState(),
  }
}

export function migrateProfile(persisted: unknown, fromVersion: number): PlayerProfile {
  // fromVersion > ปัจจุบัน = ดาวน์เกรดแอป ไม่ควรเกิดขึ้นจริง — ปฏิเสธแทนการเดา
  if (fromVersion > CURRENT_SCHEMA_VERSION) throw new PlayerDataCorruptError(`unsupported schema version ${fromVersion}`)
  const afterV1 = fromVersion < 1 ? migrateV0ToV1(persisted) : persisted
  const afterV2 = fromVersion < 2 ? migrateV1ToV2(afterV1) : afterV1
  const afterV3 = fromVersion < 3 ? migrateV2ToV3(afterV2) : afterV2
  return migrateV3ToV4(afterV3)
}

// เขียนเรียงตามลำดับ ป้องกัน snapshot เก่าเขียนทับผลใหม่ (pattern เดียวกับ launch/store.ts)
let writeQueue = Promise.resolve()

// ปิด closure flag นี้ไว้บอกว่ารอบ getItem ล่าสุด "ไม่มีข้อมูลเลย" (null) หรือ "มีแต่อ่านไม่ได้" (throw)
// อ่านค่านี้ได้ปลอดภัยใน onRehydrateStorage เพราะ zustand persist เรียก getItem ครั้งเดียวตอน boot
// แล้วค่อยเรียก callback ต่อใน .then() เดียวกัน ไม่มี hydrate() ซ้อนกันในระหว่างนั้น
let lastReadWasAbsent = false

const playerStorage: PersistStorage<PersistedShape> = {
  getItem: async (name: string): Promise<StorageValue<PersistedShape> | null> => {
    let raw: string | null
    try {
      raw = await AsyncStorage.getItem(name)
    } catch {
      throw new PlayerDataCorruptError('ASYNC_STORAGE_READ_FAILED')
    }
    if (raw === null) {
      lastReadWasAbsent = true
      return null
    }
    lastReadWasAbsent = false
    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch {
      throw new PlayerDataCorruptError('INVALID_JSON')
    }
    if (!looksLikeStorageEnvelope(parsed)) {
      throw new PlayerDataCorruptError('INVALID_ENVELOPE_SHAPE')
    }
    // version ตรงปัจจุบันเป๊ะ → เช็ค shape ของ profile ให้เข้มด้วย (กัน corrupt ที่ version เลขตรงแต่ field เพี้ยน)
    if (parsed.version === CURRENT_SCHEMA_VERSION) {
      const state = parsed.state as Partial<PersistedShape> | undefined
      if (!state || !isValidCurrentProfile(state.profile)) {
        throw new PlayerDataCorruptError('INVALID_PROFILE_SHAPE')
      }
    }
    return parsed
  },
  setItem: (name: string, value: StorageValue<PersistedShape>): Promise<void> => {
    writeQueue = writeQueue.catch(() => {}).then(() => AsyncStorage.setItem(name, JSON.stringify(value)))
    return writeQueue.catch(() => {
      if (usePlayerStore.getState().status !== 'error') {
        usePlayerStore.setState({ status: 'error' })
      }
    })
  },
  removeItem: (name: string) => AsyncStorage.removeItem(name),
}

type PlayerStore = {
  status: HydrationStatus
  // ธงภายในเท่านั้น (ไม่ใช่ 1 ใน 3 สถานะที่ UI ใช้) — บอกว่า hydrate() จาก AsyncStorage เสร็จหรือยัง
  // จำเป็นเพราะ zustand persist ไม่ยิง hasHydrated()/onFinishHydration ให้ตอน error (ดู onRehydrateStorage)
  _hydrating: boolean
  profile: PlayerProfile | null
  setDisplayName: (name: string) => void
  setAvatar: (avatarId: string) => void
  addTokens: (amount: number) => void
  spendTokens: (amount: number) => boolean // false = เงินไม่พอ ไม่หักอะไรเลย (ห้ามติดลบ)
  recordHandPlayed: () => void
  markInterstitialShown: () => void
  addCareerPs: (amount: number) => void
  // เขียนทับ currentWinStreak/bestWinStreak ตรงๆ — ไม่มี business logic ที่นี่ (ผู้เรียกต้องคำนวณ
  // ค่าที่ถูกต้องมาเองผ่าน engine/tierDSolo.ts's applyTierDLevelOutcome() ก่อนเสมอ) ตั้งแต่ Chunk 2 เป็น
  // ต้นมา "level" ไม่อยู่ใน progress นี้แล้ว — clearSoloLevel/failSoloLevel เป็นเจ้าของ tierDSolo.level
  // แต่ผู้เดียว (shared ข้าม Rise/Stack) ดู SoloProgressState
  setTierDSoloProgress: (progress: { currentWinStreak: number; bestWinStreak: number }) => void
  grantTierDItem: (item: TierDItemKey, amount: number) => void
  spendTierDItem: (item: TierDItemKey) => boolean // false = ไม่มีของเหลือให้ใช้
  recordTierDLevelResult: (result: { won: boolean; matchTimeMs?: number; matchScore?: number }) => void
  claimTierDMilestone: (level: number, tokenReward: number) => boolean // false = เคยเคลมไปแล้ว ไม่แจกซ้ำ
  // เรียกตอนเคลียร์ level สำเร็จ (ไม่ว่า Rise หรือ Stack) — เขียน tierDSolo.level+1 (clamp ด้วย maxLevel
  // ถ้ามี — Rise ใช้ส่ง TIER_D_DUEL_MIN_LEVEL-1 กัน Duel mode ที่ยังไม่พอร์ต) + streak ร่วม + clearedBy +
  // milestone ทุก 10 level (ครั้งแรกที่เคลียร์เท่านั้น ไม่ว่าโหมดไหน) ไม่ทำอะไรเลยถ้า level ที่ส่งมาไม่ใช่
  // level ปัจจุบันจริง (กัน replay ของเก่าไปขยับ level ผิดจังหวะ)
  clearSoloLevel: (level: number, mode: SoloMode, maxLevel?: number) => { levelAdvanced: boolean; milestoneHit: boolean }
  failSoloLevel: () => void // รีเซ็ต soloProgress.streak เป็น 0 (ไม่แตะ bestStreak — เหมือน bestWinStreak ของ Rise ที่ไม่ลดลง)
  // สถิติต่อ level เฉพาะของ Stack เอง (stars/bestScore/bestTimeMs) — คนละก้อนจาก soloProgress ที่ใช้ร่วมกับ Rise
  // เอาค่าดีที่สุดสะสม (ดาวสูงสุด/คะแนนสูงสุด/เวลาต่ำสุด) ตรงกับ prog.best/prog.time/prog.stars ของต้นฉบับ
  recordStackLevelResult: (level: number, result: { stars: number; score: number; timeMs: number }) => void
  // Chunk 8: Daily Challenge — ไม่เกี่ยวกับ tierDSolo.level/soloProgress เลย (ไม่มี frontier ของตัวเอง)
  // เก็บ best score สูงสุด/เวลาต่ำสุดต่อวัน (key = dailyDateKey() ของ puzzle engine) เหมือน
  // recordStackLevelResult ทุกอย่าง แต่คนละ bucket (stackSolo.dailyBest ไม่ใช่ stackSolo.levels)
  recordDailyChallengeResult: (dateKey: string, result: { score: number; timeMs: number }) => void
}

export const usePlayerStore = create<PlayerStore>()(
  persist(
    (set, get) => ({
      status: 'new',
      _hydrating: true,
      profile: null,
      setDisplayName: (name) => {
        const { profile, status } = get()
        if (status === 'error' || !profile) return
        set({ profile: { ...profile, displayName: name } })
      },
      setAvatar: (avatarId) => {
        const { profile, status } = get()
        if (status === 'error' || !profile) return
        set({ profile: { ...profile, avatarId } })
      },
      addTokens: (amount) => {
        const { profile, status } = get()
        if (status === 'error' || !profile || amount <= 0) return
        set({ profile: { ...profile, tokens: profile.tokens + amount } })
      },
      spendTokens: (amount) => {
        const { profile, status } = get()
        if (status === 'error' || !profile || amount <= 0) return false
        if (profile.tokens < amount) return false
        set({ profile: { ...profile, tokens: profile.tokens - amount } })
        return true
      },
      recordHandPlayed: () => {
        const { profile, status } = get()
        if (status === 'error' || !profile) return
        const today = todayLocalDateString()
        set({
          profile: {
            ...profile,
            handsPlayed: profile.handsPlayed + 1,
            streak: computeStreakOnPlay(profile.streak, today),
            ad: { ...profile.ad, handsSinceInstall: profile.ad.handsSinceInstall + 1 },
          },
        })
      },
      markInterstitialShown: () => {
        const { profile, status } = get()
        if (status === 'error' || !profile) return
        set({ profile: { ...profile, ad: { ...profile.ad, lastInterstitialAt: Date.now() } } })
      },
      addCareerPs: (amount) => {
        const { profile, status } = get()
        if (status === 'error' || !profile || amount <= 0) return
        set({ profile: { ...profile, careerPs: profile.careerPs + amount, dailyPs: rollDailyPs(profile.dailyPs, amount) } })
      },
      setTierDSoloProgress: (progress) => {
        const { profile, status } = get()
        if (status === 'error' || !profile) return
        set({ profile: { ...profile, tierDSolo: { ...profile.tierDSolo, ...progress } } })
      },
      grantTierDItem: (item, amount) => {
        const { profile, status } = get()
        if (status === 'error' || !profile || amount <= 0) return
        set({ profile: { ...profile, tierDSolo: { ...profile.tierDSolo, items: { ...profile.tierDSolo.items, [item]: profile.tierDSolo.items[item] + amount } } } })
      },
      spendTierDItem: (item) => {
        const { profile, status } = get()
        if (status === 'error' || !profile || profile.tierDSolo.items[item] <= 0) return false
        set({ profile: { ...profile, tierDSolo: { ...profile.tierDSolo, items: { ...profile.tierDSolo.items, [item]: profile.tierDSolo.items[item] - 1 } } } })
        return true
      },
      // level/currentWinStreak/bestWinStreak ไม่ได้คำนวณที่นี่แล้ว — ของจริง (รวมข้อยกเว้น Bronze
      // ที่ level<51 ห้ามนับ streak) อยู่ใน engine/tierDSolo.ts's applyTierDLevelOutcome() ตัวเดียว
      // ฟังก์ชันนี้เหลือหน้าที่แค่ bestMatchTimeMs/bestMatchScore ที่ engine ไม่ได้คุม (ดู setTierDSoloProgress)
      recordTierDLevelResult: ({ won, matchTimeMs, matchScore }) => {
        const { profile, status } = get()
        if (status === 'error' || !profile) return
        const prev = profile.tierDSolo
        const bestMatchTimeMs = won && typeof matchTimeMs === 'number'
          ? (prev.bestMatchTimeMs === null ? matchTimeMs : Math.min(prev.bestMatchTimeMs, matchTimeMs))
          : prev.bestMatchTimeMs
        const bestMatchScore = won && typeof matchScore === 'number' ? Math.max(prev.bestMatchScore, matchScore) : prev.bestMatchScore
        set({ profile: { ...profile, tierDSolo: { ...prev, bestMatchTimeMs, bestMatchScore } } })
      },
      claimTierDMilestone: (level, tokenReward) => {
        const { profile, status } = get()
        if (status === 'error' || !profile || profile.tierDSolo.milestonesClaimed.includes(level)) return false
        set({
          profile: {
            ...profile,
            tokens: profile.tokens + tokenReward,
            tierDSolo: { ...profile.tierDSolo, milestonesClaimed: [...profile.tierDSolo.milestonesClaimed, level] },
          },
        })
        return true
      },
      clearSoloLevel: (level, mode, maxLevel) => {
        const { profile, status } = get()
        if (status === 'error' || !profile) return { levelAdvanced: false, milestoneHit: false }
        if (level !== profile.tierDSolo.level) return { levelAdvanced: false, milestoneHit: false } // ไม่ใช่ level ปัจจุบัน — ไม่ขยับอะไรเลย
        const rawNext = level + 1
        const nextLevel = typeof maxLevel === 'number' ? Math.min(rawNext, maxLevel) : rawNext
        const prevProgress = profile.soloProgress
        // Bronze (level < TIER_D_BRONZE_MAX_LEVEL) ไม่ได้ streak credit เหมือน tierDSolo.currentWinStreak
        // ของ Rise (ดู engine/tierDSolo.ts's applyTierDLevelOutcome) — streak นี้แชร์กับ Stack ด้วย
        const streak = level < TIER_D_BRONZE_MAX_LEVEL ? 0 : prevProgress.streak + 1
        const bestStreak = Math.max(prevProgress.bestStreak, streak)
        const milestoneHit = level % 10 === 0 && !prevProgress.milestonesClaimed.includes(level)
        const milestonesClaimed = milestoneHit ? [...prevProgress.milestonesClaimed, level] : prevProgress.milestonesClaimed
        const clearedBy = prevProgress.clearedBy[level] === undefined ? { ...prevProgress.clearedBy, [level]: mode } : prevProgress.clearedBy
        set({
          profile: {
            ...profile,
            tierDSolo: { ...profile.tierDSolo, level: nextLevel },
            soloProgress: { streak, bestStreak, clearedBy, milestonesClaimed },
          },
        })
        return { levelAdvanced: nextLevel !== level, milestoneHit }
      },
      failSoloLevel: () => {
        const { profile, status } = get()
        if (status === 'error' || !profile) return
        set({ profile: { ...profile, soloProgress: { ...profile.soloProgress, streak: 0 } } })
      },
      recordStackLevelResult: (level, result) => {
        const { profile, status } = get()
        if (status === 'error' || !profile) return
        const prevLevels = profile.stackSolo.levels
        const prev = prevLevels[level]
        const next: StackLevelProgress = {
          stars: Math.max(prev?.stars ?? 0, result.stars),
          bestScore: Math.max(prev?.bestScore ?? 0, result.score),
          bestTimeMs: prev?.bestTimeMs == null ? result.timeMs : Math.min(prev.bestTimeMs, result.timeMs),
        }
        set({
          profile: {
            ...profile,
            stackSolo: { ...profile.stackSolo, levels: { ...prevLevels, [level]: next } },
          },
        })
      },
      recordDailyChallengeResult: (dateKey, result) => {
        const { profile, status } = get()
        if (status === 'error' || !profile) return
        const prevDaily = profile.stackSolo.dailyBest
        const prev = prevDaily[dateKey]
        const next = {
          score: Math.max(prev?.score ?? 0, result.score),
          timeMs: prev?.timeMs == null ? result.timeMs : Math.min(prev.timeMs, result.timeMs),
        }
        set({
          profile: {
            ...profile,
            stackSolo: { ...profile.stackSolo, dailyBest: { ...prevDaily, [dateKey]: next } },
          },
        })
      },
    }),
    {
      name: STORAGE_KEY,
      version: CURRENT_SCHEMA_VERSION,
      storage: playerStorage,
      partialize: (s) => ({ profile: s.profile as PlayerProfile }),
      migrate: (persistedState, fromVersion) => {
        const state = persistedState as Partial<PersistedShape> | undefined
        return { profile: migrateProfile(state?.profile, fromVersion) }
      },
      onRehydrateStorage: () => (_state, error) => {
        if (error) {
          usePlayerStore.setState({ status: 'error', profile: null, _hydrating: false })
          return
        }
        if (lastReadWasAbsent) {
          // เครื่องใหม่จริง ไม่เคยมีข้อมูลเลย — เริ่ม default แล้วปล่อยให้ persist เขียนลง storage เอง
          usePlayerStore.setState({ status: 'new', profile: createDefaultProfile(), _hydrating: false })
        } else {
          usePlayerStore.setState({ status: 'ok', _hydrating: false })
        }
      },
    }
  )
)

// Tier ที่เล่นได้คำนวณจาก tokens สดทุกครั้ง (ceiling model) — ไม่เก็บเป็น field แยกใน store
// เพื่อกันเลข drift ระหว่าง tokens กับ tier ที่แคช (อ้างอิง getTierFromToken เดียวกับทั้งแอป)
export function useAvailableTier(): TierKey {
  return usePlayerStore((s) => getTierFromToken(s.profile?.tokens ?? 0))
}
