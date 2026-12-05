// app/game/tier-d/duel.tsx
// Rise Duel (Lv.1000+) - โหมดต่อจาก Solo ของ Rise เดิม (ดู index.tsx) คัดลอกโครง UI ของ index.tsx มา
// แก้เฉพาะจุดตามกฎ Architecture Rules ของโปรเจค ("Tier ใหม่ = copy จาก Tier ที่เสร็จแล้วมาแก้เฉพาะจุด")
// ต่างจาก Solo ตรงที่: ไม่มี Match 1/2/3 (ดวลละ 1 เกม G1-G3), มี TOKEN economy จริง (buy-in/เดิมพัน/
// ค่าธรรมเนียม TRADE ผ่าน tierDDuelLocalRuntime.ts), และมี TRADE phase ระหว่างดวลหลังชนะดวล 1-2
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Animated, Image, Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { router } from 'expo-router'
import {
  startTierDDuelLevel,
  settleCurrentDuel,
  requestTierDDuelExchange,
  resolveTierDDuelAiExchange,
  advanceToNextTierDDuel,
  seatDealtHandIndexOf,
  TIER_D_DUEL_ENTRY_RESERVE,
  type TierDDuelSession,
  type TierDDuelStartResult,
  type TierDDuelSettleOutcome,
} from '../../../src/offline/tierDDuelLocalRuntime'
import {
  TIER_D_SOLO_HUMAN_ID,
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
  isTierDArrangementLegal,
  type TierDSoloMatchOutcome,
} from '../../../src/offline/tierDSoloLocalRuntime'
import { defaultTierDArrangement, tierDComboKinds, type TierDArrangement, type TierDGameNumber, type TierDGameResolution } from '../../../src/offline/engine/tierDSolo'
import { TIER_D_DUEL_ECONOMY, tierDDuelStake, tierDDuelFinalProfit } from '../../../src/offline/engine/tierDRiseDuel'
import type { Card as EngineCard } from '../../../src/offline/engine/deck'
import type { Mission } from '../../../src/offline/engine/leagueGameplay'
import { adProvider } from '../../../src/ads/adProvider'
import { usePlayerStore, type TierDItemKey } from '../../../src/offline/playerStore'
import { TierDSoloResult, type DuelSettlement } from '../../../src/components/game/TierDSoloResult'
import GameTopBar from '../../../src/components/game/GameTopBar'
import { SharedGameTableFrame, SharedGameTableSurface } from '../../../src/components/game/SharedGameTable'
import PlayerHandView, { type HandCardData, type PlayerHandViewHandle } from '../../../src/components/game/PlayerHandView'
import BossHandRow from '../../../src/components/game/BossHandRow'
import { GameActionButton } from '../../../src/components/ui/GameActionButton'
import { CARD_IMG, CARD_BACK_IMG } from '../../../src/components/game/cardAssets'
import MissionRail, { type MissionRailState } from '../../../src/components/game/MissionRail'
import ComboCardBurst from '../../../src/components/vfx/ComboCardBurst'
import UserMissionBurst from '../../../src/components/vfx/UserMissionBurst'
import TripleSweepArc from '../../../src/components/vfx/TripleSweepArc'
import WinStreakSun from '../../../src/components/vfx/WinStreakSun'
import { WinnerHandShowcase } from '../../../src/components/game/WinnerHandShowcase'
import { AnimatedCardFlip } from '../../../src/components/game/AnimatedCardFlip'
import { playCardReveal } from '../../../src/services/gameSfxService'
import AvatarFrame from '../../../src/components/game/AvatarFrame'
import { AvatarDisplay, PRESET_AVATARS } from '../../../src/components/profile/AvatarPicker'
import { TierDVIPAnalysis, tierDAnalysisSnapshotFromMatch } from '../../../src/components/game/TierDVIPAnalysis'

const TABLE_BG = require('../../../assets/images/table_default.png')

// ต้นแบบขนาดไพ่เดี่ยว (Duel โชว์คู่ต่อสู้ที่กำลังดวลทีละ 1 ตัวเสมอ) มาจากหน้าออนไลน์เดิมของ Rise
// ก่อน port offline (มติลุงเยาะ 2026-12-04 "🅱️ Full System") — ดู index.tsx's seatCardMetrics
const TIER_D_BOT_AVATAR_KEYS = ['avatar_vip_01', 'avatar_vip_02', 'avatar_vip_03', 'avatar_vip_04', 'avatar_vip_05', 'avatar_vip_06', 'avatar_vip_07', 'avatar_vip_08', 'avatar_vip_09'] as const
const TIER_D_BOSS_AVATARS: Record<string, any> = {
  AI_REAPER: require('../../../assets/bosses/boss_reaper_avatar.png'),
  AI_CRAG: require('../../../assets/bosses/boss_crag_avatar.png'),
  AI_CORTEX: require('../../../assets/bosses/boss_cortex_avatar.png'),
  AI_CIPHER: require('../../../assets/bosses/boss_cipher_avatar.png'),
  MONARCH: require('../../../assets/bosses/boss_Monarch_avatar.png'),
  SOREN: require('../../../assets/bosses/boss_soren_avatar.png'),
}
function bossAvatarSource(botId: string): any | undefined {
  const key = Object.keys(TIER_D_BOSS_AVATARS).find(prefix => botId.startsWith(prefix))
  return key ? TIER_D_BOSS_AVATARS[key] : undefined
}
function hashedPresetKey(id: string): string {
  let hash = 0
  for (let index = 0; index < id.length; index++) hash = (hash * 31 + id.charCodeAt(index)) | 0
  return TIER_D_BOT_AVATAR_KEYS[Math.abs(hash) % TIER_D_BOT_AVATAR_KEYS.length]
}
function SeatAvatar({ botId, size = 30 }: { botId: string; size?: number }) {
  const bossSource = bossAvatarSource(botId)
  return (
    <AvatarFrame size={size}>
      {bossSource
        ? <Image source={bossSource} style={{ width: size, height: size, borderRadius: size / 2 }} resizeMode="cover" />
        : <AvatarDisplay config={{ type: 'preset', presetKey: hashedPresetKey(botId), frameKey: 'default' }} size={size} showFrame={false} />}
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

type Phase = 'arranging' | 'revealed' | 'trade' | 'levelComplete'
type PileKey = 'pile1' | 'pile2' | 'pile3'

const pileKeyFor = (pile: TierDGameNumber): PileKey => `pile${pile}` as PileKey

const SUIT_CODE: Record<EngineCard['suit'], string> = { spades: 's', hearts: 'h', diamonds: 'd', clubs: 'c' }
const cardCode = (card: EngineCard) => `${card.rank.toLowerCase()}${SUIT_CODE[card.suit]}`
const toHandCards = (cards: EngineCard[]): HandCardData[] => cards.map(card => ({ id: cardCode(card), key: cardCode(card) }))

function missionLabel(mission?: Mission): string | null {
  if (!mission) return null
  const rank = mission.rank.replaceAll('_', ' ').toUpperCase()
  return mission.negative ? `AVOID ${rank}+ (${mission.penalty})` : `NEED ${rank}`
}

function missionResultLabel(resolution: TierDGameResolution): string | null {
  const score = resolution.missionScores[TIER_D_SOLO_HUMAN_ID] ?? 0
  const penalty = resolution.missionPenalties[TIER_D_SOLO_HUMAN_ID] ?? 0
  if (score === 0 && penalty === 0) return null
  if (penalty < 0) return `Mission trap sprung ${penalty} pts`
  return `Mission complete +${score} pts`
}

function buildMissionRailState(session: TierDDuelSession, phase: Phase, resolution: TierDGameResolution | null): MissionRailState | undefined {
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

function seatLabel(session: TierDDuelSession, seatId: string): string {
  if (seatId === TIER_D_SOLO_HUMAN_ID) return 'You'
  const seat = session.state.seats.find(seat => seat.id === seatId)
  return seat?.bot ? `${seat.bot.emoji} ${seat.bot.name}` : 'Opponent'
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

function buildPileShowcase(session: TierDDuelSession, result: TierDGameResolution): PileShowcase | null {
  const winnerId = result.winnerId
  const hand = winnerId ? result.hands[winnerId] : undefined
  if (!winnerId || !hand || hand.bestFive.length !== 5) return null
  const bestFive = hand.bestFive.map(cardCode)
  const communityCards = session.state.communityPiles[pileKeyFor(result.game)].map(cardCode)
  const duelNumber = (session.state.duel?.current ?? 0) + 1
  return {
    key: `L${session.state.level}-D${duelNumber}-G${result.game}`,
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

function botRevealedCodes(session: TierDDuelSession, seatId: string): string[] {
  const arrangement = session.state.arrangements[seatId]
  if (!arrangement) return []
  const resolvedGames = session.state.gameResults.length
  const piles: EngineCard[][] = [arrangement.pile1, arrangement.pile2, arrangement.pile3]
  return piles.flatMap((pile, index) => (index < resolvedGames ? pile.map(cardCode) : pile.map(() => '')))
}

export default function TierDDuel() {
  const insets = useSafeAreaInsets()
  const [start] = useState<TierDDuelStartResult>(() => startTierDDuelLevel())

  if (!start.ok) {
    return (
      <SharedGameTableFrame>
        <SharedGameTableSurface backgroundSource={TABLE_BG} atmosphere="early">
          <View style={[styles.table, styles.blockedWrap, { paddingTop: insets.top + 40, paddingBottom: insets.bottom + 24 }]}>
            <Text style={styles.levelFailedBanner}>DUEL LOCKED</Text>
            <Text style={styles.sectionHint}>{start.reason}</Text>
            <Text style={styles.sectionHint}>Need {TIER_D_DUEL_ENTRY_RESERVE} tokens total (buy-in {TIER_D_DUEL_ECONOMY.buyIn} + every stake) before challenging a Duel level.</Text>
            <GameActionButton label="BACK" onPress={() => router.replace('/game/tier-d/mode-select')} accessibilityLabel="Back to mode select" style={styles.overlayButtonGap} />
          </View>
        </SharedGameTableSurface>
      </SharedGameTableFrame>
    )
  }

  return <DuelTable initialSession={start.session} insetsTop={insets.top} insetsBottom={insets.bottom} />
}

function DuelTable({ initialSession, insetsTop, insetsBottom }: { initialSession: TierDDuelSession; insetsTop: number; insetsBottom: number }) {
  const [session, setSession] = useState<TierDDuelSession>(initialSession)
  const [arrangement, setArrangement] = useState<TierDArrangement>(() => defaultTierDArrangement(initialSession.state.dealtHands[TIER_D_SOLO_HUMAN_ID]))
  const [selected, setSelected] = useState<{ pile: TierDGameNumber; index: number } | null>(null)
  const [phase, setPhase] = useState<Phase>('arranging')
  const [resolution, setResolution] = useState<TierDGameResolution | null>(null)
  const [duelOutcome, setDuelOutcome] = useState<TierDDuelSettleOutcome | null>(null)
  const [levelOutcome, setLevelOutcome] = useState<TierDSoloMatchOutcome | null>(null)
  const [tradeSelection, setTradeSelection] = useState<{ playerCard?: EngineCard; opponentCard?: EngineCard }>({})
  const [swapArmed, setSwapArmed] = useState(false)
  const [doublePicking, setDoublePicking] = useState(false)
  const preRevealScoresRef = useRef<Record<string, number>>({})
  // บั๊กเดียวกับ index.tsx (ดูคอมเมนต์ที่นั่น): handleContinue() synchronous ล้วน แตะซ้ำตอนจอค้างยิง
  // handleContinue() ซ้ำด้วย state เดิมก่อน React commit จริง — reset ผ่าน effect ด้านล่างเท่านั้น
  const continuingRef = useRef(false)
  const itemStock = usePlayerStore(state => state.profile?.tierDSolo.items)
  const tokens = usePlayerStore(state => state.profile?.tokens ?? 0)
  // currentWinStreak อ่านสดจาก store เสมอ (อัปเดตแล้วจริงภายใน completeLevel() ก่อนหน้านี้แล้ว) ใช้โชว์
  // "STREAK" stat ใน TierDSoloResult ตรงกับตัวเลขเดียวกันที่ WinStreakSun ใช้ตัดสินใจโชว์ด้านบน
  const currentStreak = usePlayerStore(state => state.profile?.tierDSolo.currentWinStreak ?? 0)
  const [comboBurst, setComboBurst] = useState<{ eventKey: string; kind: 'COMBO' | 'SUPER_COMBO' | 'YOU_WIN'; bonus: number } | null>(null)
  const [tripleSweep, setTripleSweep] = useState<{ scores: { game: TierDGameNumber; points: number }[] } | null>(null)
  const [winStreakCount, setWinStreakCount] = useState<number | null>(null)
  const [analysisOpen, setAnalysisOpen] = useState(false)
  // ใช้แสดง "TIME" stat ใน TierDSoloResult (มติลุงเยาะ 2026-12-05 — เอาหน้า Level Cleared เดิมกลับมา)
  // คำนวณครั้งเดียวตอนจบ Level ด้วยสูตรเดียวกับที่ completeLevel() ของ engine ใช้ภายใน ไม่มี field นี้ใน
  // TierDSoloMatchOutcome ที่ engine คืนมาให้ตรงๆ
  const [levelElapsedMs, setLevelElapsedMs] = useState<number | null>(null)
  // ไพ่ลอยกลางจอ + Hand Ranking ตอนหงายไพ่กองนั้น — ไม่ null ระหว่างเล่น VFX เท่านั้น (เคลียร์เองตอน
  // onComplete) ปิดกั้น resultBanner/mission burst/undo link ไว้ชั่วคราวไม่ให้จอรกซ้อนกับ VFX
  const [pileShowcase, setPileShowcase] = useState<PileShowcase | null>(null)
  // VFX แจกไพ่ตอนเริ่มดวล (มติลุงเยาะ 2026-12-05 — เล่นเต็มทุกครั้ง กดข้ามไม่ได้) false = กำลังแจก/
  // ยังไม่หงาย ต้องซ่อนไพ่กองกลาง+มือผู้เล่นจริงไว้ก่อน (ดู DealIntroOverlay) true = แจกจบแล้ว โชว์ตามปกติ
  const [dealIntroDone, setDealIntroDone] = useState(false)
  // true = เด็คลอยแจกครบแล้ว (Phase A ของ DealIntroOverlay จบ) ถึงจะเริ่มพลิกหงายทีละกองได้
  // (อัปเดต 2026-12-05: แยก Phase A ออกจาก Phase B แล้ว — Phase B ไม่ใช่ overlay ลอยแยกอีกต่อไป แต่พลิก
  // การ์ดจริงที่ CommunityRow/PlayerHandView ตรงตำแหน่ง/ขนาดเดียวกับตอนเล่นจริงเลย ดู useDealReveal ด้านล่าง)
  const [dealFlightDone, setDealFlightDone] = useState(false)
  const { revealedThrough, flippingPile } = useDealReveal(dealFlightDone, () => setDealIntroDone(true))
  const opponentId = session.state.duel?.order[session.state.duel.current]?.id
  // Duel โชว์คู่ต่อสู้ทีละ 1 ตัวเสมอ (ต่างจาก Solo ที่มี seatCount ผันแปร) — ใช้ 0/1 แทน opponents.length
  // ของ index.tsx แต่ pattern/ชื่อ ref เดิมเก็บไว้เหมือนกันทุกจุด (seatIndex คงที่ 0 เสมอ)
  const opponentCount = opponentId ? 1 : 0

  // Full System ตำแหน่งจริง (มติลุงเยาะ 2026-12-05) — พิกัดจริงบนจอของเด็ค/กองทิ้ง/ไพ่กองกลาง 6 ใบ/
  // กลุ่มไพ่ AI ต่อกอง/ไพ่มือผู้เล่น 11 ใบ วัดครั้งเดียวตอน mount (ตำแหน่ง UI ไม่ขยับข้ามดวล/เลเวล) แล้วใช้
  // คำนวณ offset ของไพ่ลอยทั้งตอนแจก (deck→จริง) และตอนเก็บกลับหลังรู้ผลแพ้ชนะ (จริง→discard) ดู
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
  // ข้ามไปเฉยๆ ไม่ถือเป็นพลาด ต่างจากตอน mount ที่ทุกกองต้องวัดได้ครบ (skipPiles ว่าง)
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
      for (let s = 0; s < opponentCount; s++) {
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
  }, [opponentCount])
  // วัดพิกัดจริงตอน mount และทุกครั้งที่ dealTargets ถูกเคลียร์เป็น null — รอ 1 เฟรมให้ layout commit จริง
  // ก่อน retry กันพลาดจังหวะแรก ถ้าพลาดครบ 10 ครั้งค่อย fallback เป็นจุดเด็คล้วน (ดู offsetFromDeck) กันเกม
  // ค้างทั้งกระดานถ้าวัดพิกัดจริงไม่ได้เลยในอุปกรณ์แปลกๆ · บั๊กที่แก้: เดิม deps มีแค่ [measureDealTargets]
  // ซึ่งเปลี่ยน reference ก็ต่อเมื่อ opponentCount เปลี่ยนเท่านั้น ถ้าเลเวล/แมตช์ใหม่มี AI จำนวนเท่าเดิม
  // effect นี้จะไม่รันซ้ำเลย ทำให้ setDealTargets(null) ไม่มีผล จอไม่แจกไพ่ให้ค้างตลอด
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
  const dealEvents = useMemo(() => buildDealEvents(opponentCount), [opponentCount])
  const dealOffsets = useMemo<Point[] | null>(() => {
    if (!dealTargets) return null
    return dealEvents.map(event => offsetFromDeck(targetCenterFor(event, dealTargets), dealTargets.deck))
  }, [dealEvents, dealTargets])
  // ไพ่ทุกใบของกองที่หงายจบ (ผู้เล่น + AI + กองกลาง ทั้งผู้ชนะและผู้แพ้) ลอยไปกองทิ้งทางขวา — ไม่ใช่กลับ
  // เด็คทางซ้าย (มติลุงเยาะ 2026-12-05 แก้ไขรอบสอง: เด็ค=สำรับที่ยังไม่แจก กองทิ้ง=เล่นไปแล้ว คนละกอง)
  const buildRetireOffsets = useCallback((pile: TierDGameNumber): Point[] => {
    if (!dealTargets) return []
    const pi = (pile - 1) as 0 | 1 | 2
    const pileSize = TIER_D_PILE_SIZES[pi]
    const offsets: Point[] = []
    for (let c = 0; c < 2; c++) offsets.push(offsetFromDeck(dealTargets.community[pi]?.[c] ?? null, dealTargets.discard))
    for (let c = 0; c < pileSize; c++) {
      const hit = dealTargets.hand.find(h => h.pi === pi && h.ci === c)
      offsets.push(offsetFromDeck(hit ? { x: hit.x, y: hit.y } : null, dealTargets.discard))
    }
    for (let s = 0; s < opponentCount; s++) {
      const offset = offsetFromDeck(dealTargets.ai[s]?.[pi] ?? null, dealTargets.discard)
      for (let c = 0; c < pileSize; c++) offsets.push(offset)
    }
    return offsets
  }, [dealTargets, opponentCount])
  // ไพ่กองที่หงายรู้ผลแพ้ชนะแล้วไหลไปกองทิ้ง (มติลุงเยาะ 2026-12-05) — retiredPiles ซ่อนไพ่ของกองนั้น
  // ถาวรจนจบดวล ดู effect ด้านล่างที่ trigger ตอน pileShowcase เคลียร์
  const [retiringPile, setRetiringPile] = useState<TierDGameNumber | null>(null)
  const [retireOffsets, setRetireOffsets] = useState<Point[] | null>(null)
  const [retiredPiles, setRetiredPiles] = useState<TierDGameNumber[]>([])
  const handledRetireRef = useRef(new Set<TierDGameNumber>())
  useEffect(() => {
    if (retiringPile === null || !retireOffsets) return
    const finishedPile = retiringPile
    const timer = setTimeout(() => {
      setRetiredPiles(prev => prev.includes(finishedPile) ? prev : [...prev, finishedPile])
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
  // วัดพิกัดจริงซ้ำหลังกองไหนเก็บกลับไปแล้ว (มติลุงเยาะ 2026-12-05 — Full System recenter) กองที่เหลือ
  // ขยับมากึ่งกลางแถวใหม่ตาม flex layout ต้องรอ 1 เฟรมให้ layout commit จริงก่อนค่อยวัด (length===3 =
  // ทุกกองถูกเก็บหมดแล้ว ไม่มีอะไรเหลือให้วัดซ้ำ ข้ามไปเลย)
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
  // effectivelyHiddenPiles (มติลุงเยาะ 2026-12-05 รอบที่เก้า — บั๊กเดียวกับ index.tsx "ไพ่สวอปทันทีไม่จาง"):
  // ถือ retiringPile เสมือน retired แล้วสำหรับ "จะโชว์ไพ่จริงไหม" เท่านั้น กันไพ่หงายจริงโผล่กลับมาแวบหนึ่ง
  // ระหว่างที่ CardFlight กำลังลอยไปกองทิ้ง (ดู comment เต็มที่ index.tsx)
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
  const preReady = !session.state.arrangements[TIER_D_SOLO_HUMAN_ID]

  const handleExit = () => router.replace('/game/tier-d/mode-select')

  const showInterstitialIfDue = async () => {
    if (levelOutcome?.kind !== 'level_complete' || !levelOutcome.interstitialDue) return
    const result = await adProvider.showInterstitial()
    if (result.shown) usePlayerStore.getState().markInterstitialShown()
  }
  const handleLevelCompleteExit = async () => { await showInterstitialIfDue(); handleExit() }

  const handleCardTap = (pile: TierDGameNumber, index: number) => {
    if (phase !== 'arranging') return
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

  // G3 ของดวลนี้ถูก Commit แล้ว — settle เดิมพันจริงผ่าน settleCurrentDuel() แล้วแยก 3 ทาง (ดูคอมเมนต์
  // หัว tierDDuelLocalRuntime.ts): แพ้ดวล = จบ Level ทันที / ชนะดวล 1-2 = เปิด TRADE / ชนะดวล 3 = จบ Level ชนะ
  useEffect(() => { continuingRef.current = false }, [phase, resolution])

  const handleContinue = () => {
    if (continuingRef.current) return
    continuingRef.current = true
    // เคลียร์ showcase ของกองก่อนทันทีที่กดต่อ (ถ้ายังมีกองถัดไปจะตั้งใหม่ด้านล่าง ถ้าเป็น G3 สุดท้าย
    // จะไม่มีกองใหม่ให้ตั้ง ต้องเคลียร์ไว้ กัน overlay ของ G3 ค้างทับหน้า settle/trade ของดวลนี้)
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
    const comboTotal = (session.state.comboBonuses?.[TIER_D_SOLO_HUMAN_ID] ?? 0) + (session.state.missionStreakBonusAward ?? 0)
    const comboKind = tierDComboKinds(session.state)[TIER_D_SOLO_HUMAN_ID]
    const duelKeyPart = `L${session.state.level}-D${(session.state.duel?.current ?? 0) + 1}`
    const outcome = settleCurrentDuel(session)
    if (outcome.kind === 'level_complete') {
      const streak = usePlayerStore.getState().profile?.tierDSolo.currentWinStreak ?? 0
      if (streak >= 3) setWinStreakCount(streak)
      else setComboBurst({ eventKey: `${duelKeyPart}-win`, kind: 'YOU_WIN', bonus: 0 })
    } else if (comboTotal > 0) {
      setComboBurst({ eventKey: `${duelKeyPart}-combo`, kind: comboKind === 'SUPER_COMBO' ? 'SUPER_COMBO' : 'COMBO', bonus: comboTotal })
    }
    setDuelOutcome(outcome)
    setSession({ ...session })
    if (outcome.kind === 'duel_won_swap') { setPhase('trade'); return }
    setLevelElapsedMs(Date.now() - session.levelStartedAt)
    setLevelOutcome(outcome.levelOutcome)
    setPhase('levelComplete')
  }

  const resetForNextDuel = () => {
    setArrangement(defaultTierDArrangement(session.state.dealtHands[TIER_D_SOLO_HUMAN_ID]))
    setSelected(null)
    setResolution(null)
    setDuelOutcome(null)
    setTradeSelection({})
    setSwapArmed(false)
    setDoublePicking(false)
    setDealIntroDone(false)
    setDealFlightDone(false)
    setRetiringPile(null)
    setRetireOffsets(null)
    setRetiredPiles([])
    // บั๊กเดียวกับ index.tsx's handleContinueToNextMatch (มติลุงเยาะ 2026-12-05 รอบที่เจ็ด): ตอนจบดวล
    // ก่อนหน้า effect "recenter กองที่เหลือ" ทิ้ง dealTargets ไว้เป็นสแนปช็อตเก่าที่กอง 1-2 ไม่ถูกวัด
    // (ว่าง/ZERO_POINT) ค่าค้างนี้ไหลเข้าดวลใหม่โดยไม่มีอะไร reset ทำให้ VFX แจกไพ่กอง 1-2 ของดวลใหม่ลอย
    // ไปที่ (0,0) สัมพัทธ์เด็ค (อยู่บนสุดจอ) เห็นเป็นลอยขึ้นด้านบน — บังคับวัดพิกัดจริงใหม่หมดทุกครั้งเริ่ม
    // ดวลใหม่เสมอ เหมือน handleNextLevel ด้านล่าง
    setDealTargets(null)
    handledRetireRef.current.clear()
    setLevelElapsedMs(null)
    setSession({ ...session })
    setPhase('arranging')
  }

  const handleAdvanceAfterTrade = () => {
    resolveTierDDuelAiExchange(session)
    advanceToNextTierDDuel(session)
    resetForNextDuel()
  }

  const handleConfirmTrade = () => {
    if (duelOutcome?.kind !== 'duel_won_swap' || !tradeSelection.playerCard || !tradeSelection.opponentCard) return
    const playerIndex = seatDealtHandIndexOf(session, TIER_D_SOLO_HUMAN_ID, tradeSelection.playerCard)
    const opponentIndex = seatDealtHandIndexOf(session, duelOutcome.opponentId, tradeSelection.opponentCard)
    if (playerIndex < 0 || opponentIndex < 0) return
    const ok = requestTierDDuelExchange(session, duelOutcome.opponentId, playerIndex, opponentIndex, duelOutcome.exchangeFee)
    if (!ok) { Alert.alert('Trade unavailable', `Need ${duelOutcome.exchangeFee} tokens.`); return }
    handleAdvanceAfterTrade()
  }

  const handleSkipTrade = () => handleAdvanceAfterTrade()

  const handleNextLevel = async () => {
    await showInterstitialIfDue()
    const next = startTierDDuelLevel()
    if (!next.ok) { Alert.alert('Insufficient tokens', next.reason); router.replace('/game/tier-d/mode-select'); return }
    setSession(next.session)
    setArrangement(defaultTierDArrangement(next.session.state.dealtHands[TIER_D_SOLO_HUMAN_ID]))
    setSelected(null)
    setResolution(null)
    setDuelOutcome(null)
    setLevelOutcome(null)
    setLevelElapsedMs(null)
    setTradeSelection({})
    setSwapArmed(false)
    setDoublePicking(false)
    setAnalysisOpen(false)
    setDealIntroDone(false)
    setDealFlightDone(false)
    setRetiringPile(null)
    setRetireOffsets(null)
    setRetiredPiles([])
    handledRetireRef.current.clear()
    // Level ใหม่อาจมีคู่ดวลคนละชุด — บังคับวัดพิกัดจริงใหม่ กันพิกัดของเลเวลก่อนหน้าค้าง
    setDealTargets(null)
    setPhase('arranging')
  }

  const headerRound = phase === 'revealed' && resolution ? resolution.game : Math.min(3, session.state.gameResults.length + 1)
  const handPiles: [HandCardData[], HandCardData[], HandCardData[]] = [
    toHandCards(arrangement.pile1), toHandCards(arrangement.pile2), toHandCards(arrangement.pile3),
  ]
  const duelNumber = (session.state.duel?.current ?? 0) + 1
  const stake = session.state.duel ? tierDDuelStake(session.state.duel.current) : 0

  return (
    <SharedGameTableFrame>
      <SharedGameTableSurface backgroundSource={TABLE_BG} atmosphere="early">
        <View style={[styles.table, { paddingBottom: insetsBottom + 10 }]}>
          <GameTopBar
            tierName="RISE"
            tierStars={1}
            round={headerRound}
            totalRounds={3}
            isWeb={false}
            insetsTop={insetsTop}
            opacity={1}
            rightSlot={(
              <Pressable accessibilityRole="button" accessibilityLabel="Exit Rise Duel" onPress={handleExit}>
                <Text style={styles.exitLink}>EXIT</Text>
              </Pressable>
            )}
          />
          <Text style={styles.infoLine}>LEVEL {session.state.level} · DUEL {duelNumber}/3 · STAKE {stake} · BALANCE {tokens}</Text>

          <DuelQueueRow session={session} />

          <View style={styles.tableContent}>
            {opponentId && (
              <BotSeat
                session={session}
                opponentId={opponentId}
                name={seatLabel(session, opponentId)}
                score={session.state.scores[opponentId] ?? 0}
                revealed={botRevealedCodes(session, opponentId)}
                hiddenPiles={aiHiddenPiles}
                omitPiles={aiOmitPiles}
                registerPileRef={(pi, ref) => registerAiRef(0, pi, ref)}
              />
            )}
            <View style={styles.mainArea}>
              <CommunityRow community={session.state.communityPiles} missions={session.state.missions} metrics={{ cardW: 50, cardH: 72 }} revealedThrough={revealedThrough} flippingPile={flippingPile} dealt={dealFlightDone} retiredPiles={effectivelyHiddenPiles} showcasePile={pileShowcase?.pile ?? null} registerCardRef={registerCommunityRef} />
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
            <PileRetireOverlay discardAnchor={dealTargets.discard} offsets={retireOffsets} />
          )}

          <View style={styles.pileRow}>
            <DeckStack ref={deckRef} count={session.state.drawPile.length} />
            <DiscardStack ref={discardRef} hasCards={retiredPiles.length > 0} />
          </View>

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
                  eventKey={`L${session.state.level}-D${duelNumber}-G${resolution.game}`}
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
              matchKey={`L${session.state.level}-D${duelNumber}`}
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
            {/* มติลุงเยาะ 2026-12-05 — บั๊กเดียวกับ index.tsx (ดูคอมเมนต์ที่นั่น): เพิ่ม !pileShowcase
                กัน WinnerHandShowcase ที่ค้างจอ 3-7+ วินาที ทำให้กดปุ่มนี้แล้วดูเหมือนไม่ติด ไพ่เก็บกลับ
                กองก็ถือเป็น VFX ค้างจอเหมือนกัน (ดู retiring) เพิ่ม !retiring กันเหตุผลเดียวกัน */}
            {phase === 'revealed' && resolution && !pileShowcase && !retiring && (
              <GameActionButton
                label={resolution.game < 3 ? `CONTINUE TO G${resolution.game + 1}` : 'SETTLE DUEL'}
                onPress={handleContinue}
                accessibilityLabel="Continue"
              />
            )}
          </View>

          {phase === 'trade' && duelOutcome?.kind === 'duel_won_swap' && (
            <CenterOverlay>
              <TradeOverlay
                session={session}
                outcome={duelOutcome}
                tradeSelection={tradeSelection}
                tokens={tokens}
                onPickPlayerCard={card => setTradeSelection(prev => ({ ...prev, playerCard: card }))}
                onPickOpponentCard={card => setTradeSelection(prev => ({ ...prev, opponentCard: card }))}
                onConfirm={handleConfirmTrade}
                onSkip={handleSkipTrade}
              />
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
              // แทน DuelCompleteOverlay ธรรมดา (🅱️ Full System) ตัด prop ที่ผูกกับระบบออนไลน์เดิมออก
              // (competition/ranking) · duelSettlement พอร์ตจาก session.state.duel.results จริง ·
              // ANALYSIS/EXIT ย้ายมาเป็นลิงก์มุมบนแทนปุ่มเต็ม (TierDSoloResult ไม่มีช่องให้ปุ่มสำรองเพิ่ม)
              (() => {
                const duel = session.state.duel
                const finalProfit = duel ? tierDDuelFinalProfit(duel) : 0
                const lastResult = duel && duel.results.length > 0 ? duel.results[duel.results.length - 1] : undefined
                const duelSettlement: DuelSettlement | undefined = duel ? {
                  duels: duel.results.map((result, index) => ({ duel: index + 1, ...result.settlement })),
                  finalProfit,
                  latestTokenBalance: tokens,
                } : undefined
                return (
                  <View style={styles.levelResultLayer}>
                    <View style={[styles.levelResultTopBar, { paddingTop: insetsTop + 10 }]}>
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
                      playerScore={lastResult?.playerScore ?? 0}
                      opponentScore={lastResult?.opponentScore ?? 0}
                      streak={currentStreak}
                      level250Unlocked={false}
                      playerWon={levelOutcome.playerWon}
                      duelSettlement={duelSettlement}
                      latestTokenBalance={tokens}
                      elapsedMs={levelElapsedMs ?? undefined}
                      reward={{ items: levelOutcome.rewardedItems.map(reward => ({ itemKey: reward.item, quantity: reward.quantity })), adBonusQuantity: 0 }}
                      rewardEligible={levelOutcome.rewardedItems.length > 0}
                      rewardClaimed
                      // แพ้ = กลับไปเลือกโหมดใหม่ของ level เดิมเสมอ (ไม่ retry ในหน้านี้ตรงๆ) — ปุ่ม
                      // CONTINUE ของ TierDSoloResult (เดิมเขียนว่า TRY AGAIN) เลยพาไปที่นี่เหมือนเดิม
                      onNext={levelOutcome.playerWon ? handleNextLevel : handleLevelCompleteExit}
                    />
                  </View>
                )
              })()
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

// --- Duel queue 1/2/3 strip (ใครชนะไปแล้ว/กำลังดวล/ยังรอ) ---
function DuelQueueRow({ session }: { session: TierDDuelSession }) {
  const duel = session.state.duel
  if (!duel) return null
  return (
    <View style={styles.duelQueueRow}>
      {duel.order.map((opponent, index) => {
        const status = index < duel.current ? 'WON' : index === duel.current ? 'NOW' : 'NEXT'
        return (
          <View key={opponent.id} style={[styles.duelQueuePill, status === 'NOW' && styles.duelQueuePillActive]}>
            <SeatAvatar botId={opponent.aiConfigId} size={20} />
            <Text style={styles.duelQueueText} numberOfLines={1}>{opponent.name}</Text>
            <Text style={[styles.duelQueueStatus, status === 'WON' && styles.duelQueueStatusWon]}>{status}</Text>
          </View>
        )
      })}
    </View>
  )
}

// --- Pre-READY item rail: เหมือน index.tsx ทุกจุด ---
function ItemRail({ session, stock, swapArmed, doublePicking, onToggleSwap, onShuffle, onToggleDoublePick, onPickPile }: {
  session: TierDDuelSession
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

// --- Active opponent seat (Duel always shows exactly 1 AI — ต้นแบบขนาดไพ่เดี่ยว 50/72/-35, ดู
// index.tsx's seatCardMetrics(1)) — รับ session เพื่อหา seat.bot.id จริง (มี suffix) มาจับคู่ avatar
// boss ให้ตรง ไม่ใช่ aiConfigId/opponentId เปล่าๆ ที่เป็น seat id ธรรมดา ไม่ match prefix ได้
function BotSeat({ session, opponentId, name, score, revealed, hiddenPiles, omitPiles, registerPileRef }: {
  session: TierDDuelSession
  opponentId: string
  name: string
  score: number
  revealed: string[]
  hiddenPiles?: number[]
  omitPiles?: number[]
  registerPileRef?: (pileIndex: number, ref: any) => void
}) {
  const seat = session.state.seats.find(s => s.id === opponentId)
  return (
    <View style={[styles.botSeat, styles.botCenter]}>
      <View style={styles.seatHud}>
        <SeatAvatar botId={seat?.bot?.id ?? opponentId} />
        <View style={styles.seatHudText}>
          <Text style={styles.seatName} numberOfLines={1}>{name}</Text>
          <Text style={styles.seatScoreLine}>SCORE {score}</Text>
        </View>
      </View>
      <BossHandRow revealed={revealed} showPileLabels={false} showFrame={false} cardW={50} cardH={72} overlap={-35} hiddenPiles={hiddenPiles} omitPiles={omitPiles} registerPileRef={registerPileRef} />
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
// cardW/cardH = 50/72 เท่ากับไพ่มือ AI เดี่ยวของ Duel (BotSeat ด้านบน) - ไพ่กองกลางต้องอ่านง่าย
// เท่าไพ่ AI เสมอ (มติลุงเยาะ 2026-12-05 - เทสจริงแล้วไพ่กองกลางเดิม 32×46 เล็กเกินอ่านไม่ออก)
// revealedThrough/flippingPile (มติลุงเยาะ 2026-12-05 — VFX แจกไพ่): แทนที่ hidden boolean เดิม (คว่ำ/
// หงายทั้งหมดทีเดียว) ด้วยสถานะต่อกอง — กองที่ game<=revealedThrough หงายจริงแล้ว, game===flippingPile
// กำลังพลิก 180° ด้วย AnimatedCardFlip ที่ตำแหน่ง/ขนาดเดียวกับการ์ดจริงเป๊ะ (ไม่ใช่ overlay ลอยแยกอีกต่อไป),
// กองที่เหลือยังคว่ำเป็น CARD_BACK_IMG ปกติ — label+mission badge ยังโชว์ตามปกติ (ไม่ได้ spoil หน้าไพ่)
function CommunityRow({ community, missions, metrics, revealedThrough = 3, flippingPile = null, dealt = true, retiredPiles = [], showcasePile = null, registerCardRef }: { community: TierDDuelSession['state']['communityPiles']; missions: Mission[]; metrics: { cardW: number; cardH: number }; revealedThrough?: 0 | 1 | 2 | 3; flippingPile?: TierDGameNumber | null; dealt?: boolean; retiredPiles?: TierDGameNumber[]; showcasePile?: TierDGameNumber | null; registerCardRef?: (pileIndex: number, cardIndex: number, ref: any) => void }) {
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
        if (retiredPiles.includes(game) || game === showcasePile) return null
        const mission = missions.find(m => m.pile === game)
        const isFlipping = game === flippingPile
        const isRevealed = game <= revealedThrough
        const isEmpty = !dealt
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

// กองไพ่สำรับ (ยังไม่แจก) ถาวรเหนือ PlayerHud ฝั่งซ้าย (มติลุงเยาะ 2026-12-05 แก้ไขรอบสอง) — ref นี้คือ
// deckRef ตัวเดียวกับที่ measureDealTargets วัดพิกัดจริงไปใช้เป็นต้นทาง VFX แจกไพ่ ตัวเลขใต้ภาพคือจำนวนไพ่
// ที่เหลือจริงใน drawPile (session.state.drawPile.length) อัปเดตสดทุกครั้งที่แจกไพ่เพิ่ม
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

// กองไพ่ทิ้ง (เล่นไปแล้ว) ถาวรเหนือ PlayerHud ฝั่งขวา Top เดียวกับ DeckStack (มติลุงเยาะ 2026-12-05 แก้ไข
// รอบสอง) — ref นี้คือ discardRef ที่ PileRetireOverlay ใช้เป็นปลายทาง VFX เก็บไพ่กลับ ซ่อนภาพไว้จนกว่าจะมี
// กองแรกไหลมาถึง (hasCards=false) กัน node ว่างเปล่าถูก Android ตัดทิ้งจาก native tree จนวัดพิกัดไม่ได้ —
// เว้น Image ไว้เสมอ แค่ opacity 0 ไม่ใช่ conditional render
const DiscardStack = React.forwardRef<View, { hasCards: boolean }>(function DiscardStack({ hasCards }, ref) {
  return (
    <View style={styles.pileStack}>
      <View ref={ref} style={styles.pileStackCard}>
        <Image source={CARD_BACK_IMG} style={[styles.pileStackImage, { opacity: hasCards ? 1 : 0 }]} resizeMode="cover" />
      </View>
    </View>
  )
})

// ─── VFX แจกไพ่/เก็บไพ่ตอนเริ่ม-จบแต่ละกอง (มติลุงเยาะ 2026-12-05 แก้ไขรอบสอง) ─────────────────────
// Flow เหมือน Solo เป๊ะ (ดู index.tsx) ต่างแค่ seatCount ของ Duel คงที่ 1 เสมอ (AI คู่ดวลเดียว) — เด็ค
// คว่ำ+จำนวนที่เหลือ (DeckStack) อยู่เหนือ PlayerHud ฝั่งซ้าย, กองทิ้ง (DiscardStack) อยู่แถวเดียวกันฝั่ง
// ขวา ไพ่ที่หงายรู้ผลแล้วลอยไปกองทิ้งค้างอยู่ถาวร ไม่ใช่ลอยคืนที่เดิมแบบเดิมอีกแล้ว
const DEAL_STAGGER_MS = 130
const DEAL_FLIGHT_MS = 480
const DEAL_SETTLE_MS = 140
const REVEAL_FLIP_MS = 650
const REVEAL_PILE_GAP_MS = 850
// ไพ่ไหลไปกองทิ้งหลังรู้ผลแพ้ชนะแต่ละกอง (มติลุงเยาะ 2026-12-05) — ไวกว่าตอนแจกเพราะเป็นแค่ VFX เก็บกวาด
// จอ ไม่ต้องให้ผู้เล่นตามอ่านไพ่เหมือนตอนแจก
const RETIRE_STAGGER_MS = 90
const RETIRE_FLIGHT_MS = 420
const RETIRE_SETTLE_MS = 80
// ดูคอมเมนต์เดียวกันที่ tier-d/index.tsx — จำกัด wave stagger ไว้ที่ 8 กลุ่มกันปุ่ม "SEE MATCH RESULT"
// หายนานขึ้นตามจำนวนไพ่แบบไม่มีเพดาน (มติลุงเยาะ 2026-12-05 — บั๊กปุ่มต้องกดหลายครั้ง)
const RETIRE_MAX_STAGGER_STEPS = 8
const TIER_D_PILE_SIZES: readonly [number, number, number] = [3, 3, 5]

type Point = { x: number; y: number }
const ZERO_POINT: Point = { x: 0, y: 0 }
type DealEvent = { seat: 'ai' | 'player' | 'community'; seatIndex: number; pileIndex: 0 | 1 | 2; cardIndex: number }

// pile1=3, pile2=3, pile3=5 ใบ/คน — แจกสลับ AI, Player ทีละใบจนครบใบนั้นของทุกคน วนจน 3 กอง (เหมือน
// เดียลเลอร์เดินแจกรอบโต๊ะจริง) ปิดท้ายด้วยกองกลาง 3 กอง กองละ 2 ใบ ไม่สลับกับใคร — pileIndex/cardIndex
// ใช้ map เข้ากับพิกัดจริงที่วัดได้ (ดู DealTargets/targetCenterFor ด้านล่าง)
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
// UI ไม่ขยับระหว่างดวล/เลเวล วัดครั้งเดียวพอ ดู measureDealTargets ใน DuelTable) เก็บไว้ใช้ทั้งตอนแจก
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
// appear=true (ตอนแจก) เริ่มที่ opacity 0 แล้ว fade เข้า, appear=false (ตอนไหลไปกองทิ้ง) ก็ fade-in จาง
// 0→1 เหมือนกัน (มติลุงเยาะ 2026-12-05 รอบที่เก้า — บั๊กเดียวกับ index.tsx "ไพ่สวอปทันทีไม่จาง" ไพ่หงาย
// จริงบนโต๊ะถูกซ่อนต่อเนื่องแล้วด้วย effectivelyHiddenPiles จุดนั้นว่างเปล่าพอดีตอนนี้เริ่ม ให้การ์ด-แบ็ค
// fade-in ขณะยังนิ่งก่อนค่อยลอย ไม่ใช่โผล่เต็มทันทีเหมือนเดิม) — ทั้งสองกรณี unmount ตอนโหนดจริง (การ์ดที่
// แจกแล้ว/กองทิ้งสะสม) เข้ามาแทนที่สนิทพอดี ไม่มีช่วงที่ค้างเห็นซ้อนกัน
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

function retireDurationFor(offsetCount: number): number {
  return Math.min(offsetCount, RETIRE_MAX_STAGGER_STEPS) * RETIRE_STAGGER_MS + RETIRE_FADE_IN_MS + RETIRE_FLIGHT_MS + RETIRE_SETTLE_MS
}

// Phase A เท่านั้น (ไพ่ลอยออกจากเด็ค) — deckAnchor คือพิกัดจริงของกองไพ่สำรับถาวร (DeckStack) ที่ parent
// วัดมาให้แล้ว, events เป็น offset จริงที่ parent คำนวณมาให้แล้ว (null = ยังวัดพิกัดไม่ครบ ไม่มีไพ่ลอยเลย
// สักใบ ไม่เริ่มจับเวลา Phase A จนกว่าจะพร้อม) — Phase B (พลิกหงาย) พลิกการ์ดจริงที่ CommunityRow/
// PlayerHandView ตรงตำแหน่ง/ขนาดเดียวกับตอนเล่นจริงแยกไปอยู่ที่ useDealReveal ด้านล่าง ไม่ใช่ overlay
// ลอยแยกอีกต่อไป
function DealIntroOverlay({ deckAnchor, events, onComplete }: { deckAnchor: Point; events: Point[] | null; onComplete: () => void }) {
  useEffect(() => {
    if (!events) return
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
// (ผู้เล่น + AI + กองกลาง ทั้งผู้ชนะและผู้แพ้) ลอยจากตำแหน่งจริงไปกองทิ้ง (DiscardStack) ทางขวา แล้วค้าง
// อยู่ที่นั่นถาวร (ไม่ fade ออกแล้ว — เป็นกองจริงที่สะสมเพิ่มขึ้นทุกกอง ดู buildRetireOffsets/retiringPile
// ใน DuelTable — offsets คำนวณจาก dealTargets.discard ตัวเดียวกันทุกกอง)
function PileRetireOverlay({ discardAnchor, offsets }: { discardAnchor: Point; offsets: Point[] }) {
  return (
    <View pointerEvents="none" style={styles.dealLayer}>
      {offsets.map((offset, index) => (
        <CardFlight key={index} delay={Math.min(index, RETIRE_MAX_STAGGER_STEPS - 1) * RETIRE_STAGGER_MS} anchor={discardAnchor} fromOffset={offset} toOffset={ZERO_POINT} appear={false} flightMs={RETIRE_FLIGHT_MS} settleMs={RETIRE_SETTLE_MS} />
      ))}
    </View>
  )
}

// Phase B: พลิกหงายทีละกอง G1→G2→G3 (มติลุงเยาะ 2026-12-05) — คืน revealedThrough/flippingPile ให้
// CommunityRow/PlayerHandView พลิกการ์ดจริงของตัวเองตรงตำแหน่ง/ขนาดเดียวกับตอนเล่นจริง (ไม่ใช่ overlay
// ลอยแยกแบบเดิม) เริ่มทำงานเมื่อ active=true (Phase A/DealIntroOverlay จบแล้ว) เรียก onDone ตอนกองที่ 3
// หงายเสร็จ — active=false (เริ่มดวล/เลเวลใหม่) รีเซ็ตกลับ 0/null ทันทีให้พร้อมสำหรับรอบถัดไป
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

// --- Overlay shell ---
function CenterOverlay({ children }: { children: React.ReactNode }) {
  return (
    <View style={styles.overlayBackdrop}>
      <View style={styles.overlayCard}>{children}</View>
    </View>
  )
}

function comboSummaryLine(session: TierDDuelSession): string | null {
  const bonus = session.state.comboBonuses?.[TIER_D_SOLO_HUMAN_ID] ?? 0
  const streakBonus = session.state.missionStreakBonusAward ?? 0
  const total = bonus + streakBonus
  if (total === 0) return null
  const kind = tierDComboKinds(session.state)[TIER_D_SOLO_HUMAN_ID]
  const label = kind === 'SUPER_COMBO' ? 'SUPER COMBO' : kind === 'COMBO' ? 'COMBO' : 'Mission streak'
  return `${label} +${total} pts`
}

// --- TRADE phase: หลังชนะดวล 1-2 เลือกซื้อไพ่ 1 ใบจากคู่ต่อสู้ที่เพิ่งแพ้ (G1/G2 ที่เปิดเผยแล้ว) ---
function TradeOverlay({ session, outcome, tradeSelection, tokens, onPickPlayerCard, onPickOpponentCard, onConfirm, onSkip }: {
  session: TierDDuelSession
  outcome: Extract<TierDDuelSettleOutcome, { kind: 'duel_won_swap' }>
  tradeSelection: { playerCard?: EngineCard; opponentCard?: EngineCard }
  tokens: number
  onPickPlayerCard: (card: EngineCard) => void
  onPickOpponentCard: (card: EngineCard) => void
  onConfirm: () => void
  onSkip: () => void
}) {
  const playerHand = session.state.dealtHands[TIER_D_SOLO_HUMAN_ID]
  const opponentCards = outcome.exchangeablePiles ? [...outcome.exchangeablePiles.pile1, ...outcome.exchangeablePiles.pile2] : []
  const canAfford = tokens >= outcome.exchangeFee
  const canConfirm = canAfford && !!tradeSelection.playerCard && !!tradeSelection.opponentCard
  return (
    <View>
      <Text style={styles.sectionTitle}>DUEL WON</Text>
      <Text style={styles.sectionHint}>
        Net {outcome.settlement.playerNet >= 0 ? '+' : ''}{outcome.settlement.playerNet} tokens · {seatLabel(session, outcome.opponentId)} is out.
      </Text>
      {opponentCards.length > 0 ? (
        <>
          <Text style={styles.tradeSectionLabel}>TRADE A CARD (fee {outcome.exchangeFee}){!canAfford ? ' - not enough tokens' : ''}</Text>
          <Text style={styles.tradeSubLabel}>Their revealed cards - pick one to take</Text>
          <TradeCardGrid cards={opponentCards} selected={tradeSelection.opponentCard} onPick={onPickOpponentCard} />
          <Text style={styles.tradeSubLabel}>Your hand - pick one to give up</Text>
          <TradeCardGrid cards={playerHand} selected={tradeSelection.playerCard} onPick={onPickPlayerCard} />
          <GameActionButton label={`CONFIRM TRADE (−${outcome.exchangeFee})`} onPress={onConfirm} accessibilityLabel="Confirm trade" style={styles.overlayButtonGap} disabled={!canConfirm} />
        </>
      ) : (
        <Text style={styles.sectionHint}>No cards available to trade this time.</Text>
      )}
      <GameActionButton label="SKIP - NEXT DUEL" variant="secondary" onPress={onSkip} accessibilityLabel="Skip trade and continue" style={styles.overlayButtonGap} />
    </View>
  )
}

function TradeCardGrid({ cards, selected, onPick }: { cards: EngineCard[]; selected?: EngineCard; onPick: (card: EngineCard) => void }) {
  return (
    <View style={styles.tradeGrid}>
      {cards.map((card, index) => {
        const isSelected = selected && cardCode(selected) === cardCode(card)
        return (
          <Pressable
            key={`${cardCode(card)}-${index}`}
            onPress={() => onPick(card)}
            style={[styles.tradeCardSlot, isSelected && styles.tradeCardSlotSelected]}
            accessibilityRole="button"
            accessibilityLabel={`Pick ${cardCode(card)}`}
          >
            <Image source={CARD_IMG[cardCode(card)]} resizeMode="contain" style={styles.tradeCardImage} />
          </Pressable>
        )
      })}
    </View>
  )
}

const styles = StyleSheet.create({
  table: { flex: 1 },
  analysisOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 20 },
  blockedWrap: { alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 24 },
  exitLink: { color: GOLD, fontWeight: '800', fontSize: 11, letterSpacing: 0.5 },
  infoLine: { color: TEXT_FAINT, fontSize: 11, textAlign: 'center', marginTop: -2, marginBottom: 2 },
  sectionHint: { color: TEXT_DIM, fontSize: 13, marginBottom: 8, lineHeight: 18, textAlign: 'center' },
  sectionTitle: { color: GOLD, fontSize: 18, fontWeight: '800', marginBottom: 10, textAlign: 'center' },

  duelQueueRow: { flexDirection: 'row', justifyContent: 'center', gap: 6, paddingHorizontal: 10, marginTop: 4 },
  duelQueuePill: { flex: 1, minWidth: 0, alignItems: 'center', gap: 2, paddingVertical: 4, borderRadius: 8, borderWidth: 1, borderColor: BORDER },
  duelQueuePillActive: { borderColor: GOLD },
  duelQueueText: { color: TEXT_DIM, fontSize: 9, fontWeight: '700' },
  duelQueueStatus: { color: TEXT_FAINT, fontSize: 8, fontWeight: '800' },
  duelQueueStatusWon: { color: GREEN_HI },

  // ตำแหน่งที่นั่ง AI แบบ absolute ตรงกับต้นแบบออนไลน์เดิม (เดี่ยว=กลางเสมอ เพราะ Duel โชว์คู่ต่อสู้
  // ทีละ 1 ตัว) — tableContent ต้องมี flex:1 + position:relative ให้ botSeat (absolute) อิงตำแหน่งได้
  tableContent: { flex: 1, position: 'relative', minHeight: 170 },
  mainArea: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  botSeat: { position: 'absolute', top: 2, alignItems: 'center', gap: 5, zIndex: 3 },
  botCenter: { alignSelf: 'center' },
  seatHud: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  seatHudText: { gap: 1, maxWidth: 105 },
  seatName: { color: TEXT, fontSize: 11, fontWeight: '800' },
  seatScoreLine: { color: GREEN_HI, fontSize: 10, fontWeight: '900' },
  playerHudRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, marginBottom: 2, flexWrap: 'wrap' },

  // มติลุงเยาะ 2026-12-05 แก้ไขรอบสอง: เลื่อนกองกลางลงอีก 20px (10→30) กันชิดมือ AI ที่ขยับสูงขึ้นมา
  // เพราะมี pileRow (กองสำรับ/กองทิ้ง) เพิ่มเข้ามาเหนือ PlayerHud แล้วพื้นที่ tableContent เหลือน้อยลง
  communityRow: { flexDirection: 'row', justifyContent: 'center', gap: 16, marginTop: 30 },
  communityPile: { alignItems: 'center' },
  communityLabel: { color: GOLD_ALT, fontSize: 10, fontWeight: '800', marginBottom: 3 },
  missionBadge: { color: GREEN_HI, fontSize: 8, fontWeight: '800', marginBottom: 3, maxWidth: 76, textAlign: 'center' },
  missionBadgeNegative: { color: RED },
  communityCardsRow: { flexDirection: 'row' },

  // อยู่แถวเดียวกับ SCORE ใน playerHudRow แล้ว (มติลุงเยาะ 2026-12-05) ไม่ใช่บรรทัดแยกด้านล่างเหมือนเดิม
  resultBanner: { color: TEXT, fontSize: 13, fontWeight: '700', flex: 1, flexShrink: 1 },
  missionResultBanner: { color: GOLD_ALT, fontSize: 12, fontWeight: '700', textAlign: 'center', marginTop: 2 },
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

  // VFX แจกไพ่/เก็บไพ่ (ดู DealIntroOverlay/PileRetireOverlay) — ไพ่ลอยเป็น absoluteFill ซ้อนบนโต๊ะทั้งหมด
  dealLayer: { ...StyleSheet.absoluteFill, zIndex: 65, elevation: 65 },
  // top/left ของการ์ดลอยจริงๆ set สดจาก anchor ที่ CardFlight ได้รับมา (ดู app/game/tier-d/duel.tsx's
  // CardFlight) — ที่เหลือใน style นี้แค่ position/ขนาดภาพเฉยๆ
  dealFlightCard: { position: 'absolute' },
  dealFlightImage: { width: 30, height: 42, borderRadius: 4 },
  // แถวกองไพ่สำรับ(ซ้าย)/กองทิ้ง(ขวา) ถาวรเหนือ PlayerHud (มติลุงเยาะ 2026-12-05 แก้ไขรอบสอง)
  pileRow: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 18, marginBottom: 4 },
  pileStack: { alignItems: 'center', width: 36 },
  pileStackCard: { width: 30, height: 42, borderRadius: 4, borderWidth: 1, borderColor: 'rgba(255,215,106,.6)' },
  pileStackImage: { width: 30, height: 42, borderRadius: 4 },
  pileStackCount: { marginTop: 2, color: GOLD_ALT, fontSize: 11, fontWeight: '800' },

  levelFailedBanner: { color: RED, fontSize: 17, fontWeight: '800', textAlign: 'center', marginBottom: 12 },
  overlayButtonGap: { marginTop: 8 },
  // หน้า Level Cleared เดิม (TierDSoloResult, มติลุงเยาะ 2026-12-05) — เต็มจอ ซ้อนบนทุกอย่างรวม VFX
  // แจกไพ่/เก็บไพ่กลับกอง (zIndex 65 เดียวกับ index.tsx) เพราะเป็นสถานะจบเกมจริง ไม่ต้องเห็นโต๊ะด้านหลังอีก
  levelResultLayer: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 80, elevation: 80, backgroundColor: 'rgba(7,21,13,.92)' },
  levelResultTopBar: { position: 'absolute', top: 0, left: 0, right: 0, paddingHorizontal: 16, zIndex: 2 },
  levelResultTopLinks: { flexDirection: 'row', justifyContent: 'space-between' },
  levelResultLink: { color: GOLD, fontWeight: '800', fontSize: 12, letterSpacing: 0.5, paddingVertical: 10, paddingHorizontal: 6 },
  levelResultMilestone: { textAlign: 'center', color: GREEN_HI, fontSize: 13, fontWeight: '800', marginTop: 4 },

  tradeSectionLabel: { color: GOLD_ALT, fontSize: 13, fontWeight: '800', textAlign: 'center', marginTop: 10, marginBottom: 2 },
  tradeSubLabel: { color: TEXT_DIM, fontSize: 11, fontWeight: '700', textAlign: 'center', marginTop: 8, marginBottom: 4 },
  tradeGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 6 },
  tradeCardSlot: { borderWidth: 1, borderColor: BORDER, borderRadius: 6, padding: 2 },
  tradeCardSlotSelected: { borderColor: GOLD, backgroundColor: 'rgba(255,215,106,.18)' },
  tradeCardImage: { width: 30, height: 42 },

  overlayBackdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,.72)', padding: 20 },
  overlayCard: { width: '100%', maxWidth: 420, backgroundColor: BG_ALT, borderRadius: 16, borderWidth: 2, borderColor: GOLD, padding: 20, maxHeight: '85%' },
})
