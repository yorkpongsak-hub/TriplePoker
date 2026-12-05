// app/game/tier-d/index.tsx
// Tier D Solo - ออฟไลน์ล้วน เรียก tierDSoloLocalRuntime ตรงๆ ไม่มี socket/Supabase แล้ว
// โต๊ะเฟลต์หน้าเดียวแบบ Tier C (มติลุงเยาะ 2026-12-04: "🅰️ ใช้ component ชุดเดิมของ Tier C")
// รียูส SharedGameTableSurface/PlayerHandView/BossHandRow/GameTopBar/GameActionButton ของ Tier C ตรงๆ
// state/handler ทุกตัวด้านล่างเหมือนเดิมทั้งหมด เปลี่ยนแค่ชั้น JSX/style

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Animated, Image, InteractionManager, Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { router } from 'expo-router'
import {
  TIER_D_SOLO_HUMAN_ID,
  startTierDSoloLevel,
  prefetchTierDSoloLevel,
  submitArrangement,
  submitUndoArrangement,
  swapHandCard,
  shuffleHandLocal,
  setDoublePileTarget,
  dealtHandIndexOf,
  revealCurrentGame,
  undoFoulRecovery,
  useTierDItemLocal,
  commitCurrentGame,
  finishMatch,
  isTierDArrangementLegal,
  type TierDSoloSession,
  type TierDSoloMatchOutcome,
} from '../../../src/offline/tierDSoloLocalRuntime'
import { defaultTierDArrangement, tierDComboKinds, type TierDArrangement, type TierDGameNumber, type TierDGameResolution } from '../../../src/offline/engine/tierDSolo'
import type { Card as EngineCard } from '../../../src/offline/engine/deck'
import type { Mission } from '../../../src/offline/engine/leagueGameplay'
import { usePlayerStore, type TierDItemKey } from '../../../src/offline/playerStore'
import { adProvider } from '../../../src/ads/adProvider'
import { TierDSoloResult } from '../../../src/components/game/TierDSoloResult'
import GameTopBar from '../../../src/components/game/GameTopBar'
import { SharedGameTableFrame, SharedGameTableSurface } from '../../../src/components/game/SharedGameTable'
import PlayerHandView, { type HandCardData, type PlayerHandViewHandle } from '../../../src/components/game/PlayerHandView'
import BossHandRow from '../../../src/components/game/BossHandRow'
import { GameActionButton } from '../../../src/components/ui/GameActionButton'
import { CARD_IMG, CARD_BACK_IMG } from '../../../src/components/game/cardAssets'
import AvatarFrame from '../../../src/components/game/AvatarFrame'
import { AvatarDisplay, PRESET_AVATARS } from '../../../src/components/profile/AvatarPicker'
import MissionRail, { type MissionRailState } from '../../../src/components/game/MissionRail'
import ComboCardBurst from '../../../src/components/vfx/ComboCardBurst'
import UserMissionBurst from '../../../src/components/vfx/UserMissionBurst'
import TripleSweepArc from '../../../src/components/vfx/TripleSweepArc'
import WinStreakSun from '../../../src/components/vfx/WinStreakSun'
import { WinnerHandShowcase } from '../../../src/components/game/WinnerHandShowcase'
import { AnimatedCardFlip } from '../../../src/components/game/AnimatedCardFlip'
import { playCardReveal } from '../../../src/services/gameSfxService'
import { TierDVIPAnalysis, tierDAnalysisSnapshotFromMatch } from '../../../src/components/game/TierDVIPAnalysis'

const TABLE_BG = require('../../../assets/images/table_default.png')

// ต้นแบบขนาดไพ่/ตำแหน่งที่นั่ง AI มาจากหน้าออนไลน์เดิมของ Rise ก่อน port offline (มติลุงเยาะ
// 2026-12-04 "🅱️ Full System - คืนทั้งหมด" — ปรับจนลงตัวแล้วตอนออนไลน์ ห้ามคิดเลขใหม่เอง)
// เดี่ยว=50/72/-35, 2 ตัว=38/54/-29, 3 ตัว=32/46/-26 ดู TierDBotSeat ของ d69b802~1:tier-d/index.tsx
const TIER_D_BOT_AVATAR_KEYS = ['avatar_vip_01', 'avatar_vip_02', 'avatar_vip_03', 'avatar_vip_04', 'avatar_vip_05', 'avatar_vip_06', 'avatar_vip_07', 'avatar_vip_08', 'avatar_vip_09'] as const
const TIER_D_BOSS_AVATARS: Record<string, any> = {
  AI_REAPER: require('../../../assets/bosses/boss_reaper_avatar.png'),
  AI_CRAG: require('../../../assets/bosses/boss_crag_avatar.png'),
  AI_CORTEX: require('../../../assets/bosses/boss_cortex_avatar.png'),
  AI_CIPHER: require('../../../assets/bosses/boss_cipher_avatar.png'),
  MONARCH: require('../../../assets/bosses/boss_Monarch_avatar.png'),
  SOREN: require('../../../assets/bosses/boss_soren_avatar.png'),
}
// seat.bot.id มี suffix เสมอ (`${baseId}_tier_d_${level}_${index+1}` — ดู engine/tierDSolo.ts) เลย match
// ด้วย startsWith แทนเทียบตรงๆ — base id ทั้ง 6 ตัวไม่มีใครเป็น prefix ของกันเอง ใช้ปลอดภัย
function bossAvatarSource(botId: string): any | undefined {
  const key = Object.keys(TIER_D_BOSS_AVATARS).find(prefix => botId.startsWith(prefix))
  return key ? TIER_D_BOSS_AVATARS[key] : undefined
}
function hashedPresetKey(id: string): string {
  let hash = 0
  for (let index = 0; index < id.length; index++) hash = (hash * 31 + id.charCodeAt(index)) | 0
  return TIER_D_BOT_AVATAR_KEYS[Math.abs(hash) % TIER_D_BOT_AVATAR_KEYS.length]
}
function SeatAvatar({ botId }: { botId: string }) {
  const bossSource = bossAvatarSource(botId)
  return (
    <AvatarFrame size={30}>
      {bossSource
        ? <Image source={bossSource} style={{ width: 30, height: 30, borderRadius: 15 }} resizeMode="cover" />
        : <AvatarDisplay config={{ type: 'preset', presetKey: hashedPresetKey(botId), frameKey: 'default' }} size={30} showFrame={false} />}
    </AvatarFrame>
  )
}

// --- Theme (WebsiteTheme_Spec_v1_0) ---
const BG_ALT = '#163A25'
const PANEL = '#1C4830'
const GOLD = '#FFD76A'
const GOLD_ALT = '#FFC857'
const GREEN_HI = '#8DFFB5'
const RED = '#FF6B6B'
const TEXT = '#F5F2E8'
const TEXT_DIM = '#C8C4B0'
const TEXT_FAINT = '#7A7A6A'
const BORDER = '#2A4A34'

type Phase = 'arranging' | 'revealed' | 'matchSummary' | 'levelComplete'
type PileKey = 'pile1' | 'pile2' | 'pile3'

const pileKeyFor = (pile: TierDGameNumber): PileKey => `pile${pile}` as PileKey

// Engine Card -> รหัสที่ CARD_IMG ใช้ (ตัวเล็ก + ตัวอักษรเดี่ยวของดอก เช่น 'as', '10h', 'kc')
const SUIT_CODE: Record<EngineCard['suit'], string> = { spades: 's', hearts: 'h', diamonds: 'd', clubs: 'c' }
const cardCode = (card: EngineCard) => `${card.rank.toLowerCase()}${SUIT_CODE[card.suit]}`
const toHandCards = (cards: EngineCard[]): HandCardData[] => cards.map(card => ({ id: cardCode(card), key: cardCode(card) }))

function handRankLabel(rank: string): string {
  return rank.split('_').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ')
}

// Mission ปรากฏตั้งแต่ Silver League (level 51+) — negative mission คือ "กับดัก" เสียแต้มถ้าทำถึง rank
// นั้นหรือสูงกว่า (ดู missionResult ใน leagueGameplay.ts), ปกติคือ "ภารกิจ" ได้แต้มถ้าทำได้ rank ตรงเป้า
function missionLabel(mission?: Mission): string | null {
  if (!mission) return null
  const rank = mission.rank.replaceAll('_', ' ').toUpperCase()
  return mission.negative ? `AVOID ${rank}+ (${mission.penalty})` : `NEED ${rank}`
}

// แสดงผล Mission ของ "ผู้เล่นเท่านั้น" ตอนเปิดไพ่กองนั้น (missionScores/missionPenalties คำนวณ
// ไว้แล้วใน resolveTierDGame — ไม่ต้องคิดซ้ำที่นี่)
function missionResultLabel(resolution: TierDGameResolution): string | null {
  const score = resolution.missionScores[TIER_D_SOLO_HUMAN_ID] ?? 0
  const penalty = resolution.missionPenalties[TIER_D_SOLO_HUMAN_ID] ?? 0
  if (score === 0 && penalty === 0) return null
  if (penalty < 0) return `Mission trap sprung ${penalty} pts`
  return `Mission complete +${score} pts`
}

// สร้าง MissionRailState ให้ component ล้วนๆ (component เองไม่คำนวณคะแนน/ผลภารกิจเอง — ดูคอมเมนต์
// หัว MissionRail.tsx) อ่านจาก session.state.gameResults ที่ resolveTierDGame() ดัน entry เข้าไปทันที
// ตอนเปิดไพ่กองนั้น (ก่อน Commit) — กองล่าสุดที่ยังอยู่ใน phase 'revealed' จึงถือเป็น "provisional"
// (ย้อนกลับได้ด้วย item "undo") ส่วนกองก่อนหน้าที่ผ่าน Commit ไปแล้วถือเป็นผลสุดท้าย
function buildMissionRailState(session: TierDSoloSession, phase: Phase, resolution: TierDGameResolution | null): MissionRailState | undefined {
  const missions = session.state.missions
  if (missions.length === 0) return undefined
  const items = missions.map(mission => {
    const label = missionLabel(mission) ?? ''
    const negative = mission.negative ?? false
    const result = session.state.gameResults.find(entry => entry.game === mission.pile)
    if (!result) return { pile: mission.pile, status: 'pending', provisional: false, negative, label }
    const score = result.missionScores[TIER_D_SOLO_HUMAN_ID] ?? 0
    const penalty = result.missionPenalties[TIER_D_SOLO_HUMAN_ID] ?? 0
    const status = negative ? (penalty < 0 ? 'failed' : 'success') : (score > 0 ? 'success' : 'failed')
    const provisional = phase === 'revealed' && resolution?.game === mission.pile
    return { pile: mission.pile, status, provisional, negative, label }
  })
  const failed = items.some(item => item.status === 'failed')
  const allResolved = items.every(item => item.status !== 'pending')
  return {
    missions: items,
    title: missions.length === 1 ? `MISSION G${missions[0].pile}` : `${missions.length} MISSIONS`,
    detail: allResolved ? (failed ? 'Mission failed' : 'Mission clear') : 'In progress',
    failed,
    risk: missions.some(mission => mission.negative),
    intro: missions.map(mission => missionLabel(mission)).filter((text): text is string => !!text).join(' · '),
  }
}

function seatLabel(session: TierDSoloSession, seatId: string): string {
  if (seatId === TIER_D_SOLO_HUMAN_ID) return 'You'
  return session.state.seats.find(seat => seat.id === seatId)?.bot?.name ?? 'Opponent'
}

// ไพ่ลอยไปกลางจอ + โชว์ Hand Ranking ตอนหงายไพ่กองนั้น (มติลุงเยาะ 2026-12-05 — รียูส
// WinnerHandShowcase ตัวเดียวกับ Initiate/Adept/Mastermind/HighNoble ตรงๆ ไม่สร้างใหม่) แยกไพ่กอง
// กลาง (communityCards อ่านง่ายจากตำแหน่งกองนั้น) กับไพ่มือผู้ชนะเอง เหมือน TierCPlusPileReveal เดิม
type PileShowcase = {
  key: string
  pile: TierDGameNumber
  centerCards: string[]
  winnerCards: string[]
  handRanking: string
  winnerName: string
  winnerOrigin: 'bottom' | 'top'
}

function buildPileShowcase(session: TierDSoloSession, result: TierDGameResolution): PileShowcase | null {
  const winnerId = result.winnerId
  const hand = winnerId ? result.hands[winnerId] : undefined
  if (!winnerId || !hand || hand.bestFive.length !== 5) return null
  const bestFive = hand.bestFive.map(cardCode)
  const communityCards = session.state.communityPiles[pileKeyFor(result.game)].map(cardCode)
  return {
    key: `L${session.state.level}-M${session.matchNumber}-G${result.game}`,
    pile: result.game,
    centerCards: bestFive.filter(card => communityCards.includes(card)),
    winnerCards: bestFive.filter(card => !communityCards.includes(card)),
    handRanking: hand.rank,
    winnerName: seatLabel(session, winnerId),
    winnerOrigin: winnerId === TIER_D_SOLO_HUMAN_ID ? 'bottom' : 'top',
  }
}

function cloneArrangement(a: TierDArrangement): TierDArrangement {
  return { pile1: [...a.pile1], pile2: [...a.pile2], pile3: [...a.pile3] }
}

function freshSessionState(session: TierDSoloSession) {
  return {
    session,
    arrangement: defaultTierDArrangement(session.state.dealtHands[TIER_D_SOLO_HUMAN_ID]),
  }
}

// บอทจัดไพ่ทั้ง 11 ใบไว้ตั้งแต่ต้น Level (ดู createTierDLevel) — ที่ยังไม่ "รู้" คือฝั่งผู้เล่นเท่านั้น
// เปิดเผยทีละกองตามจำนวนเกมที่ตัดสินไปแล้ว (gameResults.length) ให้ดูมาเดาสายไพ่ที่เหลือได้เหมือน Tier บน
function botRevealedCodes(session: TierDSoloSession, seatId: string): string[] {
  const arrangement = session.state.arrangements[seatId]
  if (!arrangement) return []
  const resolvedGames = session.state.gameResults.length
  const piles: EngineCard[][] = [arrangement.pile1, arrangement.pile2, arrangement.pile3]
  return piles.flatMap((pile, index) => (index < resolvedGames ? pile.map(cardCode) : pile.map(() => '')))
}

export default function TierDSolo() {
  const insets = useSafeAreaInsets()
  // lazy initializer — startTierDSoloLevel() สับไพ่ + ให้ AI ค้นหาจัดไพ่ (ใช้ search budget หลักพัน
  // ต่อตัวในเลเวลสูง) ถ้าไม่ห่อเป็นฟังก์ชัน useState จะเรียกมันซ้ำทุก re-render แล้วทิ้งผลทิ้งเปล่าๆ
  const [session, setSession] = useState<TierDSoloSession>(() => freshSessionState(startTierDSoloLevel()).session)
  const [arrangement, setArrangement] = useState<TierDArrangement>(() => freshSessionState(session).arrangement)
  const [selected, setSelected] = useState<{ pile: TierDGameNumber; index: number } | null>(null)
  const [phase, setPhase] = useState<Phase>('arranging')
  const [resolution, setResolution] = useState<TierDGameResolution | null>(null)
  const [matchSummary, setMatchSummary] = useState<{ matchNumber: 1 | 2 | 3; scores: Record<string, number>; pendingSession: TierDSoloSession } | null>(null)
  const [levelOutcome, setLevelOutcome] = useState<TierDSoloMatchOutcome | null>(null)
  // ใช้แสดง "TIME" stat ใน TierDSoloResult (มติลุงเยาะ 2026-12-05 — เอาหน้า Level Cleared เดิมกลับมา)
  // คำนวณครั้งเดียวตอนจบ Level ด้วยสูตรเดียวกับที่ completeLevel() ของ engine ใช้ภายใน ไม่มี field นี้ใน
  // TierDSoloMatchOutcome ที่ engine คืนมาให้ตรงๆ
  const [levelElapsedMs, setLevelElapsedMs] = useState<number | null>(null)
  // item: Swap รอ "จิ้มการ์ดใบถัดไปในมือ" ก่อนถึงจะใช้จริง — true ระหว่างรอผู้เล่นเลือกใบ
  const [swapArmed, setSwapArmed] = useState(false)
  // item: Double Pile ต้องเลือกว่า G ไหน (1/2/3) ก่อนจะหักสต็อกจริง — true ระหว่างโชว์ตัวเลือก G1/G2/G3
  const [doublePicking, setDoublePicking] = useState(false)
  // คะแนนก่อนเปิดไพ่กองปัจจุบัน เก็บไว้ให้ item "undo" ย้อนกลับได้ตรงค่าเดิม (ดู undoFoulRecovery)
  const preRevealScoresRef = useRef<Record<string, number>>({})
  const itemStock = usePlayerStore(state => state.profile?.tierDSolo.items)
  // currentWinStreak อ่านสดจาก store เสมอ (อัปเดตแล้วจริงภายใน completeLevel() ก่อนหน้านี้แล้ว) ใช้โชว์
  // "STREAK" stat ใน TierDSoloResult ตรงกับตัวเลขเดียวกันที่ WinStreakSun ใช้ตัดสินใจโชว์ด้านบน
  const currentStreak = usePlayerStore(state => state.profile?.tierDSolo.currentWinStreak ?? 0)
  // VFX แบบ full-screen ที่ self-dismiss เอง (ComboCardBurst/WinStreakSun ไม่มี prop บอก "เสร็จ" แบบ
  // sync — ตัวมันจัดการ opacity/visible ภายในหมดแล้ว ฝั่งนี้แค่เก็บ eventKey ไว้ให้มัน retrigger ตอนมี
  // รอบใหม่) TripleSweepArc/WinStreakSun มี onFinish ให้เคลียร์ state คืน
  const [comboBurst, setComboBurst] = useState<{ eventKey: string; kind: 'COMBO' | 'SUPER_COMBO' | 'YOU_WIN'; bonus: number } | null>(null)
  const [tripleSweep, setTripleSweep] = useState<{ scores: { game: TierDGameNumber; points: number }[] } | null>(null)
  const [winStreakCount, setWinStreakCount] = useState<number | null>(null)
  const [analysisOpen, setAnalysisOpen] = useState(false)
  // ไพ่ลอยกลางจอ + Hand Ranking ตอนหงายไพ่กองนั้น — ไม่ null ระหว่างเล่น VFX เท่านั้น (เคลียร์เองตอน
  // onComplete) ปิดกั้น resultBanner/mission burst/undo link ไว้ชั่วคราวไม่ให้จอรกซ้อนกับ VFX
  const [pileShowcase, setPileShowcase] = useState<PileShowcase | null>(null)
  // VFX แจกไพ่ตอนเริ่มแมตช์ (มติลุงเยาะ 2026-12-05 — เล่นเต็มทุกครั้ง กดข้ามไม่ได้) false = กำลังแจก/
  // ยังไม่หงาย ต้องซ่อนไพ่กองกลาง+มือผู้เล่นจริงไว้ก่อน (ดู DealIntroOverlay) true = แจกจบแล้ว โชว์ตามปกติ
  const [dealIntroDone, setDealIntroDone] = useState(false)
  // true = เด็คลอยแจกครบแล้ว (Phase A ของ DealIntroOverlay จบ) ถึงจะเริ่มพลิกหงายทีละกองได้
  // (อัปเดต 2026-12-05: แยก Phase A ออกจาก Phase B แล้ว — Phase B ไม่ใช่ overlay ลอยแยกอีกต่อไป แต่พลิก
  // การ์ดจริงที่ CommunityRow/PlayerHandView ตรงตำแหน่ง/ขนาดเดียวกับตอนเล่นจริงเลย ดู useDealReveal ด้านล่าง)
  const [dealFlightDone, setDealFlightDone] = useState(false)
  const { revealedThrough, flippingPile } = useDealReveal(dealFlightDone, () => setDealIntroDone(true))
  const opponents = session.state.seats.filter(seat => seat.isBot)

  // Full System ตำแหน่งจริง (มติลุงเยาะ 2026-12-05) — พิกัดจริงบนจอของเด็ค/ไพ่กองกลาง 6 ใบ/กลุ่มไพ่ AI
  // ต่อกอง/ไพ่มือผู้เล่น 11 ใบ วัดครั้งเดียวตอน mount (ตำแหน่ง UI ไม่ขยับข้ามแมตช์/เลเวล) แล้วใช้คำนวณ
  // offset ของไพ่ลอยทั้งตอนแจก (deck→จริง) และตอนเก็บกลับหลังรู้ผลแพ้ชนะ (จริง→deck) ดู measureDealTargets
  const [dealTargets, setDealTargets] = useState<DealTargets | null>(null)
  const deckRef = useRef<View>(null)
  const communityRefs = useRef(new Map<string, any>())
  const aiRefs = useRef(new Map<string, any>())
  const handViewRef = useRef<PlayerHandViewHandle>(null)
  const registerCommunityRef = useCallback((pileIndex: number, cardIndex: number, ref: any) => {
    const key = `${pileIndex}-${cardIndex}`
    if (ref) communityRefs.current.set(key, ref); else communityRefs.current.delete(key)
  }, [])
  const registerAiRef = useCallback((seatIndex: number, pileIndex: number, ref: any) => {
    const key = `${seatIndex}-${pileIndex}`
    if (ref) aiRefs.current.set(key, ref); else aiRefs.current.delete(key)
  }, [])
  const measureDealTargets = useCallback((): Promise<DealTargets | null> => {
    const measureOne = (ref: any): Promise<Point | null> => new Promise(resolve => {
      if (!ref?.measureInWindow) { resolve(null); return }
      ref.measureInWindow((x: number, y: number, width: number, height: number) => resolve({ x: x + width / 2, y: y + height / 2 }))
    })
    return (async () => {
      const deck = await measureOne(deckRef.current)
      if (!deck) return null
      const community: [Point[], Point[], Point[]] = [[], [], []]
      for (let p = 0; p < 3; p++) {
        for (let c = 0; c < 2; c++) {
          const point = await measureOne(communityRefs.current.get(`${p}-${c}`))
          if (!point) return null
          community[p][c] = point
        }
      }
      const ai: Point[][] = []
      for (let s = 0; s < opponents.length; s++) {
        ai[s] = []
        for (let p = 0; p < 3; p++) {
          const point = await measureOne(aiRefs.current.get(`${s}-${p}`))
          if (!point) return null
          ai[s][p] = point
        }
      }
      const handRaw = await handViewRef.current?.measureCards()
      if (!handRaw) return null
      const hand = handRaw.map(entry => ({ pi: entry.position.pi as 0 | 1 | 2, ci: entry.position.ci, x: entry.x + entry.width / 2, y: entry.y + entry.height / 2 }))
      return { deck, community, ai, hand }
    })()
  }, [opponents.length])
  // วัดพิกัดจริงครั้งเดียวตอน mount (รอ 1 เฟรมให้ layout commit จริงก่อน) — retry กันพลาดจังหวะแรก
  // (อย่าง view ยังไม่ layout) ถ้าพลาดครบ 10 ครั้งค่อย fallback เป็นจุดเด็คล้วน (ดู offsetFromDeck) กัน
  // เกมค้างทั้งกระดานถ้าวัดพิกัดจริงไม่ได้เลยในอุปกรณ์แปลกๆ
  useEffect(() => {
    let cancelled = false
    let attempt = 0
    const tryMeasure = () => {
      void measureDealTargets().then(result => {
        if (cancelled) return
        if (result) { setDealTargets(result); return }
        attempt += 1
        if (attempt < 10) setTimeout(tryMeasure, 60)
        else setDealTargets({ deck: ZERO_POINT, community: [[], [], []], hand: [], ai: [] })
      })
    }
    const raf = requestAnimationFrame(tryMeasure)
    return () => { cancelled = true; cancelAnimationFrame(raf) }
  }, [measureDealTargets])
  const dealEvents = useMemo(() => buildDealEvents(opponents.length), [opponents.length])
  const dealOffsets = useMemo<Point[] | null>(() => {
    if (!dealTargets) return null
    return dealEvents.map(event => offsetFromDeck(targetCenterFor(event, dealTargets), dealTargets.deck))
  }, [dealEvents, dealTargets])
  const buildRetireOffsets = useCallback((pile: TierDGameNumber): Point[] => {
    if (!dealTargets) return []
    const pi = (pile - 1) as 0 | 1 | 2
    const pileSize = TIER_D_PILE_SIZES[pi]
    const offsets: Point[] = []
    for (let c = 0; c < 2; c++) offsets.push(offsetFromDeck(dealTargets.community[pi]?.[c] ?? null, dealTargets.deck))
    for (let c = 0; c < pileSize; c++) {
      const hit = dealTargets.hand.find(h => h.pi === pi && h.ci === c)
      offsets.push(offsetFromDeck(hit ? { x: hit.x, y: hit.y } : null, dealTargets.deck))
    }
    for (let s = 0; s < opponents.length; s++) {
      const offset = offsetFromDeck(dealTargets.ai[s]?.[pi] ?? null, dealTargets.deck)
      for (let c = 0; c < pileSize; c++) offsets.push(offset)
    }
    return offsets
  }, [dealTargets, opponents.length])
  // ไพ่กองที่หงายรู้ผลแพ้ชนะแล้วไหลกลับกองแจก (มติลุงเยาะ 2026-12-05) — retiredPiles ซ่อนไพ่ของกองนั้น
  // ถาวรจนจบแมตช์ (community/AI/มือผู้เล่น) ดู handleRetirePile ด้านล่างที่ trigger ตอน pileShowcase เคลียร์
  const [retiringPile, setRetiringPile] = useState<TierDGameNumber | null>(null)
  const [retireOffsets, setRetireOffsets] = useState<Point[] | null>(null)
  const [retiredPiles, setRetiredPiles] = useState<TierDGameNumber[]>([])
  const handledRetireRef = useRef(new Set<TierDGameNumber>())
  useEffect(() => {
    if (retiringPile === null || !retireOffsets) return
    const timer = setTimeout(() => {
      setRetiredPiles(prev => prev.includes(retiringPile) ? prev : [...prev, retiringPile])
      setRetiringPile(null)
      setRetireOffsets(null)
    }, retireDurationFor(retireOffsets.length))
    return () => clearTimeout(timer)
  }, [retiringPile, retireOffsets])
  // trigger เก็บไพ่กลับกองครั้งเดียวต่อกอง ทันทีที่จอผลแพ้ชนะของกองนั้นเคลียร์ไป (ไม่ว่าจะเคลียร์ผ่าน
  // WinnerHandShowcase onComplete ปกติ หรือกรณี buildPileShowcase คืน null ตั้งแต่ต้น — ครอบทั้ง 2 เคส)
  useEffect(() => {
    if (phase !== 'revealed' || !resolution || pileShowcase) return
    const pile = resolution.game
    if (handledRetireRef.current.has(pile)) return
    handledRetireRef.current.add(pile)
    setRetireOffsets(buildRetireOffsets(pile))
    setRetiringPile(pile)
  }, [phase, resolution, pileShowcase, buildRetireOffsets])
  const retiring = retiringPile !== null
  const aiHiddenPiles = useMemo(() => [...(dealFlightDone ? [] : [0, 1, 2]), ...retiredPiles.map(p => p - 1)], [dealFlightDone, retiredPiles])
  const handRevealState = useMemo(() => {
    const emptyPiles = [...(dealFlightDone ? [] : [0, 1, 2]), ...retiredPiles.map(p => p - 1)]
    const hiddenPiles = dealIntroDone ? [] : [0, 1, 2].filter(pi => (pi + 1) > revealedThrough && (pi + 1) !== flippingPile)
    if (emptyPiles.length === 0 && hiddenPiles.length === 0 && flippingPile === null) return undefined
    return { hiddenPiles, flippingPile: flippingPile ? flippingPile - 1 : null, emptyPiles }
  }, [dealFlightDone, dealIntroDone, retiredPiles, revealedThrough, flippingPile])

  const legal = isTierDArrangementLegal(session, arrangement)
  // Swap/Shuffle/Double Pile แก้ dealtHands/เลือกกองก่อน READY เท่านั้น — พอ submit ไปแล้ว (รวมตอนกลับมา
  // จัดใหม่ของ item "undo") ก็ใช้ซ้ำไม่ได้ ของเดิมที่เลือกไว้ (เช่น Double Pile) ยังมีผลอยู่เหมือนเดิม
  const preReady = !session.state.arrangements[TIER_D_SOLO_HUMAN_ID]

  // พอเข้าหน้าผลเลเวล ยิง prefetch รอบถัดไปไว้เบื้องหลัง (level ใน store ถูกอัปเดตแล้วตั้งแต่
  // finishMatch เรียบร้อย) กันกดปุ่มเล่นต่อแล้วหน้าจอค้างจาก AI arrangement search สดกลางทาง
  useEffect(() => {
    if (phase !== 'levelComplete') return
    const handle = InteractionManager.runAfterInteractions(() => prefetchTierDSoloLevel())
    return () => handle.cancel()
  }, [phase])

  const handleExit = () => router.replace('/game/tier-d/mode-select')

  // Chunk 6: natural break ระหว่างจบ level กับไปต่อ (เล่นด่านใหม่/ออก) — เรียกครั้งเดียวต่อครั้งที่
  // interstitialDue (threshold ไม่บ่อย) ไม่บล็อก flow ต่อแม้โฆษณาโหลดไม่ขึ้น (fail-open)
  const showInterstitialIfDue = async () => {
    if (levelOutcome?.kind !== 'level_complete' || !levelOutcome.interstitialDue) return
    const result = await adProvider.showInterstitial()
    if (result.shown) usePlayerStore.getState().markInterstitialShown()
  }
  const handleLevelCompleteExit = async () => { await showInterstitialIfDue(); handleExit() }

  const handleCardTap = (pile: TierDGameNumber, index: number) => {
    if (phase !== 'arranging') return
    // ระหว่างกลับมาจัดไพ่ใหม่ด้วย item "undo" กองที่ Commit ไปแล้วก่อนหน้าแก้ไม่ได้อีก (engine เองก็เช็ค
    // ซ้ำใน submitTierDUndoArrangement — กันตั้งแต่ชั้น UI ไม่ให้ throw ตอนกด READY)
    if (pile < session.currentGame) return
    if (swapArmed) {
      const card = arrangement[pileKeyFor(pile)][index]
      const { ok, reason } = useTierDItemLocal(session, 'swap')
      if (!ok) { setSwapArmed(false); Alert.alert('Swap unavailable', reason ?? 'No item in stock.'); return }
      const dealtIndex = dealtHandIndexOf(session, card)
      swapHandCard(session, dealtIndex)
      const drawn = session.state.dealtHands[TIER_D_SOLO_HUMAN_ID][dealtIndex]
      setArrangement(prev => {
        const next = cloneArrangement(prev)
        next[pileKeyFor(pile)][index] = drawn
        return next
      })
      setSwapArmed(false)
      setSelected(null)
      return
    }
    if (!selected) { setSelected({ pile, index }); return }
    if (selected.pile === pile && selected.index === index) { setSelected(null); return }
    if (selected.pile < session.currentGame) { setSelected(null); return }
    setArrangement(prev => {
      const next = cloneArrangement(prev)
      const from = next[pileKeyFor(selected.pile)]
      const to = next[pileKeyFor(pile)]
      const temp = from[selected.index]
      from[selected.index] = to[index]
      to[index] = temp
      return next
    })
    setSelected(null)
  }

  // Triple Sweep (ชนะทั้ง 3 กอง) โผล่ได้ที่กอง G3 เท่านั้น (ดู resolveTierDGame) — ตอนนั้น
  // gameResults มีครบ 3 entry แล้ว (push ทันทีตอนเปิดไพ่ ไม่ต้องรอ Commit) ใช้ตรงๆ เป็น scores ของ Arc ได้
  const maybeTriggerTripleSweep = (result: TierDGameResolution) => {
    if (!result.bonusPoints) return
    setTripleSweep({ scores: session.state.gameResults.map(entry => ({ game: entry.game, points: entry.points })) })
  }

  const handleReady = () => {
    if (preReady) submitArrangement(session, arrangement)
    else submitUndoArrangement(session, arrangement, session.currentGame)
    preRevealScoresRef.current = { ...session.state.scores }
    const result = revealCurrentGame(session)
    setResolution(result)
    maybeTriggerTripleSweep(result)
    setPhase('revealed')
    playCardReveal()
    setPileShowcase(buildPileShowcase(session, result))
  }

  // ไม่มีเวลาจำกัดในการจัดไพ่แล้ว (มติลุงเยาะ 2026-12-05 — เทสจริงบนมือถือแล้วเร่งเกินจนอ่านไพ่ไม่ทัน)
  // ผู้เล่นกดปุ่ม READY เองตอนพร้อมเท่านั้น ไม่มี auto-submit จาก timer อีกต่อไป

  const handleUndoFoul = () => {
    const { ok, reason } = useTierDItemLocal(session, 'undo')
    if (!ok) { Alert.alert('Undo unavailable', reason ?? 'No item in stock.'); return }
    const pile = resolution?.game
    undoFoulRecovery(session, preRevealScoresRef.current)
    setSession({ ...session })
    setSelected(null)
    setResolution(null)
    setPileShowcase(null)
    setPhase('arranging')
    // ไพ่กองนี้อาจไหลกลับกองแจก(หรือกำลังไหล)ไปแล้วก่อนกด Undo — ต้องคืนให้โชว์กลับมาให้จัดไพ่ใหม่ได้
    if (pile) {
      setRetiredPiles(prev => prev.filter(p => p !== pile))
      handledRetireRef.current.delete(pile)
      if (retiringPile === pile) { setRetiringPile(null); setRetireOffsets(null) }
    }
  }

  const handleToggleSwap = () => {
    if (!preReady) return
    setDoublePicking(false)
    setSwapArmed(prev => !prev)
  }

  const handleShuffleHand = () => {
    if (!preReady) return
    const { ok, reason } = useTierDItemLocal(session, 'shuffle')
    if (!ok) { Alert.alert('Shuffle unavailable', reason ?? 'No item in stock.'); return }
    shuffleHandLocal(session)
    setArrangement(defaultTierDArrangement(session.state.dealtHands[TIER_D_SOLO_HUMAN_ID]))
    setSelected(null)
    setSwapArmed(false)
  }

  const handleToggleDoublePick = () => {
    if (!preReady) return
    setSwapArmed(false)
    setDoublePicking(prev => !prev)
  }

  const handlePickDoublePile = (pile: TierDGameNumber) => {
    const { ok, reason } = useTierDItemLocal(session, 'double_pile')
    setDoublePicking(false)
    if (!ok) { Alert.alert('Double Pile unavailable', reason ?? 'No item in stock.'); return }
    setDoublePileTarget(session, pile)
    setSession({ ...session })
  }

  const handleContinue = () => {
    // เคลียร์ showcase ของกองก่อนทันทีที่กดต่อ (ถ้ายังมีกองถัดไปจะตั้งใหม่ด้านล่าง ถ้าเป็น G3 สุดท้าย
    // จะไม่มีกองใหม่ให้ตั้ง ต้องเคลียร์ไว้ กัน overlay ของ G3 ค้างทับหน้า matchSummary/levelComplete)
    setPileShowcase(null)
    const hasMoreGames = commitCurrentGame(session)
    if (hasMoreGames) {
      const result = revealCurrentGame(session)
      setResolution(result)
      maybeTriggerTripleSweep(result)
      setSession({ ...session })
      playCardReveal()
      setPileShowcase(buildPileShowcase(session, result))
      return
    }
    // ถึงจุดนี้ G3 ถูก Commit แล้ว (commitCurrentGame คืน false) — commitTierDCombo คำนวณ Combo/Super
    // Combo/Mission streak เสร็จแล้วจริงภายใน session.state อ่านตรงนี้ก่อนเรียก finishMatch() เผื่อ
    // Match 1-2 ที่ finishMatch สร้าง session.state ของ Match ถัดไปใหม่ทั้งก้อนทับของเดิม
    const comboTotal = (session.state.comboBonuses?.[TIER_D_SOLO_HUMAN_ID] ?? 0) + (session.state.missionStreakBonusAward ?? 0)
    const comboKind = tierDComboKinds(session.state)[TIER_D_SOLO_HUMAN_ID]
    const matchKeyPart = `L${session.state.level}-M${session.matchNumber}`
    const outcome = finishMatch(session)
    if (outcome.kind === 'level_complete' && outcome.playerWon) {
      // ชนะ Level: ถ้ามี win streak ที่น่าฉลอง (เกณฑ์เดียวกับของเดิม - ต่อเนื่อง 3 เกมขึ้นไป) โชว์
      // WinStreakSun แทน YOU_WIN ธรรมดา (ทั้งคู่เป็น full-screen overlay โชว์ซ้อนกันไม่ได้)
      const streak = usePlayerStore.getState().profile?.tierDSolo.currentWinStreak ?? 0
      if (streak >= 3) setWinStreakCount(streak)
      else setComboBurst({ eventKey: `${matchKeyPart}-win`, kind: 'YOU_WIN', bonus: 0 })
    } else if (comboTotal > 0) {
      setComboBurst({ eventKey: `${matchKeyPart}-combo`, kind: comboKind === 'SUPER_COMBO' ? 'SUPER_COMBO' : 'COMBO', bonus: comboTotal })
    }
    if (outcome.kind === 'next_match') {
      setMatchSummary({ matchNumber: session.matchNumber, scores: { ...session.cumulativeScores }, pendingSession: outcome.session })
      setPhase('matchSummary')
      return
    }
    setLevelElapsedMs(Date.now() - session.levelStartedAt)
    setLevelOutcome(outcome)
    setPhase('levelComplete')
  }

  const handleContinueToNextMatch = () => {
    if (!matchSummary) return
    const fresh = freshSessionState(matchSummary.pendingSession)
    setSession(fresh.session)
    setArrangement(fresh.arrangement)
    setSelected(null)
    setResolution(null)
    setMatchSummary(null)
    setSwapArmed(false)
    setDoublePicking(false)
    setDealIntroDone(false)
    setDealFlightDone(false)
    setRetiringPile(null)
    setRetireOffsets(null)
    setRetiredPiles([])
    handledRetireRef.current.clear()
    setPhase('arranging')
  }

  const handleNextLevel = async () => {
    await showInterstitialIfDue()
    const fresh = freshSessionState(startTierDSoloLevel())
    setSession(fresh.session)
    setArrangement(fresh.arrangement)
    setSelected(null)
    setResolution(null)
    setLevelOutcome(null)
    setLevelElapsedMs(null)
    setSwapArmed(false)
    setDoublePicking(false)
    setAnalysisOpen(false)
    setDealIntroDone(false)
    setDealFlightDone(false)
    setRetiringPile(null)
    setRetireOffsets(null)
    setRetiredPiles([])
    handledRetireRef.current.clear()
    // Level ใหม่อาจเปลี่ยนจำนวน AI (seatCount) — บังคับวัดพิกัดจริงใหม่ กันพิกัด AI ของเลเวลก่อนหน้าค้าง
    setDealTargets(null)
    setPhase('arranging')
  }

  const headerRound = phase === 'revealed' && resolution ? resolution.game : Math.min(3, session.state.gameResults.length + 1)
  const handPiles: [HandCardData[], HandCardData[], HandCardData[]] = [
    toHandCards(arrangement.pile1), toHandCards(arrangement.pile2), toHandCards(arrangement.pile3),
  ]

  return (
    <SharedGameTableFrame>
      <SharedGameTableSurface backgroundSource={TABLE_BG} atmosphere="early">
        <View style={[styles.table, { paddingBottom: insets.bottom + 10 }]}>
          <GameTopBar
            tierName="RISE"
            tierStars={1}
            round={headerRound}
            totalRounds={3}
            isWeb={false}
            insetsTop={insets.top}
            opacity={1}
            rightSlot={(
              <Pressable accessibilityRole="button" accessibilityLabel="Exit Tier D Solo" onPress={handleExit}>
                <Text style={styles.exitLink}>EXIT</Text>
              </Pressable>
            )}
          />
          <Text style={styles.infoLine}>LEVEL {session.state.level} · MATCH {session.matchNumber}/3</Text>

          <View style={styles.tableContent}>
            {opponents.map((seat, index) => (
              <BotSeat
                key={seat.id}
                seat={seat}
                score={session.state.scores[seat.id] ?? 0}
                revealed={botRevealedCodes(session, seat.id)}
                seatCount={opponents.length}
                index={index}
                hiddenPiles={aiHiddenPiles}
                registerPileRef={(pi, ref) => registerAiRef(index, pi, ref)}
              />
            ))}
            <View style={styles.mainArea}>
              <CommunityRow community={session.state.communityPiles} missions={session.state.missions} metrics={seatCardMetrics(opponents.length)} revealedThrough={revealedThrough} flippingPile={flippingPile} dealt={dealFlightDone} retiredPiles={retiredPiles} registerCardRef={registerCommunityRef} />
            </View>
          </View>

          {!dealFlightDone && (
            <DealIntroOverlay
              deckRef={deckRef}
              events={dealOffsets}
              onComplete={() => setDealFlightDone(true)}
            />
          )}
          {retiringPile !== null && retireOffsets && (
            <PileRetireOverlay offsets={retireOffsets} />
          )}

          <PlayerHud
            score={session.state.scores[TIER_D_SOLO_HUMAN_ID] ?? 0}
            resultLabel={phase === 'revealed' && resolution && !pileShowcase
              ? (resolution.winnerId
                  ? `${seatLabel(session, resolution.winnerId)} wins +${resolution.points} pts${resolution.bonusPoints ? ` (Triple Sweep +${resolution.bonusPoints})` : ''}${session.items.xX?.pile === resolution.game && resolution.winnerId === TIER_D_SOLO_HUMAN_ID ? ' (DOUBLED x2)' : ''}`
                  : 'No winner this pile')
              : null}
          />

          {pileShowcase && (
            <WinnerHandShowcase
              key={pileShowcase.key}
              pile={pileShowcase.pile}
              centerCards={pileShowcase.centerCards}
              winnerCards={pileShowcase.winnerCards}
              handRanking={pileShowcase.handRanking}
              winnerName={pileShowcase.winnerName}
              winnerOrigin={pileShowcase.winnerOrigin}
              // มติลุงเยาะ 2026-12-05 — เลื่อนลงมากลางจอ บริเวณยอดโลโก้เกม (เดิม top:29% อยู่สูงไป) ค่า
              // ประมาณ รอเทสจริงบนมือถือแล้วปรับ (ตามธรรมเนียมเดิมของไฟล์นี้)
              shiftY={132}
              onComplete={() => setPileShowcase(null)}
            />
          )}

          {phase === 'revealed' && resolution && !pileShowcase && !retiring && (
            <>
              {missionResultLabel(resolution) && (
                <UserMissionBurst
                  eventKey={`L${session.state.level}-M${session.matchNumber}-G${resolution.game}`}
                  success={(resolution.missionScores[TIER_D_SOLO_HUMAN_ID] ?? 0) > 0}
                >
                  <Text style={styles.missionResultBanner}>{missionResultLabel(resolution)}</Text>
                </UserMissionBurst>
              )}
              {session.state.fouled[TIER_D_SOLO_HUMAN_ID] && (
                <Pressable onPress={handleUndoFoul} accessibilityRole="button" accessibilityLabel="Undo the foul arrangement">
                  <Text style={styles.undoLink}>UNDO - fix your arrangement{itemStock?.undo ? ` (×${itemStock.undo})` : ''}</Text>
                </Pressable>
              )}
            </>
          )}

          {phase === 'arranging' && dealIntroDone && (
            <Text style={[styles.foulBanner, legal ? styles.foulBannerLegal : styles.foulBannerIllegal]}>
              {legal ? 'Legal order - ready to reveal' : 'FOUL - G1 is not weaker than G2, or G2 is not weaker than G3'}
            </Text>
          )}

          {phase === 'arranging' && dealIntroDone && preReady && (
            <ItemRail
              session={session}
              stock={itemStock}
              swapArmed={swapArmed}
              doublePicking={doublePicking}
              onToggleSwap={handleToggleSwap}
              onShuffle={handleShuffleHand}
              onToggleDoublePick={handleToggleDoublePick}
              onPickPile={handlePickDoublePile}
            />
          )}

          <View style={styles.handWrap}>
            <MissionRail
              state={buildMissionRailState(session, phase, resolution)}
              matchKey={`L${session.state.level}-M${session.matchNumber}`}
              ready={phase === 'arranging'}
            />
            <View style={styles.handArea}>
              <PlayerHandView
                ref={handViewRef}
                piles={handPiles}
                selected={selected ? { pi: selected.pile - 1, ci: selected.index } : null}
                onCardPress={(pi, ci) => handleCardTap((pi + 1) as TierDGameNumber, ci)}
                isVip={false}
                revealState={handRevealState}
              />
            </View>
          </View>

          <View style={styles.actionBar}>
            {phase === 'arranging' && dealIntroDone && (
              <GameActionButton
                label={legal ? 'READY' : 'REVEAL ANYWAY (FOUL)'}
                variant={legal ? 'primary' : 'danger'}
                onPress={handleReady}
                accessibilityLabel="Submit arrangement and reveal"
              />
            )}
            {/* มติลุงเยาะ 2026-12-05 — บั๊ก: ต้องกดปุ่มนี้หลายครั้งถึงไปต่อได้ ต้นเหตุคือปุ่มนี้ (ไม่เหมือน
                resultBanner/mission burst/undo link ด้านบนที่กัน !pileShowcase ไว้แล้ว) ยังโผล่/กดได้
                พร้อมกับ WinnerHandShowcase (zIndex 70) ที่ครอบทั้งจอค้างอยู่ 3-7+ วินาที ทำให้กดทับช่วงที่
                VFX ยังเล่นอยู่ แล้วดูเหมือนกดไม่ติด ต้องรอ VFX จบเองก่อนกดจริงถึงจะเห็นผล — เพิ่ม
                !pileShowcase ให้ตรงกับ pattern เดียวกับบรรทัดอื่นๆ ไพ่เก็บกลับกองก็ถือเป็น VFX ค้างจอ
                เหมือนกัน (ดู retiring) เพิ่ม !retiring กันเหตุผลเดียวกัน */}
            {phase === 'revealed' && resolution && !pileShowcase && !retiring && (
              <GameActionButton
                label={resolution.game < 3 ? `CONTINUE TO G${resolution.game + 1}` : 'SEE MATCH RESULT'}
                onPress={handleContinue}
                accessibilityLabel="Continue"
              />
            )}
          </View>

          {phase === 'matchSummary' && matchSummary && (
            <CenterOverlay>
              <MatchSummaryOverlay session={session} matchNumber={matchSummary.matchNumber} scores={matchSummary.scores} onContinue={handleContinueToNextMatch} />
            </CenterOverlay>
          )}

          {phase === 'levelComplete' && levelOutcome && levelOutcome.kind === 'level_complete' && (
            analysisOpen ? (
              <View style={styles.analysisOverlay}>
                <TierDVIPAnalysis
                  level={session.state.level}
                  snapshots={session.analysisSnapshots.map(tierDAnalysisSnapshotFromMatch)}
                  onBack={() => setAnalysisOpen(false)}
                  onNext={handleNextLevel}
                />
              </View>
            ) : (
              // มติลุงเยาะ 2026-12-05 — เอาหน้า Level Cleared เดิม (lotus VFX, TierDSoloResult) กลับมาใช้
              // แทน LevelCompleteOverlay ธรรมดา (🅱️ Full System) ตัด prop ที่ผูกกับระบบออนไลน์เดิมทั้งหมด
              // ออก (reward-claim-via-ad/competition/ranking) — reward ที่ได้จริงถูกแจกให้แล้วทันทีไม่มี
              // ad gate ใน offline จึงส่ง rewardClaimed เสมอ (ไม่โชว์ปุ่ม Claim) · ANALYSIS/EXIT ย้ายมาเป็น
              // ลิงก์มุมบนแทนปุ่มเต็ม (TierDSoloResult ไม่มีช่องให้ปุ่มสำรองเพิ่ม)
              <View style={styles.levelResultLayer}>
                <View style={[styles.levelResultTopBar, { paddingTop: insets.top + 10 }]}>
                  <View style={styles.levelResultTopLinks}>
                    <Pressable onPress={() => setAnalysisOpen(true)} accessibilityRole="button" accessibilityLabel="Open match analysis">
                      <Text style={styles.levelResultLink}>ANALYSIS</Text>
                    </Pressable>
                    <Pressable onPress={handleLevelCompleteExit} accessibilityRole="button" accessibilityLabel="Save and exit">
                      <Text style={styles.levelResultLink}>EXIT</Text>
                    </Pressable>
                  </View>
                  {comboSummaryLine(session) && (
                    <Text style={styles.levelResultMilestone}>{comboSummaryLine(session)}</Text>
                  )}
                  {levelOutcome.milestoneTokensGranted > 0 && (
                    <Text style={styles.levelResultMilestone}>Milestone bonus: +{levelOutcome.milestoneTokensGranted} Tokens</Text>
                  )}
                </View>
                <TierDSoloResult
                  level={session.state.level}
                  playerScore={session.cumulativeScores[TIER_D_SOLO_HUMAN_ID] ?? 0}
                  opponentScore={Math.max(0, ...session.state.seats.filter(seat => seat.isBot).map(seat => session.cumulativeScores[seat.id] ?? 0))}
                  streak={currentStreak}
                  level250Unlocked={false}
                  playerWon={levelOutcome.playerWon}
                  elapsedMs={levelElapsedMs ?? undefined}
                  reward={{ items: levelOutcome.rewardedItems.map(reward => ({ itemKey: reward.item, quantity: reward.quantity })), adBonusQuantity: 0 }}
                  rewardEligible={levelOutcome.rewardedItems.length > 0}
                  rewardClaimed
                  // แพ้ = กลับไปเลือกโหมดใหม่ของ level เดิมเสมอ (ไม่ retry ในหน้านี้ตรงๆ) — ให้สลับไปลอง
                  // Stack แทนได้จาก mode-select ตามมติ Chunk 3 (ดู docs/reference/stack_prototype.html)
                  // ปุ่ม CONTINUE ของ TierDSoloResult (เดิมเขียนว่า TRY AGAIN) เลยพาไปที่นี่เหมือนเดิม
                  onNext={levelOutcome.playerWon ? handleNextLevel : handleLevelCompleteExit}
                />
              </View>
            )
          )}

          {comboBurst && <ComboCardBurst eventKey={comboBurst.eventKey} kind={comboBurst.kind} bonus={comboBurst.bonus} />}
          {tripleSweep && <TripleSweepArc scores={tripleSweep.scores} onFinish={() => setTripleSweep(null)} />}
          {winStreakCount !== null && <WinStreakSun count={winStreakCount} onFinish={() => setWinStreakCount(null)} />}
        </View>
      </SharedGameTableSurface>
    </SharedGameTableFrame>
  )
}

// --- Pre-READY item rail: Swap/Shuffle/Double Pile (ไม่รวม Undo ที่อยู่ติด resultBanner ตอน revealed,
// และไม่รวม auto_sort ที่ขัดกับมติ 2026-08-16 ห้ามเปิด Auto Sort กลับมา) item ทุกตัวใช้ได้ครั้งเดียวต่อ
// Match (maxPerMatch:1 ของ unifiedTierRules.ts) — useTierDItemLocal เช็ค+หักสต็อกจริงให้แล้วที่ handler
function ItemRail({ session, stock, swapArmed, doublePicking, onToggleSwap, onShuffle, onToggleDoublePick, onPickPile }: {
  session: TierDSoloSession
  stock: Partial<Record<TierDItemKey, number>> | undefined
  swapArmed: boolean
  doublePicking: boolean
  onToggleSwap: () => void
  onShuffle: () => void
  onToggleDoublePick: () => void
  onPickPile: (pile: TierDGameNumber) => void
}) {
  const usage = session.items.usage
  const swapUsed = (usage.swap ?? 0) > 0
  const shuffleUsed = (usage.shuffle ?? 0) > 0
  const doubleUsed = (usage.xX ?? 0) > 0
  const doubleTarget = session.items.xX?.pile
  const swapDisabled = swapUsed || !stock?.swap
  const shuffleDisabled = shuffleUsed || !stock?.shuffle
  const doubleDisabled = doubleUsed || !stock?.double_pile
  return (
    <View style={styles.itemRail}>
      <Pressable disabled={swapDisabled} onPress={onToggleSwap} style={[styles.itemButton, swapArmed && styles.itemButtonActive, swapDisabled && styles.itemButtonDisabled]} accessibilityRole="button" accessibilityLabel="Use Swap item">
        <Text style={styles.itemButtonLabel}>SWAP{stock?.swap ? ` ×${stock.swap}` : ''}</Text>
      </Pressable>
      <Pressable disabled={shuffleDisabled} onPress={onShuffle} style={[styles.itemButton, shuffleDisabled && styles.itemButtonDisabled]} accessibilityRole="button" accessibilityLabel="Use Shuffle item">
        <Text style={styles.itemButtonLabel}>SHUFFLE{stock?.shuffle ? ` ×${stock.shuffle}` : ''}</Text>
      </Pressable>
      <Pressable disabled={doubleDisabled} onPress={onToggleDoublePick} style={[styles.itemButton, doublePicking && styles.itemButtonActive, doubleDisabled && styles.itemButtonDisabled]} accessibilityRole="button" accessibilityLabel="Use Double Pile item">
        <Text style={styles.itemButtonLabel}>{doubleTarget ? `G${doubleTarget} ×2` : 'DOUBLE'}{stock?.double_pile ? ` ×${stock.double_pile}` : ''}</Text>
      </Pressable>
      {swapArmed && <Text style={styles.itemHint}>Tap a card in your hand to swap it</Text>}
      {doublePicking && (
        <View style={styles.doublePickRow}>
          {([1, 2, 3] as TierDGameNumber[]).map(pile => (
            <Pressable key={pile} onPress={() => onPickPile(pile)} style={styles.doublePickButton} accessibilityRole="button" accessibilityLabel={`Double G${pile}`}>
              <Text style={styles.doublePickLabel}>G{pile}</Text>
            </Pressable>
          ))}
        </View>
      )}
    </View>
  )
}

// --- AI seat (top row) — ตำแหน่ง/ขนาดไพ่ตรงกับต้นแบบออนไลน์เดิม (TierDBotSeat, d69b802~1) ---
function seatPosition(seatCount: number, index: number) {
  if (seatCount === 1) return styles.botCenter
  if (seatCount === 2) return index === 0 ? styles.botLeft : styles.botRight
  return index === 0 ? styles.botLeft : index === 1 ? styles.botCenter : styles.botRight
}
function seatCardMetrics(seatCount: number) {
  const threeAi = seatCount === 3
  const compact = seatCount >= 2
  return { cardW: threeAi ? 32 : compact ? 38 : 50, cardH: threeAi ? 46 : compact ? 54 : 72, overlap: threeAi ? -26 : compact ? -29 : -35 }
}
function BotSeat({ seat, score, revealed, seatCount, index, hiddenPiles, registerPileRef }: {
  seat: TierDSoloSession['state']['seats'][number]
  score: number
  revealed: string[]
  seatCount: number
  index: number
  hiddenPiles?: number[]
  registerPileRef?: (pileIndex: number, ref: any) => void
}) {
  const metrics = seatCardMetrics(seatCount)
  const threeAiOffset = seatCount === 3 ? (index === 1 ? -30 : 30) : 0
  return (
    <View style={[styles.botSeat, seatPosition(seatCount, index), { transform: [{ translateY: threeAiOffset }] }]}>
      <View style={styles.seatHud}>
        <SeatAvatar botId={seat.bot?.id ?? seat.id} />
        <View style={styles.seatHudText}>
          <Text style={styles.seatName} numberOfLines={1}>{seat.bot?.name ?? 'Opponent'}</Text>
          <Text style={styles.seatScoreLine}>SCORE {score}</Text>
        </View>
      </View>
      <BossHandRow revealed={revealed} showPileLabels={false} showFrame={false} cardW={metrics.cardW} cardH={metrics.cardH} overlap={metrics.overlap} twoRows={seatCount === 2} hiddenPiles={hiddenPiles} registerPileRef={registerPileRef} />
    </View>
  )
}

// --- Player's own avatar/name/score, shown above the hand ---
// resultLabel (มติลุงเยาะ 2026-12-05): ย้าย "wins +N pts" มาอยู่แถวเดียวกับ Score เลย ไม่ใช่ Text
// แยกบรรทัดใต้ HUD เหมือนเดิม — ยังอยู่ใน playerHudRow เดียวกัน (ไม่ใส่ใน seatHudText เพราะ
// maxWidth:105 เดิมแคบเกินไปสำหรับข้อความนี้ และ seatHudText ใช้ร่วมกับ BotSeat ด้วย ห้ามแก้)
function PlayerHud({ score, resultLabel }: { score: number; resultLabel?: string | null }) {
  const avatarId = usePlayerStore(state => state.profile?.avatarId)
  const displayName = usePlayerStore(state => state.profile?.displayName)
  return (
    <View style={styles.playerHudRow}>
      <AvatarFrame size={30}>
        <AvatarDisplay config={{ type: 'preset', presetKey: avatarId ?? PRESET_AVATARS[0].key, frameKey: 'default' }} size={30} showFrame={false} />
      </AvatarFrame>
      <View style={styles.seatHudText}>
        <Text style={styles.seatName} numberOfLines={1}>{displayName ?? 'You'}</Text>
        <Text style={styles.seatScoreLine}>SCORE {score}</Text>
      </View>
      {resultLabel ? <Text style={styles.resultBanner} numberOfLines={2}>{resultLabel}</Text> : null}
    </View>
  )
}

// --- Community piles (G1/G2/G3), shown face-up at all times ---
// cardW/cardH มาจาก seatCardMetrics(opponents.length) เดียวกับที่ใช้วาดมือของ AI - ไพ่กองกลาง
// ต้องอ่านง่ายเท่าไพ่ AI เสมอ (มติลุงเยาะ 2026-12-05 - เทสจริงแล้วไพ่กองกลางเดิม 32×46 เล็กเกินอ่านไม่ออก)
// revealedThrough/flippingPile (มติลุงเยาะ 2026-12-05 — VFX แจกไพ่): แทนที่ hidden boolean เดิม (คว่ำ/
// หงายทั้งหมดทีเดียว) ด้วยสถานะต่อกอง — กองที่ game<=revealedThrough หงายจริงแล้ว, game===flippingPile
// กำลังพลิก 180° ด้วย AnimatedCardFlip ที่ตำแหน่ง/ขนาดเดียวกับการ์ดจริงเป๊ะ (ไม่ใช่ overlay ลอยแยกอีกต่อไป),
// กองที่เหลือยังคว่ำเป็น CARD_BACK_IMG ปกติ — label+mission badge ยังโชว์ตามปกติ (ไม่ได้ spoil หน้าไพ่)
// dealt/retiredPiles (มติลุงเยาะ 2026-12-05 — ก่อนแจกต้องไม่มีไพ่เลย, หลังรู้ผลแพ้ชนะไพ่ไหลกลับกองแจก
// แล้วหายไปให้จอสะอาด): !dealt (ยังอยู่ Phase A ของ DealIntroOverlay) หรือ game อยู่ใน retiredPiles
// (ไหลกลับไปแล้ว) = ไม่ render ไพ่เลยสักใบ (ไม่ใช่คว่ำ) — registerCardRef ให้ parent วัดพิกัดจริงของ
// ไพ่ทั้ง 6 ใบ (3 กอง × 2 ใบ) ไปคำนวณปลายทาง/ต้นทางของไพ่ลอย VFX ทั้งแจกและเก็บกลับ
function CommunityRow({ community, missions, metrics, revealedThrough = 3, flippingPile = null, dealt = true, retiredPiles = [], registerCardRef }: { community: TierDSoloSession['state']['communityPiles']; missions: Mission[]; metrics: { cardW: number; cardH: number }; revealedThrough?: 0 | 1 | 2 | 3; flippingPile?: TierDGameNumber | null; dealt?: boolean; retiredPiles?: TierDGameNumber[]; registerCardRef?: (pileIndex: number, cardIndex: number, ref: any) => void }) {
  const cardStyle = { width: metrics.cardW, height: metrics.cardH }
  const overlapStyle = { marginLeft: -Math.round(metrics.cardW * 0.34) }
  return (
    <View style={styles.communityRow}>
      {([1, 2, 3] as TierDGameNumber[]).map(game => {
        const mission = missions.find(m => m.pile === game)
        const isFlipping = game === flippingPile
        const isRevealed = game <= revealedThrough
        const isEmpty = !dealt || retiredPiles.includes(game)
        return (
        <View key={game} style={styles.communityPile}>
          <Text style={styles.communityLabel}>G{game}</Text>
          {mission && (
            <Text style={[styles.missionBadge, mission.negative && styles.missionBadgeNegative]} numberOfLines={1}>
              {missionLabel(mission)}
            </Text>
          )}
          <View style={styles.communityCardsRow}>
            {community[pileKeyFor(game)].map((card, index) => {
              const code = cardCode(card)
              if (isFlipping) {
                return <AnimatedCardFlip key={code} cardKey={code} delay={index * 90} width={metrics.cardW} height={metrics.cardH} style={index > 0 ? overlapStyle : undefined} />
              }
              return (
                <View
                  key={code}
                  ref={(ref: any) => registerCardRef?.(game - 1, index, ref)}
                  style={[cardStyle, index > 0 && overlapStyle]}
                >
                  {!isEmpty && (
                    <Image
                      source={isRevealed ? CARD_IMG[code] : CARD_BACK_IMG}
                      resizeMode="contain"
                      style={cardStyle}
                    />
                  )}
                </View>
              )
            })}
          </View>
        </View>
        )
      })}
    </View>
  )
}

// ─── VFX แจกไพ่ตอนเริ่มแมตช์ (มติลุงเยาะ 2026-12-05) ──────────────────────────────────────────────
// Flow: เด็คคว่ำเหนือ PlayerHud → ไพ่ลอยทีละใบไปยังตำแหน่งคร่าวๆของ AI สลับผู้เล่น (G1→G2→G3) ปิดท้าย
// กองกลาง (ยังคว่ำหมด) → หงายพลิก 180° ทีละกอง (กองกลาง+มือผู้เล่นของกองนั้น) จนครบ 3 กอง
// ตำแหน่งเป็นค่าประมาณ (ไม่ได้ measure พิกัดจริง) ตามธรรมเนียมเดิมของไฟล์นี้ (ดู WinnerHandShowcase ที่
// ลอยไปกลางจอเหมือนกัน ไม่ได้ลงตำแหน่งที่นั่งจริงเป๊ะ) — เล่นเต็มทุกครั้ง กดข้ามไม่ได้ตามที่ลุงเยาะยืนยัน
// อัปเดต 2026-12-05: ย้ายเด็คไปกึ่งกลางจอ (ตำแหน่งเดียวกับ watermark logo ของ SharedGameTableSurface
// ที่ลอยอยู่กลาง `surface` พอดี เพราะ dealLayer เป็น absoluteFill พี่น้องชั้นเดียวกัน) แทนที่เดิมซึ่งอยู่
// เหนือ PlayerHud ใกล้มือผู้เล่น — ปลายทางการลอยไพ่ (dealTargetOffset) จึงปรับระยะทางใหม่ตามไปด้วย
// (กองกลางใกล้เด็คขึ้นมาก, AI ใกล้ขึ้น, ผู้เล่นไกลลงมากกว่าเดิม) และหน่วงจังหวะการแจกช้าลงเท่าตัว
const DEAL_STAGGER_MS = 130
const DEAL_FLIGHT_MS = 480
const DEAL_SETTLE_MS = 140
const DEAL_FADE_MS = 400
const REVEAL_FLIP_MS = 650
const REVEAL_PILE_GAP_MS = 850
// ไพ่เก็บกลับกองหลังรู้ผลแพ้ชนะแต่ละกอง (มติลุงเยาะ 2026-12-05) — ไวกว่าตอนแจกเพราะเป็นแค่ VFX เก็บกวาด
// จอ ไม่ต้องให้ผู้เล่นตามอ่านไพ่เหมือนตอนแจก
const RETIRE_STAGGER_MS = 90
const RETIRE_FLIGHT_MS = 420
const RETIRE_SETTLE_MS = 80
const RETIRE_FADE_MS = 320
const TIER_D_PILE_SIZES: readonly [number, number, number] = [3, 3, 5]

type Point = { x: number; y: number }
const ZERO_POINT: Point = { x: 0, y: 0 }
type DealEvent = { seat: 'ai' | 'player' | 'community'; seatIndex: number; pileIndex: 0 | 1 | 2; cardIndex: number }

// pile1=3, pile2=3, pile3=5 ใบ/คน — แจกสลับ AI1..AIn, Player ทีละใบจนครบใบนั้นของทุกคน วนจน 3 กอง
// (เหมือนเดียลเลอร์เดินแจกรอบโต๊ะจริง) ปิดท้ายด้วยกองกลาง 3 กอง กองละ 2 ใบ ไม่สลับกับใคร — pileIndex/
// cardIndex ใช้ map เข้ากับพิกัดจริงที่วัดได้ (ดู DealTargets/targetCenterFor ด้านล่าง)
function buildDealEvents(seatCount: number): DealEvent[] {
  const events: DealEvent[] = []
  TIER_D_PILE_SIZES.forEach((pileSize, pileIndex) => {
    for (let c = 0; c < pileSize; c++) {
      for (let ai = 0; ai < seatCount; ai++) events.push({ seat: 'ai', seatIndex: ai, pileIndex: pileIndex as 0 | 1 | 2, cardIndex: c })
      events.push({ seat: 'player', seatIndex: 0, pileIndex: pileIndex as 0 | 1 | 2, cardIndex: c })
    }
  })
  for (let pileIndex = 0; pileIndex < 3; pileIndex++) {
    events.push({ seat: 'community', seatIndex: 0, pileIndex: pileIndex as 0 | 1 | 2, cardIndex: 0 })
    events.push({ seat: 'community', seatIndex: 0, pileIndex: pileIndex as 0 | 1 | 2, cardIndex: 1 })
  }
  return events
}

// พิกัดจริงบนจอ (window coords จาก measureInWindow) ของทุกช่องไพ่ — วัดครั้งเดียวตอนจอนี้ mount (ตำแหน่ง
// UI ไม่ขยับระหว่างแมตช์/เลเวล วัดครั้งเดียวพอ ดู measureDealTargets ใน TierDSolo) เก็บไว้ใช้ทั้งตอนแจก
// (deck→ตำแหน่งจริง) และตอนเก็บไพ่กลับกองหลังรู้ผลแพ้ชนะ (ตำแหน่งจริง→deck)
type DealTargets = {
  deck: Point
  community: [Point[], Point[], Point[]]
  hand: { pi: 0 | 1 | 2; ci: number; x: number; y: number }[]
  ai: Point[][] // ai[seatIndex][pileIndex]
}

function targetCenterFor(event: DealEvent, targets: DealTargets): Point | null {
  if (event.seat === 'community') return targets.community[event.pileIndex]?.[event.cardIndex] ?? null
  if (event.seat === 'player') {
    const hit = targets.hand.find(h => h.pi === event.pileIndex && h.ci === event.cardIndex)
    return hit ? { x: hit.x, y: hit.y } : null
  }
  return targets.ai[event.seatIndex]?.[event.pileIndex] ?? null
}

// จุดที่วัดไม่ได้ (พลาดพลั้ง/มือถือรุ่นแปลก) ให้ fallback เป็น offset 0 (ไพ่ใบนั้นแค่ fade ที่เด็ค ไม่ลอย
// ไปไหน) ดีกว่าเกมค้างทั้งกระดาน
function offsetFromDeck(point: Point | null, deck: Point): Point {
  return point ? { x: point.x - deck.x, y: point.y - deck.y } : ZERO_POINT
}

// การ์ดลอย 1 ใบ ใช้ร่วมกันทั้งตอนแจก (fromOffset={0,0}→toOffset จริง, fadeIn ตอนออกจากเด็ค) และตอนเก็บ
// กลับ (fromOffset จริง→toOffset={0,0}, จางออกตอนถึงเด็คแทน ไม่ fadeIn ตอนเริ่ม เพราะไพ่เปิดอยู่แล้ว)
function CardFlight({ delay, fromOffset, toOffset, fadeIn, flightMs, settleMs, fadeMs }: {
  delay: number; fromOffset: Point; toOffset: Point; fadeIn: boolean
  flightMs: number; settleMs: number; fadeMs: number
}) {
  const motion = useRef(new Animated.Value(0)).current
  useEffect(() => {
    const animation = Animated.sequence([
      Animated.delay(delay),
      Animated.timing(motion, { toValue: 1, duration: flightMs, useNativeDriver: true }),
      Animated.delay(settleMs),
      Animated.timing(motion, { toValue: 2, duration: fadeMs, useNativeDriver: true }),
    ])
    animation.start()
    return () => animation.stop()
  }, [delay, motion, fromOffset.x, fromOffset.y, toOffset.x, toOffset.y, flightMs, settleMs, fadeMs])
  const translateX = motion.interpolate({ inputRange: [0, 1, 2], outputRange: [fromOffset.x, toOffset.x, toOffset.x] })
  const translateY = motion.interpolate({ inputRange: [0, 1, 2], outputRange: [fromOffset.y, toOffset.y, toOffset.y] })
  const opacity = fadeIn
    ? motion.interpolate({ inputRange: [0, .15, 1, 2], outputRange: [0, 1, 1, 0] })
    : motion.interpolate({ inputRange: [0, 1, 2], outputRange: [1, 1, 0] })
  return (
    <Animated.View style={[styles.dealFlightCard, { opacity, transform: [{ translateX }, { translateY }] }]}>
      <Image source={CARD_BACK_IMG} style={styles.dealFlightImage} resizeMode="cover" />
    </Animated.View>
  )
}

function retireDurationFor(offsetCount: number): number {
  return offsetCount * RETIRE_STAGGER_MS + RETIRE_FLIGHT_MS + RETIRE_SETTLE_MS + RETIRE_FADE_MS
}

// Phase A เท่านั้น (เด็ค+ไพ่ลอย) — deckRef ให้ parent วัดพิกัดจริงของเด็คเอง, events เป็น offset จริงที่
// parent คำนวณมาให้แล้ว (null = ยังวัดพิกัดไม่ครบ จอมีแต่เด็คเปล่าๆ ไม่มีไพ่ลอยเลยสักใบ ไม่เริ่มจับเวลา
// Phase A จนกว่าจะพร้อม) — Phase B (พลิกหงาย) พลิกการ์ดจริงที่ CommunityRow/PlayerHandView ตรงตำแหน่ง/
// ขนาดเดียวกับตอนเล่นจริงแยกไปอยู่ที่ useDealReveal ด้านล่าง ไม่ใช่ overlay ลอยแยกอีกต่อไป
function DealIntroOverlay({ deckRef, events, onComplete }: { deckRef: React.Ref<View>; events: Point[] | null; onComplete: () => void }) {
  useEffect(() => {
    if (!events) return
    const phaseADuration = events.length * DEAL_STAGGER_MS + DEAL_FLIGHT_MS + DEAL_SETTLE_MS + DEAL_FADE_MS
    const doneTimer = setTimeout(onComplete, phaseADuration)
    return () => clearTimeout(doneTimer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events])

  return (
    <View pointerEvents="none" style={styles.dealLayer}>
      <View ref={deckRef} style={styles.dealDeck}><Image source={CARD_BACK_IMG} style={styles.dealDeckCard} resizeMode="cover" /></View>
      {events?.map((offset, index) => (
        <CardFlight key={index} delay={index * DEAL_STAGGER_MS} fromOffset={ZERO_POINT} toOffset={offset} fadeIn flightMs={DEAL_FLIGHT_MS} settleMs={DEAL_SETTLE_MS} fadeMs={DEAL_FADE_MS} />
      ))}
    </View>
  )
}

// เก็บไพ่กลับกองหลังรู้ผลแพ้ชนะแต่ละกอง (มติลุงเยาะ 2026-12-05) — ไพ่ทุกใบของกองที่หงายจบ (ผู้เล่น + AI
// ทุกตัว + กองกลาง) ไหลจากตำแหน่งจริงกลับไปซ้อนใต้เด็ค แล้วจางหายไป ให้จอสะอาดขึ้นทีละกอง (ดู
// buildRetireOffsets/retiringPile ใน TierDSolo — offsets คำนวณจาก dealTargets ตัวเดียวกับตอนแจก)
function PileRetireOverlay({ offsets }: { offsets: Point[] }) {
  return (
    <View pointerEvents="none" style={styles.dealLayer}>
      {offsets.map((offset, index) => (
        <CardFlight key={index} delay={index * RETIRE_STAGGER_MS} fromOffset={offset} toOffset={ZERO_POINT} fadeIn={false} flightMs={RETIRE_FLIGHT_MS} settleMs={RETIRE_SETTLE_MS} fadeMs={RETIRE_FADE_MS} />
      ))}
    </View>
  )
}

// Phase B: พลิกหงายทีละกอง G1→G2→G3 (มติลุงเยาะ 2026-12-05) — คืน revealedThrough/flippingPile ให้
// CommunityRow/PlayerHandView พลิกการ์ดจริงของตัวเองตรงตำแหน่ง/ขนาดเดียวกับตอนเล่นจริง (ไม่ใช่ overlay
// ลอยแยกแบบเดิม) เริ่มทำงานเมื่อ active=true (Phase A/DealIntroOverlay จบแล้ว) เรียก onDone ตอนกองที่ 3
// หงายเสร็จ — active=false (เริ่มแมตช์/เลเวลใหม่) รีเซ็ตกลับ 0/null ทันทีให้พร้อมสำหรับรอบถัดไป
function useDealReveal(active: boolean, onDone: () => void) {
  const [revealedThrough, setRevealedThrough] = useState<0 | 1 | 2 | 3>(0)
  const [flippingPile, setFlippingPile] = useState<TierDGameNumber | null>(null)
  const onDoneRef = useRef(onDone)
  onDoneRef.current = onDone

  useEffect(() => {
    if (!active) { setRevealedThrough(0); setFlippingPile(null); return }
    const timers: ReturnType<typeof setTimeout>[] = []
    ;([1, 2, 3] as TierDGameNumber[]).forEach((pile, idx) => {
      const flipAt = 300 + idx * (REVEAL_FLIP_MS + REVEAL_PILE_GAP_MS)
      timers.push(setTimeout(() => setFlippingPile(pile), flipAt))
      timers.push(setTimeout(() => {
        setRevealedThrough(pile)
        setFlippingPile(null)
        if (pile === 3) onDoneRef.current()
      }, flipAt + REVEAL_FLIP_MS))
    })
    return () => timers.forEach(clearTimeout)
  }, [active])

  return { revealedThrough, flippingPile }
}

// --- Overlay shell (Match/Level summary) ---
function CenterOverlay({ children }: { children: React.ReactNode }) {
  return (
    <View style={styles.overlayBackdrop}>
      <View style={styles.overlayCard}>{children}</View>
    </View>
  )
}

// COMBO/SUPER COMBO + mission streak ถูกคำนวณปิดท้ายตอน commitCurrentGame() ของ G3 แล้ว (ผ่าน
// commitTierDCombo) ก่อน finishMatch() จะสร้าง session ของ match ถัดไป — ของ match ที่เพิ่งจบ
// เลยยังอ่านได้จาก session.state ตรงๆ ใน MatchSummaryOverlay (Match 1-2) — ของ Match 3 (จบ Level)
// ไม่โชว์ combo แยกอีกต่อไปตั้งแต่เปลี่ยนมาใช้ TierDSoloResult (มติลุงเยาะ 2026-12-05)
function comboSummaryLine(session: TierDSoloSession): string | null {
  const bonus = session.state.comboBonuses?.[TIER_D_SOLO_HUMAN_ID] ?? 0
  const streakBonus = session.state.missionStreakBonusAward ?? 0
  const total = bonus + streakBonus
  if (total === 0) return null
  const kind = tierDComboKinds(session.state)[TIER_D_SOLO_HUMAN_ID]
  const label = kind === 'SUPER_COMBO' ? 'SUPER COMBO' : kind === 'COMBO' ? 'COMBO' : 'Mission streak'
  return `${label} +${total} pts`
}

function MatchSummaryOverlay({ session, matchNumber, scores, onContinue }: { session: TierDSoloSession; matchNumber: 1 | 2 | 3; scores: Record<string, number>; onContinue: () => void }) {
  const sorted = [...session.state.seats].sort((a, b) => (scores[b.id] ?? 0) - (scores[a.id] ?? 0))
  const combo = comboSummaryLine(session)
  return (
    <View>
      <Text style={styles.sectionTitle}>MATCH {matchNumber} COMPLETE</Text>
      {combo && <Text style={styles.comboBanner}>{combo}</Text>}
      {sorted.map(seat => (
        <Text key={seat.id} style={styles.scoreLine}>{seatLabel(session, seat.id)}: {scores[seat.id] ?? 0} pts</Text>
      ))}
      <GameActionButton label={`START MATCH ${matchNumber + 1}`} onPress={onContinue} accessibilityLabel={`Start Match ${matchNumber + 1}`} />
    </View>
  )
}

const styles = StyleSheet.create({
  table: { flex: 1 },
  analysisOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 20 },
  // หน้า Level Cleared เดิม (TierDSoloResult, มติลุงเยาะ 2026-12-05) — เต็มจอ ซ้อนบนทุกอย่างรวม VFX
  // แจกไพ่/เก็บไพ่กลับกอง (zIndex 65/70) เพราะเป็นสถานะจบเกมจริง ไม่ต้องเห็นโต๊ะด้านหลังอีก
  levelResultLayer: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 80, elevation: 80, backgroundColor: 'rgba(7,21,13,.92)' },
  levelResultTopBar: { position: 'absolute', top: 0, left: 0, right: 0, paddingHorizontal: 16, zIndex: 2 },
  levelResultTopLinks: { flexDirection: 'row', justifyContent: 'space-between' },
  levelResultLink: { color: GOLD, fontWeight: '800', fontSize: 12, letterSpacing: 0.5, paddingVertical: 10, paddingHorizontal: 6 },
  levelResultMilestone: { textAlign: 'center', color: GREEN_HI, fontSize: 13, fontWeight: '800', marginTop: 4 },
  exitLink: { color: GOLD, fontWeight: '800', fontSize: 11, letterSpacing: 0.5 },
  infoLine: { color: TEXT_FAINT, fontSize: 11, textAlign: 'center', marginTop: -2, marginBottom: 2 },
  sectionHint: { color: TEXT_DIM, fontSize: 13, marginBottom: 8, lineHeight: 18 },
  sectionTitle: { color: GOLD, fontSize: 18, fontWeight: '800', marginBottom: 10, textAlign: 'center' },

  // ตำแหน่งที่นั่ง AI แบบ absolute ตรงกับต้นแบบออนไลน์เดิม (top/left/center/right) — tableContent
  // ต้องมี flex:1 + position:relative ให้ botSeat (absolute) อิงตำแหน่งจากมันโดยไม่กินที่ใน flex flow จริง
  tableContent: { flex: 1, position: 'relative', minHeight: 170 },
  mainArea: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  botSeat: { position: 'absolute', top: 2, alignItems: 'center', gap: 5, zIndex: 3 },
  botLeft: { left: 4, alignItems: 'flex-start' },
  botCenter: { alignSelf: 'center' },
  botRight: { right: 4, alignItems: 'flex-end' },
  seatHud: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  seatHudText: { gap: 1, maxWidth: 105 },
  seatName: { color: TEXT, fontSize: 11, fontWeight: '800' },
  seatScoreLine: { color: GREEN_HI, fontSize: 10, fontWeight: '900' },
  playerHudRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, marginBottom: 2, flexWrap: 'wrap' },

  communityRow: { flexDirection: 'row', justifyContent: 'center', gap: 16, marginTop: 10 },
  communityPile: { alignItems: 'center' },
  communityLabel: { color: GOLD_ALT, fontSize: 10, fontWeight: '800', marginBottom: 3 },
  missionBadge: { color: GREEN_HI, fontSize: 8, fontWeight: '800', marginBottom: 3, maxWidth: 76, textAlign: 'center' },
  missionBadgeNegative: { color: RED },
  communityCardsRow: { flexDirection: 'row' },

  // อยู่แถวเดียวกับ SCORE ใน playerHudRow แล้ว (มติลุงเยาะ 2026-12-05) ไม่ใช่บรรทัดแยกด้านล่างเหมือนเดิม
  resultBanner: { color: TEXT, fontSize: 13, fontWeight: '700', flex: 1, flexShrink: 1 },
  missionResultBanner: { color: GOLD_ALT, fontSize: 12, fontWeight: '700', textAlign: 'center', marginTop: 2 },
  comboBanner: { color: GREEN_HI, fontSize: 15, fontWeight: '900', textAlign: 'center', marginBottom: 8 },
  foulBanner: { textAlign: 'center', fontSize: 12, fontWeight: '700', marginTop: 10 },
  foulBannerLegal: { color: GREEN_HI },
  foulBannerIllegal: { color: RED },
  undoLink: { color: GOLD, fontSize: 12, fontWeight: '800', textAlign: 'center', marginTop: 4, textDecorationLine: 'underline' },

  itemRail: { flexDirection: 'row', justifyContent: 'center', gap: 8, marginTop: 8, flexWrap: 'wrap' },
  itemButton: { borderWidth: 1, borderColor: BORDER, borderRadius: 8, paddingVertical: 5, paddingHorizontal: 10, backgroundColor: 'rgba(7,21,13,.55)' },
  itemButtonActive: { borderColor: GOLD, backgroundColor: 'rgba(255,215,106,.18)' },
  itemButtonDisabled: { opacity: 0.35 },
  itemButtonLabel: { color: TEXT, fontSize: 10, fontWeight: '800' },
  itemHint: { width: '100%', color: GOLD_ALT, fontSize: 11, fontWeight: '700', textAlign: 'center', marginTop: 4 },
  doublePickRow: { flexDirection: 'row', gap: 8, marginTop: 4 },
  doublePickButton: { borderWidth: 1, borderColor: GOLD, borderRadius: 8, paddingVertical: 4, paddingHorizontal: 12 },
  doublePickLabel: { color: GOLD, fontSize: 11, fontWeight: '800' },

  handWrap: { position: 'relative', marginTop: 'auto' },
  handArea: {},
  actionBar: { alignItems: 'center', paddingTop: 8, paddingHorizontal: 20 },

  // VFX แจกไพ่ตอนเริ่มแมตช์ (ดู DealIntroOverlay) — เด็ค+ไพ่ลอยเป็น absoluteFill ซ้อนบนโต๊ะทั้งหมด
  dealLayer: { ...StyleSheet.absoluteFill, zIndex: 65, elevation: 65, alignItems: 'center' },
  dealDeck: { position: 'absolute', top: '50%', marginTop: -21, left: '50%', marginLeft: -15 },
  dealDeckCard: { width: 30, height: 42, borderRadius: 4, borderWidth: 1, borderColor: 'rgba(255,215,106,.6)' },
  dealFlightCard: { position: 'absolute', top: '50%', marginTop: -21, left: '50%', marginLeft: -15 },
  dealFlightImage: { width: 30, height: 42, borderRadius: 4 },

  scoreLine: { color: TEXT, fontSize: 15, fontWeight: '600', marginBottom: 6, textAlign: 'center' },

  overlayBackdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,.72)', padding: 20 },
  overlayCard: { width: '100%', maxWidth: 420, backgroundColor: BG_ALT, borderRadius: 16, borderWidth: 2, borderColor: GOLD, padding: 20 },
})
