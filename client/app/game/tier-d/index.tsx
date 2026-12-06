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
  prefetchTierDSoloNextMatch,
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
import { defaultTierDArrangement, tierDComboKinds, tierDRiseTwoMatchActive, tierDRiseLastMatchNumber, type TierDArrangement, type TierDGameNumber, type TierDGameResolution } from '../../../src/offline/engine/tierDSolo'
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
import { playCardReveal, playCardShuffle, playCardArrange1, playCardArrange2, playReadyButton, playPokerChip, playBossPileWinThunder, playPileWinVoice, playMatchWin } from '../../../src/services/gameSfxService'
import { TierDVIPAnalysis, tierDAnalysisSnapshotFromMatch } from '../../../src/components/game/TierDVIPAnalysis'
import { handRankKey, t } from '../../../src/i18n'
import { useI18n } from '../../../src/i18n/store'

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

// สรุปไพ่ชนะทั้ง 3 กองพร้อมกัน ก่อนเข้าหน้า Match Result (มติลุงเยาะ 2026-12-05 — 🅰️ MVP) — ไพ่ 5 ใบ/กอง
// เคยหงายโชว์ผ่าน WinnerHandShowcase มาแล้วทีละกองตอนหงายผล ตรงนี้แค่อ่าน session.state.gameResults ที่
// ครบ 3 entry แล้ว (push ทันทีตอนหงายไพ่แต่ละกอง ไม่ต้องรอ Commit) มาเรียงซ้ำเฉยๆ ไม่ใช่สร้างข้อมูลใหม่
type MatchPileSummaryEntry = { pile: TierDGameNumber; cards: string[]; youWon: boolean; handRanking: string }
function buildMatchPileSummary(session: TierDSoloSession): MatchPileSummaryEntry[] | null {
  const results = session.state.gameResults
  if (results.length !== 3) return null
  return results.map(result => {
    const winnerId = result.winnerId
    const hand = winnerId ? result.hands[winnerId] : undefined
    const cards = hand && hand.bestFive.length === 5 ? hand.bestFive.map(cardCode) : []
    return { pile: result.game, cards, youWon: winnerId === TIER_D_SOLO_HUMAN_ID, handRanking: hand?.rank ?? '' }
  })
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
  // บั๊ก 2026-12-05 ที่ลุงเยาะแจ้งซ้ำ ("ต้องกดหลายครั้งและรอนาน"): handleContinue() เป็น synchronous ล้วน
  // (รวม AI arrangement search ถ้า prefetch ไม่ทันจริง) — RN ส่ง touch event ที่ค้างคิวมาเป็นงานแยกทีละ
  // ครั้งให้ JS thread โดยไม่สนว่า React commit state ใหม่ (phase/resolution) ไปแล้วหรือยัง ถ้าผู้เล่นใจร้อน
  // แตะซ้ำตอนจอยังค้างอยู่ แตะที่ 2/3 จะยิง handleContinue() ซ้ำด้วย closure ของ state เดิม (ปุ่มยังไม่ถูก
  // re-render ให้หายไปจริง) ทำให้ cumulativeScores/analysisSnapshots บวกซ้ำ และต้องคำนวณ AI search ใหม่อีก
  // รอบ (prefetch cache ถูกใช้/ล้างไปตั้งแต่ครั้งแรกแล้ว) ยิ่งกดยิ่งค้างนานขึ้นสมทบกัน — ตั้งใจไม่ reset
  // ตอนจบ handleContinue() เอง (เขียนซ้ำไม่ทัน การ์ดกันต้องอยู่ยันจน React commit จริง) ใช้ effect ด้านล่าง
  // (ผูกกับ phase/resolution ที่เปลี่ยนจริงหลัง commit) เป็นตัว reset แทน
  const continuingRef = useRef(false)
  // callback ที่ค้างไว้ให้ WinStreakSun's onFinish เรียกต่อ (ดู comment ที่ handleContinue's
  // level_complete branch) — null เมื่อไม่มีอะไรรอ (เช่น path YOU_WIN ธรรมดาใช้ setTimeout ตรงๆ ไม่ผ่าน ref นี้)
  const pendingLevelFinalizeRef = useRef<(() => void) | null>(null)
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
  // สรุปไพ่ชนะ 3 กองพร้อมกัน (มติลุงเยาะ 2026-12-05) — ไม่ null เฉพาะช่วงหลัง G3 หงาย/retire VFX จบ
  // ก่อนไปต่อ matchSummary/levelComplete เท่านั้น ดู buildMatchPileSummary ด้านบน
  const [matchPileSummary, setMatchPileSummary] = useState<MatchPileSummaryEntry[] | null>(null)
  // VFX แจกไพ่ตอนเริ่มแมตช์ (มติลุงเยาะ 2026-12-05 — เล่นเต็มทุกครั้ง กดข้ามไม่ได้) false = กำลังแจก/
  // ยังไม่หงาย ต้องซ่อนไพ่กองกลาง+มือผู้เล่นจริงไว้ก่อน (ดู DealIntroOverlay) true = แจกจบแล้ว โชว์ตามปกติ
  const [dealIntroDone, setDealIntroDone] = useState(false)
  // true = เด็คลอยแจกครบแล้ว (Phase A ของ DealIntroOverlay จบ) ถึงจะเริ่มพลิกหงายทีละกองได้
  // (อัปเดต 2026-12-05: แยก Phase A ออกจาก Phase B แล้ว — Phase B ไม่ใช่ overlay ลอยแยกอีกต่อไป แต่พลิก
  // การ์ดจริงที่ CommunityRow/PlayerHandView ตรงตำแหน่ง/ขนาดเดียวกับตอนเล่นจริงเลย ดู useDealReveal ด้านล่าง)
  const [dealFlightDone, setDealFlightDone] = useState(false)
  const { revealedThrough, flippingPile } = useDealReveal(dealFlightDone, () => setDealIntroDone(true))
  const opponents = session.state.seats.filter(seat => seat.isBot)
  // Full System (มติลุงเยาะ 2026-12-05 — Rise 2 แมตซ์/Level, แก้ไขรอบสอง: จำกัดเฉพาะ League ที่มี AI
  // 1 ตัว): AI กอง 3 มีไพ่น้อยกว่าผู้เล่น 1 ใบเฉพาะ Match 1 ของ League AI 1 ตัวเท่านั้น (3-3-4 vs
  // ผู้เล่น 3-3-5 ตลอด) — Match 2 ของ League นั้น และทุกแมตช์ของ League AI 2-3 ตัว (โครงสร้างเดิม 3
  // แมตซ์/เลเวล) AI ได้ 5 ใบเท่าผู้เล่นตามปกติ ใช้ตัวเดียวคุมทั้ง BossHandRow's pileSizes และ
  // deal/retire/restore VFX ให้จำนวนไพ่ลอย/แสดงตรงกับไพ่จริงเสมอ
  const lastMatchNumber = tierDRiseLastMatchNumber(session.state.level)
  const aiPile3Size = tierDRiseTwoMatchActive(session.state.level) && session.matchNumber === 1 ? 4 : 5

  // Full System ตำแหน่งจริง (มติลุงเยาะ 2026-12-05) — พิกัดจริงบนจอของเด็ค/กองทิ้ง/ไพ่กองกลาง 6 ใบ/
  // กลุ่มไพ่ AI ต่อกอง/ไพ่มือผู้เล่น 11 ใบ วัดครั้งเดียวตอน mount (ตำแหน่ง UI ไม่ขยับข้ามแมตช์/เลเวล) แล้ว
  // ใช้คำนวณ offset ของไพ่ลอยทั้งตอนแจก (deck→จริง) และตอนเก็บกลับหลังรู้ผลแพ้ชนะ (จริง→discard) ดู
  // measureDealTargets — deck/discard เป็นกองจริงที่โชว์ค้างอยู่เหนือชื่อผู้เล่นตลอดเกม (มติลุงเยาะ: ไพ่
  // สำรับซ้าย+จำนวนที่เหลือ / ไพ่ที่เล่นไปแล้วกองขวา Top เดียวกัน ไม่ใช่ลอยคืนที่เดิมแบบเดิม) ไม่ต้องมี
  // สำเนาพิกัด "ตอนแจกจริง" แยกอีกต่อไปเพราะไม่มี VFX คืนไพ่กลับตำแหน่งเดิมแล้ว
  const [dealTargets, setDealTargets] = useState<DealTargets | null>(null)
  const deckRef = useRef<View>(null)
  const discardRef = useRef<View>(null)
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
  // skipPiles (มติลุงเยาะ 2026-12-05 — Full System recenter): กองที่เก็บกลับไปแล้วไม่มีโหนดให้วัดอีกต่อไป
  // (ดู CommunityRow/BossHandRow's omitPiles, PlayerHandView's visiblePiles ที่ไม่ render กองนั้นเลยให้กอง
  // ที่เหลือขยับมากึ่งกลาง) ข้ามไปเฉยๆ ไม่ถือเป็นพลาด ต่างจากตอน mount ที่ทุกกองต้องวัดได้ครบ (skipPiles ว่าง)
  const measureDealTargets = useCallback((skipPiles: Set<0 | 1 | 2> = new Set()): Promise<DealTargets | null> => {
    const measureOne = (ref: any): Promise<Point | null> => new Promise(resolve => {
      if (!ref?.measureInWindow) { resolve(null); return }
      ref.measureInWindow((x: number, y: number, width: number, height: number) => resolve({ x: x + width / 2, y: y + height / 2 }))
    })
    return (async () => {
      const deck = await measureOne(deckRef.current)
      if (!deck) return null
      const discard = await measureOne(discardRef.current)
      if (!discard) return null
      const community: [Point[], Point[], Point[]] = [[], [], []]
      for (let p = 0; p < 3; p++) {
        if (skipPiles.has(p as 0 | 1 | 2)) continue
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
          if (skipPiles.has(p as 0 | 1 | 2)) { ai[s][p] = ZERO_POINT; continue }
          const point = await measureOne(aiRefs.current.get(`${s}-${p}`))
          if (!point) return null
          ai[s][p] = point
        }
      }
      const handRaw = await handViewRef.current?.measureCards()
      if (!handRaw) return null
      const hand = handRaw.map(entry => ({ pi: entry.position.pi as 0 | 1 | 2, ci: entry.position.ci, x: entry.x + entry.width / 2, y: entry.y + entry.height / 2 }))
      return { deck, discard, community, ai, hand }
    })()
  }, [opponents.length])
  // วัดพิกัดจริงตอน mount และทุกครั้งที่ dealTargets ถูกเคลียร์เป็น null (handleNextLevel เลเวลใหม่
  // อาจเปลี่ยน seatCount) — รอ 1 เฟรมให้ layout commit จริงก่อน retry กันพลาดจังหวะแรก (อย่าง view ยังไม่
  // layout) ถ้าพลาดครบ 10 ครั้งค่อย fallback เป็นจุดเด็คล้วน (ดู offsetFromDeck) กันเกมค้างทั้งกระดานถ้าวัด
  // พิกัดจริงไม่ได้เลยในอุปกรณ์แปลกๆ · บั๊กที่แก้: เดิม deps มีแค่ [measureDealTargets] ซึ่งเปลี่ยน
  // reference ก็ต่อเมื่อ opponents.length เปลี่ยนเท่านั้น ถ้าเลเวลใหม่มี AI จำนวนเท่าเดิม effect นี้จะไม่รัน
  // ซ้ำเลย ทำให้ setDealTargets(null) ใน handleNextLevel ไม่มีผล จอไม่แจกไพ่ให้ค้างตลอด
  useEffect(() => {
    if (dealTargets) return
    let cancelled = false
    let attempt = 0
    const tryMeasure = () => {
      void measureDealTargets().then(result => {
        if (cancelled) return
        if (result) { setDealTargets(result); return }
        attempt += 1
        if (attempt < 10) setTimeout(tryMeasure, 60)
        else setDealTargets({ deck: ZERO_POINT, discard: ZERO_POINT, community: [[], [], []], hand: [], ai: [] })
      })
    }
    const raf = requestAnimationFrame(tryMeasure)
    return () => { cancelled = true; cancelAnimationFrame(raf) }
  }, [dealTargets, measureDealTargets])
  const dealEvents = useMemo(() => buildDealEvents(opponents.length, aiPile3Size), [opponents.length, aiPile3Size])
  const dealOffsets = useMemo<Point[] | null>(() => {
    if (!dealTargets) return null
    return dealEvents.map(event => offsetFromDeck(targetCenterFor(event, dealTargets), dealTargets.deck))
  }, [dealEvents, dealTargets])
  // ไพ่ทุกใบของกองที่หงายจบ (ผู้เล่น + AI ทุกตัว + กองกลาง ทั้งผู้ชนะและผู้แพ้) ลอยไปกองทิ้งทางขวา — ไม่ใช่
  // กลับเด็คทางซ้าย (มติลุงเยาะ 2026-12-05 แก้ไขรอบสอง: เด็ค=สำรับที่ยังไม่แจก กองทิ้ง=เล่นไปแล้ว คนละกอง)
  const buildRetireOffsets = useCallback((pile: TierDGameNumber): Point[] => {
    if (!dealTargets) return []
    const pi = (pile - 1) as 0 | 1 | 2
    const playerPileSize = TIER_D_PILE_SIZES[pi]
    const aiPileSize = pi === 2 ? aiPile3Size : TIER_D_PILE_SIZES[pi]
    const offsets: Point[] = []
    for (let c = 0; c < 2; c++) offsets.push(offsetFromDeck(dealTargets.community[pi]?.[c] ?? null, dealTargets.discard))
    for (let c = 0; c < playerPileSize; c++) {
      const hit = dealTargets.hand.find(h => h.pi === pi && h.ci === c)
      offsets.push(offsetFromDeck(hit ? { x: hit.x, y: hit.y } : null, dealTargets.discard))
    }
    for (let s = 0; s < opponents.length; s++) {
      const offset = offsetFromDeck(dealTargets.ai[s]?.[pi] ?? null, dealTargets.discard)
      for (let c = 0; c < aiPileSize; c++) offsets.push(offset)
    }
    return offsets
  }, [dealTargets, opponents.length, aiPile3Size])
  // ไพ่กองที่หงายรู้ผลแพ้ชนะแล้วไหลไปกองทิ้ง (มติลุงเยาะ 2026-12-05) — retiredPiles ซ่อนไพ่ของกองนั้น
  // ถาวรจนจบแมตช์ (community/AI/มือผู้เล่น) ดู handleRetirePile ด้านล่างที่ trigger ตอน pileShowcase เคลียร์
  const [retiringPile, setRetiringPile] = useState<TierDGameNumber | null>(null)
  const [retireOffsets, setRetireOffsets] = useState<Point[] | null>(null)
  const [retiredPiles, setRetiredPiles] = useState<TierDGameNumber[]>([])
  const handledRetireRef = useRef(new Set<TierDGameNumber>())
  // discardBase (มติลุงเยาะ 2026-12-05 รอบที่หก — ลุงเยาะแจ้งว่าเล่นแมตช์ 2 แล้วกองทิ้งรีเซ็ตเป็น 0 ทั้ง
  // ที่ควรเพิ่มขึ้นต่อเนื่อง): retiredPiles reset เป็น [] ทุกครั้งที่เริ่มแมตช์ใหม่ (จำเป็น — ใช้ tracking
  // ว่า G1/G2/G3 ของแมตช์ปัจจุบันไหนถูกเก็บไปกองทิ้งแล้วบ้าง สำหรับ VFX/ซ่อนไพ่) แต่ League AI 1 ตัวใช้
  // สำรับเดียวกันต่อเนื่อง 2 แมตช์จริง (ดู dealTierDSoloMatch2 — ไม่ reshuffle ใหม่ ดู aiPile3Size ด้านบน)
  // กองทิ้งที่โชว์ผู้เล่นจึงต้องนับรวมไพ่ของแมตช์ก่อนหน้าด้วย ไม่ reset เป็น 0 ตามไปด้วย — เก็บยอดสะสมจาก
  // แมตช์ที่จบไปแล้วไว้ที่นี่ (ดู handleContinueToNextMatch/handleNextLevel) League AI 2-3 ตัว
  // freshMatchState reshuffle สำรับใหม่จริงทุกแมตช์ กองทิ้งจึงต้อง reset เป็น 0 ตามสำรับใหม่จริง
  const [discardBase, setDiscardBase] = useState(0)
  // includeCommunityInDiscardCount (มติลุงเยาะ 2026-12-05 รอบที่หก ตรวจเพิ่ม): dealTierDSoloMatch2 สืบทอด
  // communityPiles เดิมจาก Match 1 ตรงๆ ไม่ได้แจกไพ่กองกลางใหม่ (ดู `const communityPiles = from.communityPiles`
  // ใน tierDSolo.ts) แต่ VFX แจก/เก็บไพ่ของ Match 2 เล่นซ้ำเหมือนเพิ่งแจกใหม่ทั้งชุด (ดู setDealFlightDone/
  // setRetiredPiles([]) ใน handleContinueToNextMatch) ถ้านับไพ่กองกลาง(2 ใบ/กอง)ซ้ำทุกแมตช์ที่ใช้สำรับ
  // ต่อเนื่องกันจะนับไพ่จริงเกินจำนวนในสำรับ (เกิน 52 ใบ) — นับกองกลางครั้งเดียวต่อ Level เท่านั้น (แมตช์
  // แรกของ League ต่อเนื่อง หรือทุกแมตช์ของ League ที่ reshuffle สำรับใหม่จริงซึ่งกองกลางเป็นไพ่คนละชุดแล้ว)
  const includeCommunityInDiscardCount = !tierDRiseTwoMatchActive(session.state.level) || session.matchNumber === 1
  // จำนวนไพ่ในกองทิ้งสะสม (มติลุงเยาะ 2026-12-05 รอบที่ห้า — DiscardStack ต้องบอกจำนวนเหมือน DeckStack
  // ด้วย) รวมไพ่ของกองกลาง(2 เฉพาะตอน includeCommunityInDiscardCount)+มือผู้เล่น+มือ AI ทุกตัว ของทุกกอง
  // ที่เก็บไปกองทิ้งแล้วในแมตช์นี้ (ดู discardBase ด้านบนสำหรับยอดสะสมของแมตช์ก่อนหน้า) — สูตรเดียวกับ
  // buildRetireOffsets แต่ไม่ต้องพึ่ง dealTargets (แค่นับจำนวน ไม่ต้องรู้พิกัดจริง)
  const currentMatchDiscardCount = useMemo(() => retiredPiles.reduce((sum, pile) => {
    const pi = (pile - 1) as 0 | 1 | 2
    const aiPileSize = pi === 2 ? aiPile3Size : TIER_D_PILE_SIZES[pi]
    const communityCount = includeCommunityInDiscardCount ? 2 : 0
    return sum + communityCount + TIER_D_PILE_SIZES[pi] + opponents.length * aiPileSize
  }, 0), [retiredPiles, opponents.length, aiPile3Size, includeCommunityInDiscardCount])
  const discardCount = discardBase + currentMatchDiscardCount
  useEffect(() => {
    if (retiringPile === null || !retireOffsets) return
    const finishedPile = retiringPile
    const timer = setTimeout(() => {
      setRetiredPiles(prev => prev.includes(finishedPile) ? prev : [...prev, finishedPile])
      setRetiringPile(null)
      setRetireOffsets(null)
    }, retireDurationFor(retireOffsets.length, finishedPile === 3))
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
  // วัดพิกัดจริงซ้ำหลังกองไหนเก็บกลับไปแล้ว (มติลุงเยาะ 2026-12-05 — Full System recenter) กองที่เหลือ
  // ขยับมากึ่งกลางแถวใหม่ตาม flex layout ต้องรอ 1 เฟรมให้ layout commit จริงก่อนค่อยวัด ไม่งั้นได้พิกัดเก่า
  // ก่อนขยับ — ใช้คำนวณ offset ของกองถัดไปที่จะเก็บกลับให้ลอยจากตำแหน่งที่แสดงอยู่จริงตอนนั้น ไม่ใช่ตำแหน่ง
  // ตอนแจกที่ขยับไปแล้ว (length===3 = ทุกกองถูกเก็บหมดแล้ว ไม่มีอะไรเหลือให้วัดซ้ำ ข้ามไปเลย)
  useEffect(() => {
    if (retiredPiles.length === 0 || retiredPiles.length === 3) return
    let cancelled = false
    const skip = new Set(retiredPiles.map(p => (p - 1) as 0 | 1 | 2))
    const raf = requestAnimationFrame(() => {
      void measureDealTargets(skip).then(result => {
        if (cancelled || !result) return
        setDealTargets(result)
      })
    })
    return () => { cancelled = true; cancelAnimationFrame(raf) }
  }, [retiredPiles, measureDealTargets])
  const retiring = retiringPile !== null
  const aiHiddenPiles = useMemo(() => (dealFlightDone ? [] : [0, 1, 2]), [dealFlightDone])
  // showcasePile (มติลุงเยาะ 2026-12-05 — บั๊ก "เห็นไพ่ใบเดียวกันซ้อน 2 ตำแหน่ง"): ระหว่าง WinnerHandShowcase
  // ลอยกลางจอ ไพ่ของกองนั้นที่โต๊ะจริง (ทั้งมือ AI และมือผู้เล่น) ต้องซ่อนไปด้วยทันที ไม่ต้องรอ retire ทีหลัง
  // เพราะ winnerCards ของ showcase คือไพ่ชุดเดียวกัน (ไม่รู้ล่วงหน้าว่าผู้ชนะเป็นผู้เล่นหรือ AI ฝั่งไหน จึง
  // ซ่อนทั้งสองฝั่งไว้ก่อนเสมอ ปลอดภัยกว่า) — CommunityRow ซ่อนด้วย showcasePile prop ของตัวเองแยกไปแล้ว
  // บั๊ก 2026-12-05 รอบที่เก้า (ลุงเยาะแจ้ง "ไพ่สวอปทันทีไม่จาง"): ช่วง retiringPile (กำลังลอยไปกองทิ้ง) ไม่
  // อยู่ใน retiredPiles เลยสักครั้ง (retiredPiles อัปเดตก็ต่อเมื่อลอยจบแล้วเท่านั้น) และ pileShowcase ก็เคลียร์
  // เป็น null ไปแล้วก่อนจะเริ่ม retiring — ทำให้ช่วงนี้ไพ่หงายจริงบนโต๊ะ "โผล่กลับมา" แวบหนึ่งพอดีกับจังหวะที่
  // การ์ด-แบ็คของ CardFlight โผล่ทับแบบ opacity เต็มทันที เห็นเป็นสวอปกระทันหัน ไม่ใช่การจางหาย (มติลุงเยาะ
  // เลือก 🅰️ MVP: ซ่อนไพ่จริงต่อเนื่องตลอดช่วง retiring ด้วย ไม่มีช่วงโผล่แวบเลย ให้ CardFlight เองเป็นคน fade
  // เข้ามาแทน — ดู CardFlight's appear=false ที่แก้ให้ fade-in แล้ว) ถือ retiringPile เสมือน "retired แล้ว"
  // สำหรับ "จะโชว์ไพ่จริงไหม" เท่านั้น (ไม่กระทบ retiredPiles ตัวจริงที่ใช้คุม discard count/recenter ฯลฯ)
  const effectivelyHiddenPiles = useMemo(
    () => (retiringPile !== null && !retiredPiles.includes(retiringPile) ? [...retiredPiles, retiringPile] : retiredPiles),
    [retiredPiles, retiringPile],
  )
  const aiOmitPiles = useMemo(() => {
    const games = pileShowcase ? [...effectivelyHiddenPiles, pileShowcase.pile] : effectivelyHiddenPiles
    return games.map(p => p - 1)
  }, [effectivelyHiddenPiles, pileShowcase])
  const handVisiblePiles = useMemo(() => [0, 1, 2].filter(pi => {
    const game = (pi + 1) as TierDGameNumber
    return !effectivelyHiddenPiles.includes(game) && game !== pileShowcase?.pile
  }), [effectivelyHiddenPiles, pileShowcase])
  const handRevealState = useMemo(() => {
    const emptyPiles = dealFlightDone ? [] : [0, 1, 2]
    const hiddenPiles = dealIntroDone ? [] : [0, 1, 2].filter(pi => (pi + 1) > revealedThrough && (pi + 1) !== flippingPile)
    if (emptyPiles.length === 0 && hiddenPiles.length === 0 && flippingPile === null) return undefined
    return { hiddenPiles, flippingPile: flippingPile ? flippingPile - 1 : null, emptyPiles }
  }, [dealFlightDone, dealIntroDone, revealedThrough, flippingPile])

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

  // บั๊ก 2026-12-05: ปุ่ม "SEE MATCH RESULT" (G3) เดิมค้างนานหลังกด เพราะ handleContinue→finishMatch
  // ต้องคำนวณ AI arrangement search ของ Match ถัดไปสดตอนนั้นเลย — ยิง prefetch ไว้ล่วงหน้าตั้งแต่ G3
  // หงายผลแล้ว (ผู้เล่นยังเห็น WinnerHandShowcase/retire VFX อยู่อีกหลายวินาทีก่อนปุ่มจะโผล่ด้วยซ้ำ)
  // ไม่มีผลถ้าเป็นแมตช์สุดท้ายของ Level แล้ว (ไม่มี Match ถัดไปในเลเวลเดียวกัน — ใช้
  // prefetchTierDSoloLevel ด้านบนแทน — ดู tierDRiseLastMatchNumber: 2 สำหรับ League AI 1 ตัว, 3 สำหรับ
  // League AI 2-3 ตัว)
  useEffect(() => {
    if (phase !== 'revealed' || resolution?.game !== 3 || session.matchNumber >= lastMatchNumber) return
    const handle = InteractionManager.runAfterInteractions(() => prefetchTierDSoloNextMatch(session))
    return () => handle.cancel()
  }, [phase, resolution, session, lastMatchNumber])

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
      playCardArrange2() // SFX: item Swap ดึงไพ่ใหม่มาแทนที่สำเร็จ (ตามธรรมเนียม Tier อื่น — สลับ/แทนที่สำเร็จ = arrange2)
      setSwapArmed(false)
      setSelected(null)
      return
    }
    if (!selected) { setSelected({ pile, index }); playCardArrange1(); return } // SFX: แตะไพ่ใบแรก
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
    playCardArrange2() // SFX: แตะไพ่ใบที่สอง — สลับสำเร็จ
    setSelected(null)
  }

  // Triple Sweep (ชนะทั้ง 3 กอง) โผล่ได้ที่กอง G3 เท่านั้น (ดู resolveTierDGame) — ตอนนั้น
  // gameResults มีครบ 3 entry แล้ว (push ทันทีตอนเปิดไพ่ ไม่ต้องรอ Commit) ใช้ตรงๆ เป็น scores ของ Arc ได้
  const maybeTriggerTripleSweep = (result: TierDGameResolution) => {
    if (!result.bonusPoints) return
    setTripleSweep({ scores: session.state.gameResults.map(entry => ({ game: entry.game, points: entry.points })) })
  }

  // SFX ตอนรู้ผลผู้ชนะกองนั้น (มติลุงเยาะ 2026-12-05 — ตามธรรมเนียมเดียวกับ Initiate/Adept/Mastermind/
  // HighNoble: มีผู้ชนะ = เสียงชิป ทุกกรณี · ผู้เล่นเป็นคนชนะ เพิ่มเสียง "You Win" (เหมือน Stack mode's
  // PILE_WIN) · AI ชนะ เพิ่มเสียง "boss thunder" แทน)
  const maybePlayPileWinSfx = (result: TierDGameResolution) => {
    if (!result.winnerId) return
    playPokerChip()
    if (result.winnerId === TIER_D_SOLO_HUMAN_ID) playPileWinVoice()
    else playBossPileWinThunder()
  }

  const handleReady = () => {
    playReadyButton() // SFX: กดปุ่ม READY
    if (preReady) submitArrangement(session, arrangement)
    else submitUndoArrangement(session, arrangement, session.currentGame)
    preRevealScoresRef.current = { ...session.state.scores }
    const result = revealCurrentGame(session)
    setResolution(result)
    maybeTriggerTripleSweep(result)
    setPhase('revealed')
    playCardReveal()
    maybePlayPileWinSfx(result)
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

  // reset guard ตอน phase/resolution เปลี่ยนจริงหลัง React commit (ดูคอมเมนต์ที่ continuingRef)
  useEffect(() => { continuingRef.current = false }, [phase, resolution])

  const handleContinue = () => {
    if (continuingRef.current) return
    continuingRef.current = true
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
      maybePlayPileWinSfx(result)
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
      playMatchWin() // SFX: ชนะ Level (ตามธรรมเนียมเดียวกับ Tier อื่น)
      // ชนะ Level: ถ้ามี win streak ที่น่าฉลอง (เกณฑ์เดียวกับของเดิม - ต่อเนื่อง 3 เกมขึ้นไป) โชว์
      // WinStreakSun แทน YOU_WIN ธรรมดา (ทั้งคู่เป็น full-screen overlay โชว์ซ้อนกันไม่ได้)
      const streak = usePlayerStore.getState().profile?.tierDSolo.currentWinStreak ?? 0
      // มติลุงเยาะ 2026-12-06: เอฟเฟกต์ YOU_WIN/WinStreakSun เดิม setPhase('levelComplete') ทันทีในฟังก์ชัน
      // เดียวกับที่ setComboBurst/setWinStreakCount ทำให้ 2 หน้าซ้อนกันพอดี (VFX "You win" โผล่พร้อมหน้า
      // Level Cleared เลย ดูเหมือนบั๊ก) — ของใหม่: หน่วง setPhase ไว้ก่อน ให้ VFX เล่นจบขณะยังอยู่หน้าสรุปไพ่
      // 3 กอง (matchPileSummary ไม่เคลียร์ตราบใด phase ยังเป็น 'revealed') ค่อยเปลี่ยนไปหน้า Level Cleared
      const elapsedMs = Date.now() - session.levelStartedAt
      const finalizeLevelComplete = () => {
        setLevelElapsedMs(elapsedMs)
        setLevelOutcome(outcome)
        setPhase('levelComplete')
      }
      if (streak >= 3) {
        pendingLevelFinalizeRef.current = finalizeLevelComplete // WinStreakSun's onFinish เรียกต่อเอง
        setWinStreakCount(streak)
      } else {
        setComboBurst({ eventKey: `${matchKeyPart}-win`, kind: 'YOU_WIN', bonus: 0 })
        setTimeout(finalizeLevelComplete, YOU_WIN_SHOWCASE_MS) // ครอบคลุม ComboCardBurst's ~2.05s burst
      }
      return
    }
    if (comboTotal > 0) {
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

  // มติลุงเยาะ: หงายกอง 1 เสร็จแล้วให้หงายกอง 2/กอง 3 ต่อเองอัตโนมัติ ห่างกองละ ~3 วินาที ไม่ต้องให้
  // ผู้เล่นกดปุ่มเองอีกต่อไป (ปุ่มด้านล่างถูกลบไปแล้วทั้งหมด — ดู JSX ของ actionBar) เงื่อนไขเดียวกับที่
  // ปุ่มเดิมใช้โผล่ (!pileShowcase/!retiring) กันตั้งนับเวลาซ้อนกับ VFX ที่ยังเล่นอยู่ · มติลุงเยาะ
  // 2026-12-05 แก้ไขรอบสาม: ลบปุ่ม "SEE MATCH RESULT" ทิ้งด้วย — G3 ก็ไปต่อ (matchSummary/levelComplete)
  // เองอัตโนมัติเหมือน G1/G2 ไม่ต้องกดแล้ว (เดิมยกเว้นไว้เพราะพาไปหน้าอื่น แต่ลุงเยาะยืนยันให้อัตโนมัติด้วย)
  // · มติลุงเยาะ 2026-12-05 รอบที่สี่/เจ็ด: ลุงเยาะแจ้งว่าเข้าหน้า Match Result ช้าไป (showcase+retire VFX
  // ของ G3 กินเวลาไปแล้ว ~4-6 วิ ก่อนจะถึงจุดนี้ด้วยซ้ำ) G1/G2 ยังรอ 3 วิ เท่าเดิมเพราะมีประโยชน์จริง
  // (เผื่อเวลาดูผลก่อนกองถัดไปแจกไพ่ใหม่ขึ้นจอ) แต่ G3 ไม่มีกองต่อให้รอดูแล้ว ไปต่อ (โชว์สรุปไพ่ 3 กอง)
  // ทันทีแทน ไม่มี fixed delay คั่นอีกต่อไป (ดู effect ด้านล่าง)
  useEffect(() => {
    if (phase !== 'revealed' || !resolution || pileShowcase || retiring) return
    // G3 หงาย/retire จบแล้ว — ไม่ไปต่อ matchSummary/levelComplete ทันที โชว์สรุปไพ่ชนะ 3 กองก่อน (ดู
    // effect ถัดไปที่ผูกกับ matchPileSummary) G1/G2 ยังไปต่อแบบเดิมเหมือนเดิมทุกประการ · มติลุงเยาะ
    // 2026-12-05 แก้ไขรอบสาม: เดิมหน่วง 900ms ก่อนโชว์ overlay (กันสะดุดตอนยังไม่มี overlay คั่น) ลุงเยาะ
    // แจ้งว่ารอรวมแล้วนานไป ตัดทิ้ง — โชว์ overlay ทันทีที่ VFX เก็บไพ่กอง 3 จบ (overlay เองทำหน้าที่คั่น
    // จังหวะอยู่แล้ว ไม่ต้องรอเพิ่มอีกชั้น)
    if (resolution.game === 3) {
      setMatchPileSummary(buildMatchPileSummary(session))
      return
    }
    const timer = setTimeout(() => handleContinue(), 3000)
    return () => clearTimeout(timer)
  }, [phase, resolution, pileShowcase, retiring])

  // หน้าสรุปไพ่ชนะ 3 กอง (มติลุงเยาะ 2026-12-05 — แก้ไขรอบสอง: ลุงเยาะแจ้งว่าเดิมกระพริบหยุดก่อนแล้วค่อย
  // ค้างจอเปล่าๆ นานกว่าจะขึ้น Match Result จริง เพราะใช้ fixed timer คงที่ปิด overlay ก่อน ค่อยเรียก
  // handleContinue() ที่มีงานคำนวณหนัก (AI arrangement search ของ Match/Level ถัดไปถ้า prefetch ไม่ทัน)
  // ต่อจากนั้นอีกที — ของใหม่: ไม่มี fixed timer ปิด overlay เองอีกต่อไป ยิง handleContinue() ทันทีที่
  // overlay โผล่แทน (รอ 50ms สั้นๆ ให้ effect กระพริบ(useNativeDriver)ใน MatchPileSummaryRow เริ่มจริง
  // ก่อน กันพลาดจังหวะ mount) ตัวกระพริบวิ่งบน native thread อยู่แล้วไม่สนว่า JS thread จะติดคำนวณ
  // handleContinue() นานแค่ไหน จึงกระพริบต่อเนื่องไม่มีช่วงหยุดระหว่างทาง แล้วเคลียร์ overlay ก็ต่อเมื่อ
  // phase เปลี่ยนไปจริง (ดู effect ถัดไป) ไม่ใช่ตามเวลาคงที่
  useEffect(() => {
    if (!matchPileSummary) return
    const timer = setTimeout(() => handleContinue(), 50)
    return () => clearTimeout(timer)
  }, [matchPileSummary])
  useEffect(() => {
    if (phase !== 'revealed') setMatchPileSummary(null)
  }, [phase])

  const handleContinueToNextMatch = () => {
    if (!matchSummary) return
    // กองทิ้ง (มติลุงเยาะ 2026-12-05 รอบที่หก — ดู comment ที่ discardBase ด้านบน): League AI 1 ตัวใช้
    // สำรับเดียวกันต่อเนื่อง 2 แมตช์ กองทิ้งต้องสะสมยอดของแมตช์นี้ไว้ก่อน retiredPiles จะถูก reset ด้านล่าง
    // League AI 2-3 ตัว reshuffle สำรับใหม่จริง กองทิ้งจึง reset เป็น 0 ตามสำรับใหม่
    setDiscardBase(tierDRiseTwoMatchActive(session.state.level) ? discardBase + currentMatchDiscardCount : 0)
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
    // บั๊ก 2026-12-05 รอบที่เจ็ด (ลุงเยาะแจ้ง "ไพ่แจกขึ้นด้านบน" ตอนแมตช์ 2): ตอนจบแมตช์ก่อนหน้า dealTargets
    // ถูก effect "recenter กองที่เหลือ" (ดู useEffect ที่ขึ้นกับ retiredPiles) overwrite ไว้เป็นสแนปช็อต
    // ล่าสุดก่อน retiredPiles ครบ 3 (effect หยุดวัดตอนครบ 3 เพราะไม่มีอะไรให้ recenter แล้ว) ซึ่งกองที่ถูก
    // เก็บไปแล้วตอนนั้น (ปกติคือกอง 1-2) ถูก skip ไว้ไม่วัดพิกัดจริง (community เป็น [] ว่าง, ai เป็น
    // ZERO_POINT) ค่าที่ค้างนี้ไหลตรงเข้าแมตช์ใหม่ (ไม่มีอะไร reset dealTargets เลย) ทำให้ VFX แจกไพ่กอง
    // 1/2 ของแมตช์ใหม่คำนวณ offset จากพิกัดผิด (ไปที่ (0,0) สัมพัทธ์เด็ค) เด็คอยู่บนสุดจอแล้ว ลอยไปที่ (0,0)
    // จึงเห็นเป็นลอยขึ้นด้านบน ไม่ใช่ลงไปตำแหน่งจริงเหมือนกอง 3 ที่วัดล่าสุดถูก — แก้โดยบังคับวัดพิกัดจริงใหม่
    // หมดทุกจุดตอนเริ่มแมตช์ใหม่เสมอ (เหมือน handleNextLevel ด้านล่าง) ไม่ใช้ค่าค้างจากแมตช์ก่อนอีก
    setDealTargets(null)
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
    setDiscardBase(0) // เลเวลใหม่ = สำรับใหม่เสมอ ไม่ว่า League แบบไหน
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
          <View style={styles.topInfoRow}>
            <DeckStack ref={deckRef} count={session.state.drawPile.length} />
            <Text style={styles.infoLine}>LEVEL {session.state.level} · MATCH {session.matchNumber}/{lastMatchNumber}</Text>
            <DiscardStack ref={discardRef} count={discardCount} />
          </View>

          <View style={styles.tableContent}>
            {opponents.map((seat, index) => (
              <BotSeat
                key={seat.id}
                seat={seat}
                // มติลุงเยาะ 2026-12-05 รอบที่แปด (ลุงเยาะแจ้งว่าแมตช์ 2 คะแนนขึ้น 0 ทั้งคู่): score ที่โชว์
                // สดระหว่างเล่นต้องเป็นคะแนนสะสมของทั้งเลเวล (cumulativeScores จากแมตช์ก่อนหน้าที่จบไปแล้ว
                // + state.scores ของแมตช์ปัจจุบันที่กำลังเล่น) ไม่ใช่ state.scores อย่างเดียว เพราะ engine
                // reset state.scores เป็น 0 ทุกครั้งเริ่มแมตช์ใหม่โดยตั้งใจ (ใช้นับแค่แมตช์นี้) ส่วน
                // cumulativeScores ถูกบวกเข้าแล้วตอน finishMatch() ก่อนเริ่มแมตช์ถัดไป (ดู
                // tierDSoloLocalRuntime.ts) — บั๊กนี้มีทุก League ไม่ใช่แค่ League ต่อเนื่องสำรับเดียว
                score={(session.cumulativeScores[seat.id] ?? 0) + (session.state.scores[seat.id] ?? 0)}
                revealed={botRevealedCodes(session, seat.id)}
                seatCount={opponents.length}
                index={index}
                hiddenPiles={aiHiddenPiles}
                omitPiles={aiOmitPiles}
                pile3Size={aiPile3Size}
                registerPileRef={(pi, ref) => registerAiRef(index, pi, ref)}
              />
            ))}
            <View style={styles.mainArea}>
              <CommunityRow community={session.state.communityPiles} missions={session.state.missions} metrics={seatCardMetrics(opponents.length)} revealedThrough={revealedThrough} flippingPile={flippingPile} dealt={dealFlightDone} retiredPiles={effectivelyHiddenPiles} showcasePile={pileShowcase?.pile ?? null} concealed={!!resolution} registerCardRef={registerCommunityRef} />
            </View>
          </View>

          {!dealFlightDone && dealTargets && (
            <DealIntroOverlay
              deckAnchor={dealTargets.deck}
              events={dealOffsets}
              onComplete={() => setDealFlightDone(true)}
            />
          )}
          {retiringPile !== null && retireOffsets && dealTargets && (
            <PileRetireOverlay discardAnchor={dealTargets.discard} offsets={retireOffsets} fast={retiringPile === 3} />
          )}

          <PlayerHud
            // มติลุงเยาะ 2026-12-05 รอบที่แปด — ดู comment เดียวกันที่ BotSeat ด้านบน
            score={(session.cumulativeScores[TIER_D_SOLO_HUMAN_ID] ?? 0) + (session.state.scores[TIER_D_SOLO_HUMAN_ID] ?? 0)}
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
              // G3 ไม่มีกองต่อให้รอดูแล้ว (ไปหน้า Match Summary ทันที) ลดเวลาค้างจาก default 3200ms
              // ลงมาเหลือ 1200ms (มติลุงเยาะ 2026-12-05 รอบที่สาม — Full System ลดทั้ง 3 ชั้นของการ
              // หน่วงเวลา ไม่ใช่แค่ auto-advance timer ด้านล่าง — ดู comment ชุด RETIRE_*_LAST)
              completionHoldMs={pileShowcase.pile === 3 ? 1200 : undefined}
              onComplete={() => setPileShowcase(null)}
            />
          )}

          {matchPileSummary && <MatchPileSummaryOverlay piles={matchPileSummary} />}

          {phase === 'revealed' && resolution && !pileShowcase && !retiring && !matchPileSummary && (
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
                visiblePiles={handVisiblePiles}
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
            {/* มติลุงเยาะ 2026-12-05 แก้ไขรอบสาม: ปุ่ม CONTINUE TO G{n+1} (G1→G2, G2→G3) และ SEE MATCH
                RESULT (G3→จบ Match) ถูกลบทิ้งทั้งหมดแล้ว — หงายกองถัดไป/ไปหน้า matchSummary/levelComplete
                เองอัตโนมัติทุกกองห่างกันกองละ ~3 วิ (ดู useEffect ก่อน handleContinueToNextMatch ด้านบน)
                ไม่มีปุ่มให้กดเลยในช่วง revealed อีกต่อไป */}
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
          {tripleSweep && <TripleSweepArc scores={tripleSweep.scores} onFinish={() => setTripleSweep(null)} lightningFlash />}
          {winStreakCount !== null && <WinStreakSun count={winStreakCount} onFinish={() => {
            setWinStreakCount(null)
            pendingLevelFinalizeRef.current?.() // เปลี่ยนไปหน้า Level Cleared ต่อเมื่อ WinStreakSun เล่นจบจริง
            pendingLevelFinalizeRef.current = null
          }} />}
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
function BotSeat({ seat, score, revealed, seatCount, index, hiddenPiles, omitPiles, pile3Size, registerPileRef }: {
  seat: TierDSoloSession['state']['seats'][number]
  score: number
  revealed: string[]
  seatCount: number
  index: number
  hiddenPiles?: number[]
  omitPiles?: number[]
  // Rise Match 1 (มติลุงเยาะ 2026-12-05): AI กอง 3 มีแค่ 4 ใบ ไม่ใช่ 5 เหมือนปกติ — ต้องส่งให้
  // BossHandRow ตรงจำนวนจริงเสมอ ไม่งั้นมันจะ render ไพ่คว่ำใบที่ 5 ค้างจอ (ไม่มีไพ่จริงให้หงาย)
  pile3Size?: number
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
      <BossHandRow revealed={revealed} pileSizes={[3, 3, pile3Size ?? 5]} showPileLabels={false} showFrame={false} cardW={metrics.cardW} cardH={metrics.cardH} overlap={metrics.overlap} twoRows={seatCount === 2} hiddenPiles={hiddenPiles} omitPiles={omitPiles} registerPileRef={registerPileRef} />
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
function CommunityRow({ community, missions, metrics, revealedThrough = 3, flippingPile = null, dealt = true, retiredPiles = [], showcasePile = null, concealed = false, registerCardRef }: { community: TierDSoloSession['state']['communityPiles']; missions: Mission[]; metrics: { cardW: number; cardH: number }; revealedThrough?: 0 | 1 | 2 | 3; flippingPile?: TierDGameNumber | null; dealt?: boolean; retiredPiles?: TierDGameNumber[]; showcasePile?: TierDGameNumber | null; concealed?: boolean; registerCardRef?: (pileIndex: number, cardIndex: number, ref: any) => void }) {
  const cardStyle = { width: metrics.cardW, height: metrics.cardH }
  const overlapStyle = { marginLeft: -Math.round(metrics.cardW * 0.34) }
  return (
    <View style={styles.communityRow}>
      {([1, 2, 3] as TierDGameNumber[]).map(game => {
        // กองที่เก็บกลับไปแล้ว (retiredPiles) ไม่ render อะไรเลยทั้ง label/mission badge/ไพ่ (ไม่ใช่แค่
        // ซ่อนรูป) ให้กองที่เหลือขยับมากึ่งกลางแถวเองผ่าน flex ของ communityRow (มติลุงเยาะ 2026-12-05 —
        // Full System recenter) ต่างจาก !dealt (ก่อนแจก) ที่โหนดต้องยังอยู่ไว้ให้ registerCardRef วัดได้
        // showcasePile (มติลุงเยาะ 2026-12-05 เพิ่ม): กองที่กำลังโชว์ WinnerHandShowcase อยู่ตอนนี้ ต้อง
        // หายจากตำแหน่งจริงไปด้วยทันที (ไม่ต้องรอ retire ทีหลัง) เพราะไพ่กองกลางชุดนั้นย้ายไปแสดงเป็น
        // centerCards ใน showcase แทนแล้ว เหลือไว้ทั้งคู่จะเห็นไพ่ชุดเดียวกันซ้อนกัน 2 ที่บนจอ
        // concealed (มติลุงเยาะ 2026-12-05 — ลุงเยาะแจ้งหลังเทสหน้าสรุปไพ่ชนะว่าอยากให้ไพ่กองกลางทั้ง 3
        // กองหายไปตั้งแต่เริ่มหงายกองแรก กันจอดูงง ไม่ใช่หายทีละกองตามจังหวะ showcase/retire ของตัวเองแบบ
        // เดิม): true ตลอดช่วง resolution !== null (!!resolution ที่ parent ส่งมา ครอบตั้งแต่กด READY กอง
        // แรกจนถึงเริ่มแมตช์/เลเวลใหม่) ใช้ opacity:0 เท่านั้น ไม่ return null เหมือนเคส retiredPiles ด้านบน
        // เพราะกองที่ยังไม่ถึงตาเปิดจริง (เช่น G2/G3 ตอน G1 กำลังโชว์) ยังไม่ได้ "เก็บกลับ" จริง — ถ้า
        // unmount โหนดไปเลยจะ (1) ทำให้ communityRow ด้วย flex ขยับกองที่เหลือมากึ่งกลางก่อนเวลาจริง ทำให้
        // พิกัดที่วัดไว้ใน dealTargets (ตอน mount ตอนทุกกองยังอยู่) ไม่ตรงกับตำแหน่งจริงบนจอแล้วตั้งแต่ตอนนั้น
        // และ (2) registerCardRef ของกองนั้นหายไปด้วย ทำให้ measureDealTargets วัดพิกัดจริงซ้ำไม่ได้ตอนถึง
        // ตาเก็บกองนั้นจริง (บั๊กเดียวกับที่เคยแก้เรื่อง "ไพ่แจกลอยขึ้นด้านบน" ก่อนหน้านี้)
        if (retiredPiles.includes(game) || game === showcasePile) return null
        const mission = missions.find(m => m.pile === game)
        const isFlipping = game === flippingPile
        const isRevealed = game <= revealedThrough
        const isEmpty = !dealt
        return (
        <View key={game} style={[styles.communityPile, concealed && styles.communityPileConcealed]}>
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

// กองไพ่สำรับ (ยังไม่แจก) ถาวรแถวเดียวกับ Level/Match info บนสุด ฝั่งซ้าย (มติลุงเยาะ 2026-12-05 แก้ไข
// รอบที่ห้า — ย้ายขึ้นมาแถวบนจากเดิมเหนือ PlayerHud กันตำแหน่งไพ่หน้าจออื่น เช่น กองกลาง ขยับตามทุกครั้งที่
// เพิ่ม/ลดไพ่กองนี้) ref นี้คือ deckRef ตัวเดียวกับที่ measureDealTargets วัดพิกัดจริงไปใช้เป็นต้นทาง VFX
// แจกไพ่ ตัวเลขใต้ภาพคือจำนวนไพ่ที่เหลือจริงใน drawPile (session.state.drawPile.length) อัปเดตสดทุกครั้งที่
// แจกไพ่เพิ่ม
const DeckStack = React.forwardRef<View, { count: number }>(function DeckStack({ count }, ref) {
  return (
    <View style={styles.pileStack}>
      <View ref={ref} style={styles.pileStackCard}>
        <Image source={CARD_BACK_IMG} style={styles.pileStackImage} resizeMode="cover" />
      </View>
      <Text style={styles.pileStackCount}>{count}</Text>
    </View>
  )
})

// กองไพ่ทิ้ง (เล่นไปแล้ว) ถาวรแถวเดียวกับ Level/Match info บนสุด ฝั่งขวา Top เดียวกับ DeckStack (มติลุงเยาะ
// 2026-12-05 แก้ไขรอบที่ห้า — ย้ายขึ้นมาแถวบนจากเดิมเหนือ PlayerHud กันตำแหน่งไพ่หน้าจออื่นขยับ + โชว์
// จำนวนไพ่เหมือน DeckStack ด้วย) ref นี้คือ discardRef ที่ PileRetireOverlay ใช้เป็นปลายทาง VFX เก็บไพ่
// กลับ ซ่อนภาพไว้จนกว่าจะมีกองแรกไหลมาถึง (count=0) กัน node ว่างเปล่าถูก Android ตัดทิ้งจาก native tree
// จนวัดพิกัดไม่ได้ — เว้น Image ไว้เสมอ แค่ opacity 0 ไม่ใช่ conditional render
const DiscardStack = React.forwardRef<View, { count: number }>(function DiscardStack({ count }, ref) {
  return (
    <View style={styles.pileStack}>
      <View ref={ref} style={styles.pileStackCard}>
        <Image source={CARD_BACK_IMG} style={[styles.pileStackImage, { opacity: count > 0 ? 1 : 0 }]} resizeMode="cover" />
      </View>
      <Text style={styles.pileStackCount}>{count}</Text>
    </View>
  )
})

// ─── VFX แจกไพ่/เก็บไพ่ตอนเริ่ม-จบแต่ละกอง (มติลุงเยาะ 2026-12-05 แก้ไขรอบสอง) ─────────────────────
// Flow: เด็คคว่ำ+จำนวนที่เหลือ (DeckStack) อยู่เหนือ PlayerHud ฝั่งซ้าย, กองทิ้ง (DiscardStack) อยู่แถว
// เดียวกันฝั่งขวา → ตอนแจก ไพ่ลอยทีละใบจากเด็คไปตำแหน่งจริงของ AI/ผู้เล่น/กองกลาง (G1→G2→G3 สลับ AI กับ
// ผู้เล่นทีละใบ ปิดท้ายกองกลาง) ยังคว่ำหมด → หงายพลิก 180° ทีละกอง (กองกลาง+มือผู้เล่นของกองนั้น) จนครบ
// 3 กอง → พอรู้ผลแพ้ชนะกองนั้น ไพ่ทุกใบ (ผู้เล่น+AI ทุกตัว+กองกลาง ทั้งผู้ชนะผู้แพ้) ลอยไปกองทิ้งฝั่งขวา
// ค้างอยู่ถาวร ตำแหน่งเด็ค/กองทิ้ง/AI/กองกลาง/มือผู้เล่นทั้งหมด measure พิกัดจริงบนจอ (ไม่ใช่ค่าประมาณ)
// ดู DealTargets/measureDealTargets — เล่นเต็มทุกครั้ง กดข้ามไม่ได้ตามที่ลุงเยาะยืนยัน
const DEAL_STAGGER_MS = 130
const DEAL_FLIGHT_MS = 480
const DEAL_SETTLE_MS = 140
const REVEAL_FLIP_MS = 650
const REVEAL_PILE_GAP_MS = 850
// ComboCardBurst's YOU_WIN เล่น ~2050ms (strongBurst, ดู ComboCardBurst.tsx) + delay เริ่ม 40ms —
// เผื่อ buffer เล็กน้อยกันตัดจบพอดีเป๊ะ (ดู comment ที่ handleContinue's level_complete branch)
const YOU_WIN_SHOWCASE_MS = 2200
// ไพ่ไหลไปกองทิ้งหลังรู้ผลแพ้ชนะแต่ละกอง (มติลุงเยาะ 2026-12-05) — ไวกว่าตอนแจกเพราะเป็นแค่ VFX เก็บกวาด
// จอ ไม่ต้องให้ผู้เล่นตามอ่านไพ่เหมือนตอนแจก
const RETIRE_STAGGER_MS = 90
const RETIRE_FLIGHT_MS = 420
const RETIRE_SETTLE_MS = 80
// G3 ของ Solo 3 AI มีได้ถึง 22 ใบ (กองกลาง 2 + มือผู้เล่น 5 + AI คนละ 5) — stagger ทีละใบแบบเดิมทำให้ VFX
// เก็บไพ่ไปกองทิ้งยืดยาวตามจำนวนไพ่แบบไม่มีเพดาน ซ้อนทับเวลาที่ WinnerHandShowcase ครอบจออยู่ก่อนแล้ว
// (มติลุงเยาะ 2026-12-05 — เดิมเจอเป็นบั๊กปุ่มต้องกดหลายครั้ง ตอนนี้ไม่มีปุ่มแล้วแต่ยังจำกัดไว้เหมือนเดิม
// กันหงายกองถัดไปอัตโนมัติช้าไปด้วย) จำกัด wave stagger ไว้ที่ 8 กลุ่ม ใบที่เหลือลอยพร้อมกับใบที่ 8 แทน
const RETIRE_MAX_STAGGER_STEPS = 8
// G3 (กองสุดท้ายของแมตช์ → ไปหน้า Match Summary ไม่มีกองต่อให้รอดูอีกแล้ว) ใช้ VFX เก็บไพ่ที่ไวขึ้นแยก
// ชุดต่างหาก (มติลุงเยาะ 2026-12-05 รอบที่สาม — ลุงเยาะแจ้งว่าเข้า Match Result ช้าไป ขอ Full System แยก
// ค่าหน่วงเวลาระหว่าง "กองที่ยังมีกองต่อไป" กับ "กองสุดท้ายก่อนสรุปแมตช์" ทั้งระบบ ไม่ใช่แค่จุดเดียว)
const RETIRE_STAGGER_MS_LAST = 45
const RETIRE_FLIGHT_MS_LAST = 320
const RETIRE_SETTLE_MS_LAST = 60
const RETIRE_MAX_STAGGER_STEPS_LAST = 5
const TIER_D_PILE_SIZES: readonly [number, number, number] = [3, 3, 5]

type Point = { x: number; y: number }
const ZERO_POINT: Point = { x: 0, y: 0 }
type DealEvent = { seat: 'ai' | 'player' | 'community'; seatIndex: number; pileIndex: 0 | 1 | 2; cardIndex: number }

// pile1=3, pile2=3, pile3=5 ใบ/คน (ผู้เล่นเสมอ — AI กอง 3 ของ Rise Match 1 มีแค่ 4 ใบ ดู aiPile3Size) —
// แจกสลับ AI1..AIn, Player ทีละใบจนครบใบนั้นของทุกคน วนจน 3 กอง (เหมือนเดียลเลอร์เดินแจกรอบโต๊ะจริง —
// ถ้า AI มีไพ่น้อยกว่าผู้เล่นในกองนั้น AI จะไม่มี wave ไพ่ใบสุดท้าย ผู้เล่นยังได้รับตามปกติ) ปิดท้ายด้วย
// กองกลาง 3 กอง กองละ 2 ใบ ไม่สลับกับใคร — pileIndex/cardIndex ใช้ map เข้ากับพิกัดจริงที่วัดได้ (ดู
// DealTargets/targetCenterFor ด้านล่าง)
function buildDealEvents(seatCount: number, aiPile3Size: number): DealEvent[] {
  const events: DealEvent[] = []
  const aiPileSizes: readonly [number, number, number] = [3, 3, aiPile3Size]
  for (let pileIndex = 0; pileIndex < 3; pileIndex++) {
    const pi = pileIndex as 0 | 1 | 2
    const maxCards = Math.max(TIER_D_PILE_SIZES[pi], aiPileSizes[pi])
    for (let c = 0; c < maxCards; c++) {
      if (c < aiPileSizes[pi]) for (let ai = 0; ai < seatCount; ai++) events.push({ seat: 'ai', seatIndex: ai, pileIndex: pi, cardIndex: c })
      if (c < TIER_D_PILE_SIZES[pi]) events.push({ seat: 'player', seatIndex: 0, pileIndex: pi, cardIndex: c })
    }
  }
  for (let pileIndex = 0; pileIndex < 3; pileIndex++) {
    events.push({ seat: 'community', seatIndex: 0, pileIndex: pileIndex as 0 | 1 | 2, cardIndex: 0 })
    events.push({ seat: 'community', seatIndex: 0, pileIndex: pileIndex as 0 | 1 | 2, cardIndex: 1 })
  }
  return events
}

// พิกัดจริงบนจอ (window coords จาก measureInWindow) ของทุกช่องไพ่ — วัดครั้งเดียวตอนจอนี้ mount (ตำแหน่ง
// UI ไม่ขยับระหว่างแมตช์/เลเวล วัดครั้งเดียวพอ ดู measureDealTargets ใน TierDSolo) เก็บไว้ใช้ทั้งตอนแจก
// (deck→ตำแหน่งจริง) และตอนไพ่ไหลไปกองทิ้งหลังรู้ผลแพ้ชนะ (ตำแหน่งจริง→discard) — deck/discard เป็นกอง
// จริงที่โชว์ค้างอยู่เหนือ PlayerHud ตลอดเกม (มติลุงเยาะ 2026-12-05 แก้ไขรอบสอง) คนละจุดกัน ไม่ใช่กองเดียว
type DealTargets = {
  deck: Point
  discard: Point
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

// จุดที่วัดไม่ได้ (พลาดพลั้ง/มือถือรุ่นแปลก) ให้ fallback เป็น offset 0 (ไพ่ใบนั้นแค่โผล่ที่จุดอ้างอิงเฉยๆ
// ไม่ลอยไปไหน) ดีกว่าเกมค้างทั้งกระดาน — ใช้ร่วมกันทั้งอ้างอิงจากเด็ค (ตอนแจก) และกองทิ้ง (ตอนเก็บไพ่)
function offsetFromDeck(point: Point | null, anchor: Point): Point {
  return point ? { x: point.x - anchor.x, y: point.y - anchor.y } : ZERO_POINT
}

// การ์ดลอย 1 ใบ — anchor คือตำแหน่งจริงบนจอของกองอ้างอิง (เด็คตอนแจก/กองทิ้งตอนเก็บไพ่) ที่ fromOffset/
// toOffset เป็นค่าสัมพัทธ์จากจุดนั้น ค้างที่ opacity 1 ตรงปลายทางเสมอ (ไม่ fade ออกแล้วทั้งคู่ — มติ
// ลุงเยาะ 2026-12-05 แก้ไขรอบสอง: กองทิ้งเป็นกองจริงที่โชว์ค้างอยู่ ไพ่ที่ไหลไปถึงจึงต้องอยู่ต่อ ไม่หาย)
// appear=true (ตอนแจก) เริ่มที่ opacity 0 แล้ว fade เข้า, appear=false (ตอนไหลไปกองทิ้ง) เริ่มเห็นอยู่แล้ว
// เพราะไพ่เปิด/คว่ำอยู่บนโต๊ะจริงก่อนลอย — ทั้งสองกรณี unmount ตอนโหนดจริง (การ์ดที่แจกแล้ว/กองทิ้งสะสม)
// เข้ามาแทนที่สนิทพอดี ไม่มีช่วงที่ค้างเห็นซ้อนกัน
// RETIRE_FADE_IN_MS (มติลุงเยาะ 2026-12-05 รอบที่เก้า — เลือก 🅰️ MVP): ตอนไพ่หงายจริงบนโต๊ะถูกซ่อนต่อเนื่อง
// แล้ว (ดู effectivelyHiddenPiles) จุดนั้นจะว่างเปล่าพอดีตอนที่ CardFlight (appear=false) เริ่มทำงาน — ให้
// การ์ด-แบ็คที่กำลังจะลอยไปกองทิ้ง fade-in (จาง 0→1) ขณะยังอยู่นิ่งที่ตำแหน่งเดิมก่อน แล้วค่อยเริ่มลอย
// (ไม่ fade พร้อมกับตอนเริ่มขยับเหมือน appear=true ตอนแจก) ให้ความรู้สึกเหมือนไพ่หงาย "จางหายไปก่อน" แล้ว
// จึงมีการ์ด-แบ็คปรากฏขึ้นมาลอยไปเก็บ ไม่ใช่สวอปทันที
const RETIRE_FADE_IN_MS = 180
function CardFlight({ delay, anchor, fromOffset, toOffset, appear, flightMs, settleMs }: {
  delay: number; anchor: Point; fromOffset: Point; toOffset: Point; appear: boolean
  flightMs: number; settleMs: number
}) {
  const motion = useRef(new Animated.Value(0)).current
  const retireFadeIn = useRef(new Animated.Value(0)).current
  useEffect(() => {
    const animation = Animated.sequence([
      Animated.delay(delay),
      ...(appear ? [] : [Animated.timing(retireFadeIn, { toValue: 1, duration: RETIRE_FADE_IN_MS, useNativeDriver: true })]),
      Animated.timing(motion, { toValue: 1, duration: flightMs, useNativeDriver: true }),
      Animated.delay(settleMs),
    ])
    animation.start()
    return () => animation.stop()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [delay, motion, retireFadeIn, appear, fromOffset.x, fromOffset.y, toOffset.x, toOffset.y, flightMs, settleMs])
  const translateX = motion.interpolate({ inputRange: [0, 1], outputRange: [fromOffset.x, toOffset.x] })
  const translateY = motion.interpolate({ inputRange: [0, 1], outputRange: [fromOffset.y, toOffset.y] })
  const opacity = appear ? motion.interpolate({ inputRange: [0, .15, 1], outputRange: [0, 1, 1] }) : retireFadeIn
  return (
    <Animated.View style={[styles.dealFlightCard, { top: anchor.y - 21, left: anchor.x - 15, opacity, transform: [{ translateX }, { translateY }] }]}>
      <Image source={CARD_BACK_IMG} style={styles.dealFlightImage} resizeMode="cover" />
    </Animated.View>
  )
}

// fast=true เฉพาะ G3 (ดู comment ชุดค่าคงที่ RETIRE_*_LAST ด้านบน) ใช้ค่าคงที่ไวกว่าแยกชุด
function retireDurationFor(offsetCount: number, fast: boolean): number {
  const stagger = fast ? RETIRE_STAGGER_MS_LAST : RETIRE_STAGGER_MS
  const cap = fast ? RETIRE_MAX_STAGGER_STEPS_LAST : RETIRE_MAX_STAGGER_STEPS
  const flight = fast ? RETIRE_FLIGHT_MS_LAST : RETIRE_FLIGHT_MS
  const settle = fast ? RETIRE_SETTLE_MS_LAST : RETIRE_SETTLE_MS
  // + RETIRE_FADE_IN_MS (มติลุงเยาะ 2026-12-05 รอบที่เก้า): ใบสุดท้ายต้อง fade-in ก่อนเริ่มลอยด้วย ไม่งั้น
  // ตัวจับเวลานี้จะตัดจบ (เคลียร์ retiringPile/setRetiredPiles) ก่อนใบสุดท้าย fade+ลอย+settle เสร็จจริง
  return Math.min(offsetCount, cap) * stagger + RETIRE_FADE_IN_MS + flight + settle
}

// Phase A เท่านั้น (ไพ่ลอยออกจากเด็ค) — deckAnchor คือพิกัดจริงของกองไพ่สำรับถาวร (DeckStack) ที่ parent
// วัดมาให้แล้ว, events เป็น offset จริงที่ parent คำนวณมาให้แล้ว (null = ยังวัดพิกัดไม่ครบ ไม่มีไพ่ลอยเลย
// สักใบ ไม่เริ่มจับเวลา Phase A จนกว่าจะพร้อม) — Phase B (พลิกหงาย) พลิกการ์ดจริงที่ CommunityRow/
// PlayerHandView ตรงตำแหน่ง/ขนาดเดียวกับตอนเล่นจริงแยกไปอยู่ที่ useDealReveal ด้านล่าง ไม่ใช่ overlay
// ลอยแยกอีกต่อไป
function DealIntroOverlay({ deckAnchor, events, onComplete }: { deckAnchor: Point; events: Point[] | null; onComplete: () => void }) {
  useEffect(() => {
    if (!events) return
    playCardShuffle() // SFX: ครั้งเดียวตอนเริ่ม deal animation ของแมตช์ (ตามธรรมเนียม Tier อื่น)
    const phaseADuration = events.length * DEAL_STAGGER_MS + DEAL_FLIGHT_MS + DEAL_SETTLE_MS
    const doneTimer = setTimeout(onComplete, phaseADuration)
    return () => clearTimeout(doneTimer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events])

  return (
    <View pointerEvents="none" style={styles.dealLayer}>
      {events?.map((offset, index) => (
        <CardFlight key={index} delay={index * DEAL_STAGGER_MS} anchor={deckAnchor} fromOffset={ZERO_POINT} toOffset={offset} appear flightMs={DEAL_FLIGHT_MS} settleMs={DEAL_SETTLE_MS} />
      ))}
    </View>
  )
}

// ไพ่ไหลไปกองทิ้งหลังรู้ผลแพ้ชนะแต่ละกอง (มติลุงเยาะ 2026-12-05 แก้ไขรอบสอง) — ไพ่ทุกใบของกองที่หงายจบ
// (ผู้เล่น + AI ทุกตัว + กองกลาง ทั้งผู้ชนะและผู้แพ้) ลอยจากตำแหน่งจริงไปกองทิ้ง (DiscardStack) ทางขวา
// แล้วค้างอยู่ที่นั่นถาวร (ไม่ fade ออกแล้ว — เป็นกองจริงที่สะสมเพิ่มขึ้นทุกกอง ดู buildRetireOffsets/
// retiringPile ใน TierDSolo — offsets คำนวณจาก dealTargets.discard ตัวเดียวกันทุกกอง)
function PileRetireOverlay({ discardAnchor, offsets, fast }: { discardAnchor: Point; offsets: Point[]; fast: boolean }) {
  const stagger = fast ? RETIRE_STAGGER_MS_LAST : RETIRE_STAGGER_MS
  const cap = fast ? RETIRE_MAX_STAGGER_STEPS_LAST : RETIRE_MAX_STAGGER_STEPS
  const flight = fast ? RETIRE_FLIGHT_MS_LAST : RETIRE_FLIGHT_MS
  const settle = fast ? RETIRE_SETTLE_MS_LAST : RETIRE_SETTLE_MS
  return (
    <View pointerEvents="none" style={styles.dealLayer}>
      {offsets.map((offset, index) => (
        <CardFlight key={index} delay={Math.min(index, cap - 1) * stagger} anchor={discardAnchor} fromOffset={offset} toOffset={ZERO_POINT} appear={false} flightMs={flight} settleMs={settle} />
      ))}
    </View>
  )
}

// สรุปไพ่ชนะ 3 กองพร้อมกัน 3 แถวกลางจอ ก่อนเข้า Match Result (มติลุงเยาะ 2026-12-05 — 🅰️ MVP: ไพ่หงาย
// นิ่งๆ ไม่บินจากตำแหน่งจริงซ้ำ เพราะเพิ่งหงายให้เห็นผ่าน WinnerHandShowcase มาแล้วทีละกอง) กองที่ผู้เล่น
// ชนะ (youWon) มีกรอบเรืองแสงสีทอง (glow) กระพริบรอบไพ่ กองที่ไม่มีผู้ชนะ (เสมอ/ไม่มีผลลัพธ์) โชว์การ์ดคว่ำ
// จางแทน — 🅱️ Full System (มติลุงเยาะ 2026-12-05 แก้ไขรอบสอง): เดิมกระพริบด้วย opacity ของทั้งไพ่เอง
// (0.3↔1) ลุงเยาะแจ้งว่าตอนจางเห็นไพ่ไม่ชัด (กองที่ AI ชนะไม่กระพริบเลยเห็นชัดตลอด) แก้โดยให้ตัวไพ่
// (Image) คง opacity 1 เสมอไม่จางอีกต่อไป ย้ายการกระพริบไปไว้ที่กรอบเรืองแสงสีทองที่วางไว้หลังไพ่ (glow
// peek ออกมารอบขอบ) แทน — ไพ่เองชัดตลอดเวลาไม่ว่าจังหวะไหน
function MatchPileSummaryOverlay({ piles }: { piles: MatchPileSummaryEntry[] }) {
  return (
    <View pointerEvents="none" style={styles.pileSummaryOverlay}>
      {piles.map(entry => <MatchPileSummaryRow key={entry.pile} entry={entry} />)}
    </View>
  )
}

function MatchPileSummaryRow({ entry }: { entry: MatchPileSummaryEntry }) {
  const locale = useI18n(state => state.locale)
  const glow = useRef(new Animated.Value(0)).current
  useEffect(() => {
    if (!entry.youWon) return
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(glow, { toValue: 1, duration: 450, useNativeDriver: true }),
      Animated.timing(glow, { toValue: 0, duration: 450, useNativeDriver: true }),
    ]))
    loop.start()
    return () => { loop.stop(); glow.setValue(0) }
  }, [entry.youWon, glow])
  const glowOpacity = glow.interpolate({ inputRange: [0, 1], outputRange: [.15, .9] })
  // แสดง Hand Ranking ต่อท้าย G1/G2/G3 แทนการบอกว่าใครชนะ (มติลุงเยาะ 2026-12-05 — ดูจากไพ่+กรอบเรืองแสง
  // ก็รู้อยู่แล้วว่าใครชนะ ไม่ต้องพูดซ้ำ) ไม่มีผู้ชนะ (เสมอ) ไม่มี ranking ให้โชว์ เหลือแค่ "G{pile}" เฉยๆ
  const rankingLabel = entry.handRanking ? t(handRankKey(entry.handRanking), {}, locale) : ''
  return (
    <View style={styles.pileSummaryRow}>
      <Text style={[styles.pileSummaryLabel, entry.youWon && styles.pileSummaryLabelWon]}>
        G{entry.pile}{rankingLabel ? ` · ${rankingLabel}` : ''}
      </Text>
      <View style={styles.pileSummaryCards}>
        {(entry.cards.length === 5 ? entry.cards : Array.from<string | null>({ length: 5 }).fill(null)).map((card, index) => (
          <View key={card ?? `${entry.pile}-empty-${index}`} style={styles.pileSummaryCardSlot}>
            {entry.youWon && card && <Animated.View pointerEvents="none" style={[styles.pileSummaryGlow, { opacity: glowOpacity }]} />}
            <Image
              source={card ? CARD_IMG[card] : CARD_BACK_IMG}
              style={[styles.pileSummaryCard, !card && styles.pileSummaryCardEmpty]}
              resizeMode="cover"
            />
          </View>
        ))}
      </View>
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
  // flex:1 ให้ข้อความอยู่กึ่งกลางระหว่าง DeckStack/DiscardStack ในแถวเดียวกัน (มติลุงเยาะ 2026-12-05
  // รอบที่ห้า — ย้าย DeckStack/DiscardStack มารวมแถวนี้ ดู topInfoRow ด้านล่าง)
  infoLine: { flex: 1, color: TEXT_FAINT, fontSize: 11, textAlign: 'center' },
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

  // มติลุงเยาะ 2026-12-05 รอบที่ห้า: กลับเป็น 10 เหมือนเดิมก่อนมี pileRow — เหตุที่ต้องเพิ่มเป็น 30 ตอน
  // รอบสอง (pileRow เหนือ PlayerHud ทำให้ tableContent เหลือพื้นที่น้อยลง) ไม่มีอยู่แล้วตอนนี้เพราะ pileRow
  // ย้ายไปรวมแถวบนกับ infoLine แทน (ดู topInfoRow) — ถ้าเทสจริงแล้วกองกลางยังชิดมือ AI อยู่ ให้แจ้งปรับใหม่
  communityRow: { flexDirection: 'row', justifyContent: 'center', gap: 16, marginTop: 10 },
  communityPile: { alignItems: 'center' },
  communityPileConcealed: { opacity: 0 },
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
  dealLayer: { ...StyleSheet.absoluteFill, zIndex: 65, elevation: 65 },
  // top/left ของการ์ดลอยจริงๆ set สดจาก anchor ที่ CardFlight ได้รับมา (ดู app/game/tier-d/index.tsx's
  // CardFlight) — ที่เหลือใน style นี้แค่ position/ขนาดภาพเฉยๆ
  dealFlightCard: { position: 'absolute' },
  dealFlightImage: { width: 30, height: 42, borderRadius: 4 },
  // หน้าสรุปไพ่ชนะ 3 กอง ก่อนเข้า Match Result (ดู MatchPileSummaryOverlay) — คลุมทั้งจอ ซ้อนบนสุด
  // เหมือน VFX overlay อื่นๆ ของไฟล์นี้ (dealLayer=65 / WinnerHandShowcase=70) ใช้ 72 กันโผล่ทับซ้อน
  pileSummaryOverlay: { ...StyleSheet.absoluteFill, zIndex: 72, elevation: 72, alignItems: 'center', justifyContent: 'center', gap: 14, backgroundColor: 'rgba(7,36,20,.55)' },
  pileSummaryRow: { alignItems: 'center' },
  pileSummaryLabel: { color: '#F5F2E8', fontSize: 13, fontWeight: '800', letterSpacing: 1, marginBottom: 5 },
  pileSummaryLabelWon: { color: GOLD },
  pileSummaryCards: { flexDirection: 'row' },
  // slot กว้าง/สูงกว่าตัวไพ่จริงเล็กน้อย ให้กรอบเรืองแสง (pileSummaryGlow) โผล่พ้นขอบไพ่ออกมาเป็นฮาโลได้
  // (ดู comment ที่ MatchPileSummaryRow ด้านบน — 🅱️ Full System แก้ "ไพ่ไม่ชัดตอนกระพริบ")
  pileSummaryCardSlot: { width: 66, height: 88, alignItems: 'center', justifyContent: 'center', marginHorizontal: 3 },
  pileSummaryGlow: { position: 'absolute', width: 66, height: 88, borderRadius: 10, backgroundColor: 'rgba(255,215,106,.9)' },
  pileSummaryCard: { width: 54, height: 76, borderRadius: 5 },
  pileSummaryCardEmpty: { opacity: .35 },
  // แถวบนสุด: กองไพ่สำรับ(ซ้าย) · ข้อความ Level/Match(กลาง) · กองทิ้ง(ขวา) — มติลุงเยาะ 2026-12-05
  // รอบที่ห้า: ย้าย DeckStack/DiscardStack ขึ้นมารวมแถวเดียวกับ infoLine (เดิมแยกอยู่คนละแถวเหนือ
  // PlayerHud) ตำแหน่ง Left/Right ของกองทั้งสองยังอยู่ชิดขอบเดิมทุกประการ (paddingHorizontal เท่าเดิม)
  // กันไม่ให้ตำแหน่งไพ่หน้าจออื่น (กองกลาง/มือ AI) ขยับตามเหมือนตอนที่ pileRow ยังแยกอยู่คนละแถว
  topInfoRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18 },
  pileStack: { alignItems: 'center', width: 36 },
  pileStackCard: { width: 30, height: 42, borderRadius: 4, borderWidth: 1, borderColor: 'rgba(255,215,106,.6)' },
  pileStackImage: { width: 30, height: 42, borderRadius: 4 },
  pileStackCount: { marginTop: 2, color: GOLD_ALT, fontSize: 11, fontWeight: '800' },

  scoreLine: { color: TEXT, fontSize: 15, fontWeight: '600', marginBottom: 6, textAlign: 'center' },

  overlayBackdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,.72)', padding: 20 },
  overlayCard: { width: '100%', maxWidth: 420, backgroundColor: BG_ALT, borderRadius: 16, borderWidth: 2, borderColor: GOLD, padding: 20 },
})
