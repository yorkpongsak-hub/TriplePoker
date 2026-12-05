// app/game/tier-d/index.tsx
// Tier D Solo - ออฟไลน์ล้วน เรียก tierDSoloLocalRuntime ตรงๆ ไม่มี socket/Supabase แล้ว
// โต๊ะเฟลต์หน้าเดียวแบบ Tier C (มติลุงเยาะ 2026-12-04: "🅰️ ใช้ component ชุดเดิมของ Tier C")
// รียูส SharedGameTableSurface/PlayerHandView/BossHandRow/GameTopBar/GameActionButton ของ Tier C ตรงๆ
// state/handler ทุกตัวด้านล่างเหมือนเดิมทั้งหมด เปลี่ยนแค่ชั้น JSX/style

import React, { useEffect, useMemo, useRef, useState } from 'react'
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
import SoloLevelRewardSummary from '../../../src/components/game/SoloLevelRewardSummary'
import GameTopBar from '../../../src/components/game/GameTopBar'
import { SharedGameTableFrame, SharedGameTableSurface } from '../../../src/components/game/SharedGameTable'
import PlayerHandView, { type HandCardData } from '../../../src/components/game/PlayerHandView'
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
  // item: Swap รอ "จิ้มการ์ดใบถัดไปในมือ" ก่อนถึงจะใช้จริง — true ระหว่างรอผู้เล่นเลือกใบ
  const [swapArmed, setSwapArmed] = useState(false)
  // item: Double Pile ต้องเลือกว่า G ไหน (1/2/3) ก่อนจะหักสต็อกจริง — true ระหว่างโชว์ตัวเลือก G1/G2/G3
  const [doublePicking, setDoublePicking] = useState(false)
  // คะแนนก่อนเปิดไพ่กองปัจจุบัน เก็บไว้ให้ item "undo" ย้อนกลับได้ตรงค่าเดิม (ดู undoFoulRecovery)
  const preRevealScoresRef = useRef<Record<string, number>>({})
  const itemStock = usePlayerStore(state => state.profile?.tierDSolo.items)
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
    undoFoulRecovery(session, preRevealScoresRef.current)
    setSession({ ...session })
    setSelected(null)
    setResolution(null)
    setPileShowcase(null)
    setPhase('arranging')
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
    setSwapArmed(false)
    setDoublePicking(false)
    setAnalysisOpen(false)
    setDealIntroDone(false)
    setPhase('arranging')
  }

  const opponents = session.state.seats.filter(seat => seat.isBot)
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
              />
            ))}
            <View style={styles.mainArea}>
              <CommunityRow community={session.state.communityPiles} missions={session.state.missions} metrics={seatCardMetrics(opponents.length)} hidden={!dealIntroDone} />
            </View>
          </View>

          {!dealIntroDone && (
            <DealIntroOverlay
              seatCount={opponents.length}
              communityCodes={[0, 1, 2].map(i => session.state.communityPiles[pileKeyFor((i + 1) as TierDGameNumber)].map(cardCode)) as [string[], string[], string[]]}
              handCodes={[arrangement.pile1.map(cardCode), arrangement.pile2.map(cardCode), arrangement.pile3.map(cardCode)]}
              onComplete={() => setDealIntroDone(true)}
            />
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
              onComplete={() => setPileShowcase(null)}
            />
          )}

          {phase === 'revealed' && resolution && !pileShowcase && (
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
              {dealIntroDone ? (
                <PlayerHandView
                  piles={handPiles}
                  selected={selected ? { pi: selected.pile - 1, ci: selected.index } : null}
                  onCardPress={(pi, ci) => handleCardTap((pi + 1) as TierDGameNumber, ci)}
                  isVip={false}
                />
              ) : (
                <FaceDownHandPlaceholder />
              )}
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
            {phase === 'revealed' && resolution && (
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
              <CenterOverlay>
                <LevelCompleteOverlay session={session} level={session.state.level} outcome={levelOutcome} onNextLevel={handleNextLevel} onExit={handleLevelCompleteExit} onOpenAnalysis={() => setAnalysisOpen(true)} />
              </CenterOverlay>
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
function BotSeat({ seat, score, revealed, seatCount, index }: {
  seat: TierDSoloSession['state']['seats'][number]
  score: number
  revealed: string[]
  seatCount: number
  index: number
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
      <BossHandRow revealed={revealed} showPileLabels={false} showFrame={false} cardW={metrics.cardW} cardH={metrics.cardH} overlap={metrics.overlap} twoRows={seatCount === 2} />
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
// hidden (มติลุงเยาะ 2026-12-05 — VFX แจกไพ่): ระหว่างแจกไพ่/ก่อนหงาย ให้โชว์หลังไพ่แทนของจริงทั้งหมด
// DealIntroOverlay เป็นคนคว่ำ/หงาย label+mission badge ยังโชว์ตามปกติ (ไม่ได้ spoil หน้าไพ่)
function CommunityRow({ community, missions, metrics, hidden = false }: { community: TierDSoloSession['state']['communityPiles']; missions: Mission[]; metrics: { cardW: number; cardH: number }; hidden?: boolean }) {
  const cardStyle = { width: metrics.cardW, height: metrics.cardH }
  const overlapStyle = { marginLeft: -Math.round(metrics.cardW * 0.34) }
  return (
    <View style={styles.communityRow}>
      {([1, 2, 3] as TierDGameNumber[]).map(game => {
        const mission = missions.find(m => m.pile === game)
        return (
        <View key={game} style={styles.communityPile}>
          <Text style={styles.communityLabel}>G{game}</Text>
          {mission && (
            <Text style={[styles.missionBadge, mission.negative && styles.missionBadgeNegative]} numberOfLines={1}>
              {missionLabel(mission)}
            </Text>
          )}
          <View style={styles.communityCardsRow}>
            {community[pileKeyFor(game)].map((card, index) => (
              <Image
                key={cardCode(card)}
                source={hidden ? CARD_BACK_IMG : CARD_IMG[cardCode(card)]}
                resizeMode="contain"
                style={[cardStyle, index > 0 && overlapStyle]}
              />
            ))}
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
const DEAL_STAGGER_MS = 65
const DEAL_FLIGHT_MS = 240
const DEAL_SETTLE_MS = 70
const DEAL_FADE_MS = 200
const REVEAL_FLIP_MS = 650
const REVEAL_PILE_GAP_MS = 850

type DealEvent = { seat: 'ai' | 'player' | 'community'; seatIndex: number }

// pile1=3, pile2=3, pile3=5 ใบ/คน — แจกสลับ AI1..AIn, Player ทีละใบจนครบใบนั้นของทุกคน วนจน 3 กอง
// (เหมือนเดียลเลอร์เดินแจกรอบโต๊ะจริง) ปิดท้ายด้วยกองกลาง 3 กอง กองละ 2 ใบ ไม่สลับกับใคร
function buildDealEvents(seatCount: number): DealEvent[] {
  const events: DealEvent[] = []
  for (const pileSize of [3, 3, 5]) {
    for (let c = 0; c < pileSize; c++) {
      for (let ai = 0; ai < seatCount; ai++) events.push({ seat: 'ai', seatIndex: ai })
      events.push({ seat: 'player', seatIndex: 0 })
    }
  }
  for (let pileIdx = 0; pileIdx < 3; pileIdx++) {
    events.push({ seat: 'community', seatIndex: pileIdx })
    events.push({ seat: 'community', seatIndex: pileIdx })
  }
  return events
}

// ระยะลอย (dx,dy) จากเด็ค (อยู่เหนือ PlayerHud) ไปยังพื้นที่คร่าวๆ ของปลายทาง — AI ขึ้นไปบนสุด (ตำแหน่ง
// เดียวกับแนว seatPosition), กองกลางขึ้นไปกลางๆ, มือผู้เล่นลงมาเล็กน้อย (อยู่ใกล้เด็คที่สุดอยู่แล้ว)
function dealTargetOffset(event: DealEvent, seatCount: number): { x: number; y: number } {
  if (event.seat === 'player') return { x: 0, y: 72 }
  if (event.seat === 'community') return { x: (event.seatIndex - 1) * 68, y: -72 }
  const index = event.seatIndex
  if (seatCount === 1) return { x: 0, y: -212 }
  if (seatCount === 2) return { x: index === 0 ? -95 : 95, y: -195 }
  return { x: index === 0 ? -115 : index === 1 ? 0 : 115, y: index === 1 ? -228 : -195 }
}

function DealFlight({ delay, targetOffset }: { delay: number; targetOffset: { x: number; y: number } }) {
  const motion = useRef(new Animated.Value(0)).current
  useEffect(() => {
    const animation = Animated.sequence([
      Animated.delay(delay),
      Animated.timing(motion, { toValue: 1, duration: DEAL_FLIGHT_MS, useNativeDriver: true }),
      Animated.delay(DEAL_SETTLE_MS),
      Animated.timing(motion, { toValue: 2, duration: DEAL_FADE_MS, useNativeDriver: true }),
    ])
    animation.start()
    return () => animation.stop()
  }, [delay, motion, targetOffset.x, targetOffset.y])
  const translateX = motion.interpolate({ inputRange: [0, 1, 2], outputRange: [0, targetOffset.x, targetOffset.x] })
  const translateY = motion.interpolate({ inputRange: [0, 1, 2], outputRange: [0, targetOffset.y, targetOffset.y] })
  const opacity = motion.interpolate({ inputRange: [0, .15, 1, 2], outputRange: [0, 1, 1, 0] })
  return (
    <Animated.View style={[styles.dealFlightCard, { opacity, transform: [{ translateX }, { translateY }] }]}>
      <Image source={CARD_BACK_IMG} style={styles.dealFlightImage} resizeMode="cover" />
    </Animated.View>
  )
}

function DealIntroOverlay({ seatCount, communityCodes, handCodes, onComplete }: {
  seatCount: number
  communityCodes: [string[], string[], string[]]
  handCodes: [string[], string[], string[]]
  onComplete: () => void
}) {
  const dealEvents = useMemo(() => buildDealEvents(seatCount), [seatCount])
  const phaseADuration = dealEvents.length * DEAL_STAGGER_MS + DEAL_FLIGHT_MS + DEAL_SETTLE_MS + DEAL_FADE_MS
  const [revealPile, setRevealPile] = useState<0 | 1 | 2 | null>(null)

  useEffect(() => {
    const timers = ([0, 1, 2] as const).map(pileIdx => setTimeout(() => setRevealPile(pileIdx), phaseADuration + 300 + pileIdx * REVEAL_PILE_GAP_MS))
    const doneTimer = setTimeout(onComplete, phaseADuration + 300 + 2 * REVEAL_PILE_GAP_MS + REVEAL_FLIP_MS + 500)
    return () => { timers.forEach(clearTimeout); clearTimeout(doneTimer) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phaseADuration])

  return (
    <View pointerEvents="none" style={styles.dealLayer}>
      <View style={styles.dealDeck}><Image source={CARD_BACK_IMG} style={styles.dealDeckCard} resizeMode="cover" /></View>
      {dealEvents.map((event, index) => (
        <DealFlight key={index} delay={index * DEAL_STAGGER_MS} targetOffset={dealTargetOffset(event, seatCount)} />
      ))}
      {revealPile !== null && (
        <View key={revealPile} style={styles.dealRevealGroup}>
          <Text style={styles.dealRevealLabel}>G{revealPile + 1}</Text>
          <View style={styles.dealRevealRow}>
            {communityCodes[revealPile].map((code, i) => <AnimatedCardFlip key={`c-${i}`} cardKey={code} delay={i * 90} width={40} height={58} />)}
            <View style={styles.dealRevealDivider} />
            {handCodes[revealPile].map((code, i) => <AnimatedCardFlip key={`h-${i}`} cardKey={code} delay={i * 90} width={48} height={70} />)}
          </View>
        </View>
      )}
    </View>
  )
}

// ไพ่คว่ำแทนมือผู้เล่นจริงระหว่างแจก (เลย์เอาต์คร่าวๆ ตาม Free mode ของ PlayerHandView — ไม่ต้อง
// คำนวณ responsive layout จริงเพราะเป็นแค่ placeholder ชั่วคราว ไม่กดอะไรได้)
function FaceDownHandPlaceholder() {
  const pileSizes = [3, 3, 5]
  const renderPile = (pi: number) => (
    <View key={pi} style={styles.dealHandPileRow}>
      {Array.from({ length: pileSizes[pi] }).map((_, ci) => (
        <Image key={ci} source={CARD_BACK_IMG} style={[styles.dealHandCard, ci > 0 && styles.dealHandCardOverlap]} resizeMode="cover" />
      ))}
    </View>
  )
  return (
    <View style={styles.dealHandPlaceholder}>
      <View style={styles.dealHandTopRow}>{renderPile(0)}{renderPile(1)}</View>
      {renderPile(2)}
    </View>
  )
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
// เลยยังอ่านได้จาก session.state ตรงๆ ไม่ว่าจะโผล่ใน MatchSummaryOverlay (Match 1-2) หรือ
// LevelCompleteOverlay (Match 3 ซึ่งไม่มี MatchSummaryOverlay คั่นก่อนจบ Level)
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

function LevelCompleteOverlay({ session, level, outcome, onNextLevel, onExit, onOpenAnalysis }: {
  session: TierDSoloSession
  level: number
  outcome: { playerWon: boolean; rewardedItems: { item: TierDItemKey; quantity: number }[]; milestoneTokensGranted: number }
  onNextLevel: () => void
  onExit: () => void
  onOpenAnalysis: () => void
}) {
  const combo = comboSummaryLine(session)
  return (
    <View>
      {outcome.playerWon ? (
        <>
          <Text style={styles.levelUpBanner}>LEVEL UP!</Text>
          <Text style={styles.sectionHint}>Level {level + 1} unlocked.</Text>
        </>
      ) : (
        <Text style={styles.levelFailedBanner}>LEVEL NOT CLEARED - try Level {level} again.</Text>
      )}

      {combo && <Text style={styles.comboBanner}>{combo}</Text>}

      <SoloLevelRewardSummary
        rewardedItems={outcome.rewardedItems}
        milestoneTokensGranted={outcome.milestoneTokensGranted}
        styles={{ rewardBox: styles.rewardBox, rewardTitle: styles.rewardTitle, rewardLine: styles.rewardLine, milestoneLine: styles.milestoneLine }}
      />

      {/* Post-match Analysis ฟรีให้ทุกคน (มติลุงเยาะ 2026-12-04) - เปิดได้ทั้งชนะและแพ้ */}
      <GameActionButton label="MATCH ANALYSIS" variant="secondary" onPress={onOpenAnalysis} accessibilityLabel="Open match analysis" style={styles.overlayButtonGap} />

      {outcome.playerWon ? (
        <>
          <GameActionButton label={`PLAY LEVEL ${level + 1}`} onPress={onNextLevel} accessibilityLabel={`Play Level ${level + 1}`} style={styles.overlayButtonGap} />
          <GameActionButton label="SAVE & EXIT" variant="secondary" onPress={onExit} accessibilityLabel="Save and exit" style={styles.overlayButtonGap} />
        </>
      ) : (
        // แพ้ = กลับไปเลือกโหมดใหม่ของ level เดิมเสมอ (ไม่เล่นต่อในหน้านี้ตรงๆ แล้ว) — ให้สลับไปลอง
        // Stack แทนได้จาก mode-select ตามมติ Chunk 3 (ดู docs/reference/stack_prototype.html)
        <GameActionButton label="CONTINUE" onPress={onExit} accessibilityLabel="Continue" style={styles.overlayButtonGap} />
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  table: { flex: 1 },
  analysisOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 20 },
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
  dealDeck: { position: 'absolute', bottom: 230, left: '50%', marginLeft: -15 },
  dealDeckCard: { width: 30, height: 42, borderRadius: 4, borderWidth: 1, borderColor: 'rgba(255,215,106,.6)' },
  dealFlightCard: { position: 'absolute', bottom: 230, left: '50%', marginLeft: -15 },
  dealFlightImage: { width: 30, height: 42, borderRadius: 4 },
  dealRevealGroup: { position: 'absolute', top: '38%', alignItems: 'center' },
  dealRevealLabel: { color: GOLD_ALT, fontSize: 13, fontWeight: '900', letterSpacing: 1, marginBottom: 6 },
  dealRevealRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  dealRevealDivider: { width: 1, height: 44, backgroundColor: 'rgba(255,215,106,.6)', marginHorizontal: 8 },
  // placeholder ไพ่คว่ำแทนมือผู้เล่นจริงระหว่างแจก (ดู FaceDownHandPlaceholder)
  dealHandPlaceholder: { alignItems: 'center', gap: 6, paddingVertical: 14 },
  dealHandTopRow: { flexDirection: 'row', gap: 16 },
  dealHandPileRow: { flexDirection: 'row', alignItems: 'center' },
  dealHandCard: { width: 62, height: 90, borderRadius: 4, borderWidth: 1, borderColor: 'rgba(201,168,76,.65)' },
  dealHandCardOverlap: { marginLeft: -24 },

  scoreLine: { color: TEXT, fontSize: 15, fontWeight: '600', marginBottom: 6, textAlign: 'center' },
  levelUpBanner: { color: GOLD, fontSize: 28, fontWeight: '900', textAlign: 'center', marginBottom: 6, letterSpacing: 1.5 },
  levelFailedBanner: { color: RED, fontSize: 17, fontWeight: '800', textAlign: 'center', marginBottom: 12 },
  rewardBox: { backgroundColor: PANEL, borderRadius: 12, borderWidth: 1, borderColor: BORDER, padding: 12, marginTop: 14, marginBottom: 14 },
  rewardTitle: { color: GOLD_ALT, fontSize: 13, fontWeight: '700', marginBottom: 6 },
  rewardLine: { color: TEXT_DIM, fontSize: 13, marginBottom: 2, textTransform: 'capitalize' },
  milestoneLine: { color: GREEN_HI, fontSize: 14, fontWeight: '700', textAlign: 'center', marginTop: 12 },
  overlayButtonGap: { marginTop: 8 },

  overlayBackdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,.72)', padding: 20 },
  overlayCard: { width: '100%', maxWidth: 420, backgroundColor: BG_ALT, borderRadius: 16, borderWidth: 2, borderColor: GOLD, padding: 20 },
})
