// app/game/tier-d/stack.tsx
// หน้าจอเกม Stack จริง พอร์ต UI จาก second <script> ของ docs/reference/stack_prototype.html's game
// screen (renderGame/tapCard/winPile/...) engine บริสุทธิ์อยู่ที่ src/offline/puzzle/stackRuntime.ts
// ไฟล์นี้แค่ render + ต่อ event เข้า engine
//
// Chunk 5 (VFX/SFX): การชนะกองไม่ setSession ทันทีอีกแล้ว — playWinSequence() คุมจังหวะ landed→reveal→
// burst→(board explosion ถ้าจบด่าน)→commitWin()→(purge burst ถ้ามี)→applyPurge() เอง ตรงกับที่ต้นฉบับ
// ดีเลย์ renderGame()/mutate ไว้หลัง await wait() ทุกตัว (ดู comment ที่ stackRuntime.ts's commitWin)
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { InteractionManager, LayoutChangeEvent, Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { router, useLocalSearchParams } from 'expo-router'
import Animated, { Easing, runOnJS, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated'
import Card, { type Suit as UiSuit, type Value as UiValue } from '../../../src/components/game/Card'
import {
  isJoker, isFree, isCovTop, lockedB, isFaceDown, comm, ai, pileCards, rankName, getCachedLevel,
  tapCard, useJoker, undo, shuffleBoard, hint, usableExists, commitWin, applyPurge, UX, UY, dailyDateKey,
  type StackGameState, type StackAfterPlaceResult, type StackHintResult, type StackPendingWin,
} from '../../../src/offline/puzzle'
import { bestScoreWild } from '../../../src/offline/puzzle/scoring'
import type { StackCard } from '../../../src/offline/puzzle/cards'
import {
  startStackLevel, startStackLevelReplay, startDailyChallenge, completeStackLevel, completeDailyChallenge,
  failStackLevel, type StackLevelCompleteOutcome, type DailyChallengeCompleteOutcome,
} from '../../../src/offline/stackSoloLocalRuntime'
import { showDailyChallengeLeaderboard } from '../../../src/services/playGamesService'
import type { StackClearLevelResult } from '../../../src/offline/puzzle/stackRuntime'
import { adProvider } from '../../../src/ads/adProvider'
import { usePlayerStore } from '../../../src/offline/playerStore'
import { audio, AudioEvent } from '../../../src/audio'
import { getReduceMotion } from '../../../src/utils/reduceMotion'
import ComboCardBurst from '../../../src/components/vfx/ComboCardBurst'
import SoloLevelRewardSummary from '../../../src/components/game/SoloLevelRewardSummary'

// --- Theme (ตรงกับ WebsiteTheme_Spec_v1_0 + prototype's felt/caramel) ---
const BG = '#0F2418'
const PANEL = '#1C4830'
const GOLD = '#FFD76A'
const TEXT = '#F5F2E8'
const TEXT_DIM = '#C8C4B0'
const BORDER = '#2A4A34'
const RED = '#FF6B6B'
const GREEN_HI = '#8DFFB5'
const FELT = '#0E3B24'
const FELT_BORDER = '#C9893A'
const TILE_BASE = '#B8742F'
const COMM_BORDER = '#5B8DEF' // ไพ่ shared ใช้ขอบน้ำเงิน แยกจากไพ่บอร์ด/AI/ผู้เล่น (มติก่อน compaction)

const SUIT_MAP: Record<number, UiSuit> = { 0: 'spade', 1: 'heart', 2: 'diamond', 3: 'club' }
const VALUE_MAP: Record<number, UiValue> = {
  2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', 9: '9', 10: '10', 11: 'j', 12: 'q', 13: 'k', 14: 'a',
}

function JokerFace({ width, height }: { width: number; height: number }) {
  return (
    <View style={[styles.jokerFace, { width, height }]}>
      <Text style={[styles.jokerText, { fontSize: Math.max(7, width * 0.18) }]}>JOKER</Text>
    </View>
  )
}

function cardFace(card: StackCard, w: number, h: number, faceDown: boolean, borderColor?: string) {
  if (faceDown) return <Card variant="back" width={w} height={h} />
  if (isJoker(card)) return <JokerFace width={w} height={h} />
  return <Card variant="face" suit={SUIT_MAP[card.suit]} value={VALUE_MAP[card.rank]} width={w} height={h} style={borderColor ? { borderWidth: 2, borderColor } : undefined} />
}

type FlightRect = { x: number; y: number; w: number; h: number }
type CardFlightState = { card: StackCard; destSlot: number; from: FlightRect; to: FlightRect }

// VFX ไพ่ลอยจาก tile บนกระดานไปยัง slot ที่วางจริง (มติลุงเยาะ 2026-12-06 — เลือก Full System: วัดพิกัดจริง
// บนจอด้วย measureInWindow ทั้งต้นทาง/ปลายทาง ไม่ใช่สูตรคำนวณเอง เพราะกระดาน Stack มีเลเยอร์ (z) ซ้อนทแยงกัน
// คำนวณเองเสี่ยงเพี้ยน) — from/to เป็นพิกัด "สัมพัทธ์กับ root" แล้ว (หักลบ root's window origin ออกตั้งแต่
// ตอน trigger ดู triggerCardFlight) แอนิเมชันใช้ translate+scale ไม่ re-layout ทุกเฟรม (ตรงกับ pattern
// shakeStyle/burstStyle เดิมของไฟล์นี้) การ์ดที่ลอยเป็นหน้าไพ่จริง ไม่ใช่การ์ดคว่ำ เพราะต้นทาง/ปลายทางทั้งคู่
// เห็นหน้าไพ่จริงอยู่แล้ว ไม่ต้องจำลองจาง/ปรากฏแบบ deal VFX ของ duel.tsx
function CardFlightVFX({ flight, progress }: { flight: CardFlightState; progress: ReturnType<typeof useSharedValue<number>> }) {
  const style = useAnimatedStyle(() => {
    const t = progress.value
    const scale = flight.from.w > 0 ? 1 + (flight.to.w / flight.from.w - 1) * t : 1
    return {
      transform: [
        { translateX: (flight.to.x - flight.from.x) * t },
        { translateY: (flight.to.y - flight.from.y) * t },
        { scale },
      ],
    }
  }, [flight])
  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.cardFlightLayer, { left: flight.from.x, top: flight.from.y, width: flight.from.w, height: flight.from.h }, style]}
    >
      {cardFace(flight.card, flight.from.w, flight.from.h, false)}
    </Animated.View>
  )
}

// พอร์ตเทคนิค rise+fade ของ ArenaOverlays.tsx's PileRevealOverlay (Reanimated withTiming) มาใช้กับ
// banner บอกชื่อมือที่ชนะของ Stack — แสดงเฉพาะช่วง winVfx.phase==='reveal' เท่านั้น
function WinRevealBanner({ pending, aiScore }: { pending: StackPendingWin; aiScore: number }) {
  const riseY = useSharedValue(16)
  const opacity = useSharedValue(0)
  useEffect(() => {
    riseY.value = withTiming(0, { duration: 350, easing: Easing.out(Easing.quad) })
    opacity.value = withTiming(1, { duration: 350 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const animStyle = useAnimatedStyle(() => ({ opacity: opacity.value, transform: [{ translateY: riseY.value }] }))
  return (
    <View pointerEvents="none" style={styles.winBannerAnchor}>
      <Animated.View style={[styles.winBanner, animStyle]}>
        <Text style={styles.winBannerTitle}>{rankName(pending.ps)}</Text>
        <Text style={styles.winBannerSub}>beats {rankName(aiScore)}</Text>
        <Text style={styles.winBannerPts}>+{pending.result.points} pts</Text>
      </Animated.View>
    </View>
  )
}

function fmtTime(ms: number): string {
  const s = Math.floor(ms / 1000)
  return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0')
}

/** คำนวณสเกลบอร์ด (k) + ขนาดไพ่ของ AI/กองกลาง (cwAi/chAi) + ขนาดไพ่ของ slot ผู้เล่น (cwPlayer/chPlayer) ให้
 * พอดีพื้นที่ที่วัดได้จริงผ่าน onLayout ของแต่ละกล่อง — เป็นการพอร์ต "เจตนา" ของ fitBoard() ต้นฉบับ ไม่ใช่
 * สมการ DOM เป๊ะทุกตัว (scope cut ที่แจ้งไว้ก่อนเริ่ม Chunk 4) ใช้ RN layout จริงแทนการจำลอง document flow
 *
 * **มติลุงเยาะ 2026-12-05 (รอบที่สอง): แยกแถว AI/กองกลาง ออกจากแถว slot ผู้เล่นแล้ว** (ย้าย slot ผู้เล่นไปไว้
 * แทนตำแหน่ง TIME เดิม ดู render ด้านล่าง) — เดิมทั้ง 3 กลุ่ม (AI 3 ใบ+กองกลาง 2 ใบ+ผู้เล่น 5 ใบ = 7.2cw)
 * แย่งพื้นที่กันอยู่แถวเดียว พอแยกแถวแล้วแต่ละกลุ่มมีพื้นที่เป็นของตัวเองเต็มๆ จึงขยายสัดส่วนฐาน (45×60) ได้
 * มากขึ้นทั้งคู่ตามที่ขอ: AI/กองกลาง 0.75×→1.0× ส่วน slot ผู้เล่น (ไพ่ที่อ่านบ่อยสุด) ใหญ่กว่าอีกชั้นเป็น 1.15×
 *
 * capCwAi: AI(3 ใบ)+กองกลาง(2 ใบ) แถวเดียวกัน (ดู duelRow) overlap -0.4*cw ต่อใบถัดไปในกลุ่มเดียวกัน (เหลือ
 * เห็น 0.6*cw/ใบ): AI 3 ใบ=cw*(1+0.6*2)=2.2cw · กองกลาง 2 ใบ=cw*(1+0.6)=1.6cw รวม 3.8cw + gap 1 ช่อง
 * (styles.duelGroupGap.marginLeft=10) + padding กล่อง duel (styles.duel.padding=10, ซ้าย+ขวา=20)
 *
 * capCwPlayer: slot ผู้เล่น 5 ใบ ห่างกันเป็น gap จริงไม่ซ้อนทับกัน (มติลุงเยาะ 2026-12-05 รอบที่สี่ — เดิม
 * overlap แบบเดียวกับ AI/กองกลาง แต่ลุงเยาะขอให้ slot ผู้เล่นเห็นแยกชัดแต่ละใบ): 5*cw + 4 ช่องว่าง
 * (styles.playerRow.gap=6) + padding กล่อง playerBox (styles.playerBox.paddingHorizontal=10, ซ้าย+ขวา=20)
 *
 * groupK (อัตราส่วนความกว้างเพดาน 1.25) ใช้ร่วมกันทั้ง AI/กองกลาง/ผู้เล่น (คนละ cap แต่สูตรสเกลเดียวกัน
 * เหมือนเดิมก่อนแก้รอบนี้) ส่วน boardK **มติลุงเยาะ 2026-12-05 (รอบที่สาม): ลบเพดาน 1.6 ออกทั้งหมด** —
 * ลุงเยาะเทสจริงแล้วพบว่าหลาย layout (โดยเฉพาะ 100 เลเวลแรกที่ฐานไพ่ไม่กว้างมาก) ชน cap 1.6 ก่อนที่จะเต็ม
 * ความกว้างจอจริง ทำให้ไพ่ดูเล็กทั้งที่ยังมีที่ว่างด้านข้างเหลือ — ตอนนี้ k = ratioW ตรงๆ (เต็มความกว้างกล่อง
 * Stack เสมอ ไม่ว่า layout จะกว้างแค่ไหน) เหลือแค่ floor 0.3 กันบอร์ดเล็กเกินไปตอนพื้นที่แคบจริงๆ
 *
 * **บั๊กจริงที่เจอ 2026-12-05 (รอบที่สี่ — ลุงเยาะเทสแล้วยังเห็นที่ว่างด้านข้างเท่าเดิม ลบ cap 1.6 ไปแล้วไม่
 * ช่วย): onFeltLayout ผูกกับ `boardWrap` ซึ่งเป็น flex:1 sibling ของ `fbar` ใน `felt` (column flex) —
 * Yoga (RN layout engine) หักพื้นที่จริงของ fbar ออกจาก feltH ให้แล้วโดยอัตโนมัติก่อนส่งค่ามาถึงที่นี่ การ
 * บวก `+ FBAR_H + 24` ซ้ำเข้าไปอีกชั้นคือการหักพื้นที่ fbar สองรอบ (double-count) ทำให้ loop ปรับความสูง
 * บี้ k ลงมากกว่าที่ควรจะเป็นจริง — แล้วพอ fbar ขยายเป็น 2 แถว (โจ๊กเกอร์+SCORE/TIME+ไอคอน) จากมติรอบก่อน
 * ยิ่งบี้แรงขึ้นอีก (เพราะ feltH ที่วัดได้จริงเล็กลงจาก fbar ที่สูงขึ้น แต่ FBAR_H คงที่แก่ 64 ยังถูกบวกซ้ำ
 * เหมือนเดิม) — ลบการบวกซ้ำนี้ออก เหลือ margin เผื่อเล็กน้อยพอ ให้ loop เทียบกับ feltH ตรงๆ (ค่าที่วัดได้จริง
 * คือพื้นที่เหลือของบอร์ดแล้ว ไม่ต้องหัก fbar อีกรอบ) */
function computeFit(feltW: number, feltH: number, duelW: number, playerW: number, boardW: number, boardH: number) {
  if (!feltW || !feltH || !boardW || !boardH) return { k: 1, cwAi: 45, chAi: 60, cwPlayer: 51.75, chPlayer: 69 }
  const ratioW = (feltW - 16) / boardW
  const groupK = Math.max(0.3, Math.min(1.25, ratioW))
  const GROUP_GAP = 10

  const capCwAi = duelW > 0 ? Math.max(20, (duelW - 20 - GROUP_GAP) / 3.8) : 999
  const cwAi = Math.min(45 * 1.0 * groupK, capCwAi)
  const chAi = (cwAi * 60) / 45

  const PLAYER_GAP = 6
  const capCwPlayer = playerW > 0 ? Math.max(20, (playerW - 20 - PLAYER_GAP * 4) / 5) : 999
  const cwPlayer = Math.min(45 * 1.15 * groupK, capCwPlayer)
  const chPlayer = (cwPlayer * 60) / 45

  let k = Math.max(0.3, ratioW)
  for (let it = 0; it < 6; it++) {
    const totalH = boardH * k + 16 // feltH คือพื้นที่เหลือของบอร์ดเองแล้ว (Yoga หัก fbar ให้แล้ว) เหลือ margin เผื่อขอบเล็กน้อยพอ
    if (totalH <= feltH || k <= 0.3) break
    k = Math.max(0.3, k * (feltH / totalH))
  }
  return { k, cwAi, chAi, cwPlayer, chPlayer }
}

export default function TierDStack() {
  const insets = useSafeAreaInsets()
  // Chunk 7: มาจาก Level Map แตะด่านเก่า (replayLevel) = เล่นซ้ำ ไม่ขยับ frontier/streak/reward เลย
  // (ดู isReplay guard ใน stackSoloLocalRuntime.ts) ไม่มี param = เล่น frontier ปัจจุบันตามปกติ
  // Chunk 8: มาจาก Level Map's Daily Challenge box (daily=1) = เล่นด่าน seed วันนี้ ไม่มี frontier
  // ของตัวเองเลย (ไม่ต้องกับ replayLevel) — isSideMode รวม guard ของทั้ง replay และ daily เข้าด้วยกัน
  // (ทั้งคู่ต้องไม่แตะ frontier/streak/reward/interstitial และกลับ Level Map ตอนออกเหมือนกัน)
  //
  // isReplayMode เทียบ replayLevel กับ frontier จริงตอน mount (useState lazy init คำนวณครั้งเดียว) —
  // วิธีเดียวกับที่ completeStackLevel ของ runtime ใช้ตัดสิน isReplay เอง ไม่ใช่แค่เช็คว่ามี param
  // ส่งมาหรือไม่ กัน route ในอนาคตที่ส่ง replayLevel ตรงกับ frontier ปัจจุบันเป๊ะๆ ทำให้ UI โชว์ป้าย
  // Replay (ไม่แจกรางวัล) ทั้งที่ completeStackLevel จะตัดสินว่าไม่ใช่ replay จริงแล้วแจกรางวัลจริง
  const { replayLevel, daily } = useLocalSearchParams<{ replayLevel?: string; daily?: string }>()
  const isDailyMode = daily === '1'
  const [isReplayMode] = useState(() => {
    if (isDailyMode || typeof replayLevel !== 'string' || replayLevel.length === 0) return false
    const frontier = usePlayerStore.getState().profile?.tierDSolo.level ?? 1
    return Number(replayLevel) !== frontier
  })
  const isSideMode = isReplayMode || isDailyMode
  const [session, setSession] = useState<StackGameState>(() => (
    isDailyMode ? startDailyChallenge() : isReplayMode ? startStackLevelReplay(Number(replayLevel)) : startStackLevel()
  ))
  const [phase, setPhase] = useState<'playing' | 'cleared' | 'failed'>('playing')
  const [failReason, setFailReason] = useState('')
  // union เดียว (ไม่ใช่ 2 state slot แยก) เพราะ isDailyMode เป็นค่าคงที่ตลอดชีวิต session นี้ —
  // ได้ผล 'level' กับ 'daily' พร้อมกันไม่มีทาง (impossible state ที่ type system กันไว้แล้ว)
  const [clearedResult, setClearedResult] = useState<
    | { kind: 'level'; cleared: StackClearLevelResult; outcome: StackLevelCompleteOutcome }
    | { kind: 'daily'; cleared: StackClearLevelResult; outcome: DailyChallengeCompleteOutcome }
    | null
  >(null)
  const [toastMsg, setToastMsg] = useState<string | null>(null)
  const [assistBusy, setAssistBusy] = useState(false)
  const [hintTile, setHintTile] = useState<number | null>(null)
  const [hintSlot, setHintSlot] = useState(false)
  const [, setTick] = useState(0)
  const [feltSize, setFeltSize] = useState({ w: 0, h: 0 })
  const [duelWidth, setDuelWidth] = useState(0)
  const [playerWidth, setPlayerWidth] = useState(0)
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Chunk 5: จังหวะชนะกอง — landed(โชว์ไพ่ที่ลง)→reveal(banner+SFX)→burst(pulse ไพ่ที่ชนะ) ก่อน commitWin()
  const [winVfx, setWinVfx] = useState<{ phase: 'landed' | 'reveal' | 'burst'; pending: StackPendingWin } | null>(null)
  const [purgeBurstIds, setPurgeBurstIds] = useState<number[]>([])
  const [boardBurstActive, setBoardBurstActive] = useState(false)
  // Reduce Motion เป็น per-player local preference (ไม่ใช่ OS API) — pattern เดียวกับ 4 Tier ออนไลน์
  const reduceMotionRef = useRef(false)
  useEffect(() => { getReduceMotion().then(v => { reduceMotionRef.current = v }) }, [])
  const wait = (ms: number) => new Promise<void>(r => setTimeout(r, reduceMotionRef.current ? Math.min(ms, 150) : ms))
  const inputLocked = winVfx !== null || session.busy || session.done

  const burstPulse = useSharedValue(1)
  useEffect(() => {
    burstPulse.value = winVfx?.phase === 'burst'
      ? withRepeat(withSequence(withTiming(1.12, { duration: 180 }), withTiming(0.92, { duration: 180 })), -1, true)
      : withTiming(1, { duration: 120 })
  }, [winVfx?.phase, burstPulse])
  const burstStyle = useAnimatedStyle(() => ({ transform: [{ scale: burstPulse.value }] }))

  const purgePulse = useSharedValue(1)
  useEffect(() => {
    purgePulse.value = purgeBurstIds.length
      ? withRepeat(withSequence(withTiming(1.15, { duration: 160 }), withTiming(0.85, { duration: 160 })), -1, true)
      : withTiming(1, { duration: 100 })
  }, [purgeBurstIds.length, purgePulse])
  const purgeStyle = useAnimatedStyle(() => ({ transform: [{ scale: purgePulse.value }], opacity: purgeBurstIds.length ? 0.55 : 1 }))

  // แตะไพ่ที่เลือกไม่ได้ (บัง/ขนาบ 2 ข้าง/Deck B ล็อก/ไพ่ซ้ำ/มือเต็ม) — สั่นซ้ายขวาเบาๆ บอกผู้เล่นว่าแตะไม่ติด
  // (มติลุงเยาะ 2026-12-05) ข้าม animation ถ้าเปิด Reduce Motion ไว้ (เคลียร์ shakeTile เองหลังเวลาเท่ากัน)
  const [shakeTile, setShakeTile] = useState<number | null>(null)
  const shakeX = useSharedValue(0)
  const shakeStyle = useAnimatedStyle(() => ({ transform: [{ translateX: shakeX.value }] }))
  const SHAKE_DURATION_MS = 220
  const triggerShake = (i: number) => {
    setShakeTile(i)
    if (!reduceMotionRef.current) {
      shakeX.value = withSequence(
        withTiming(-6, { duration: 40 }), withTiming(6, { duration: 40 }), withTiming(-5, { duration: 40 }),
        withTiming(5, { duration: 40 }), withTiming(0, { duration: 40 })
      )
    }
    setTimeout(() => setShakeTile(null), SHAKE_DURATION_MS)
  }

  // ไพ่ลอยจากกล่อง Stack ไป slot ที่วาง (มติลุงเยาะ 2026-12-06 — Full System วัดพิกัดจริง) — rootRef ใช้แปลง
  // พิกัด window ของ tile/slot ให้เป็นพิกัด "สัมพัทธ์กับ root" (เพราะ overlay การ์ดลอยเรนเดอร์เป็นลูกตรงของ
  // root ไม่ใช่ลูกของ felt/playerBox ที่มี transform/padding ของตัวเอง) tileRefs เก็บตาม index บนกระดาน (i)
  // ส่วน slotRefs เก็บตาม index ใน playerRow (0-4) — ถ้า ref ไหนวัดไม่ได้ (unmount ไปแล้ว/มือถือรุ่นแปลก)
  // ข้าม VFX เงียบๆ ไม่บล็อกเกม (เกมเดินต่อปกติจาก handleAfter อยู่แล้วไม่ว่า VFX จะเล่นได้หรือไม่)
  const rootRef = useRef<any>(null)
  const tileRefs = useRef<Map<number, any>>(new Map())
  const slotRefs = useRef<Array<any | null>>([null, null, null, null, null])
  const [cardFlight, setCardFlight] = useState<CardFlightState | null>(null)
  const flightProgress = useSharedValue(0)
  const CARD_FLIGHT_MS = 300
  const triggerCardFlight = (tileIndex: number, destSlot: number, card: StackCard) => {
    const tileNode = tileRefs.current.get(tileIndex)
    const slotNode = slotRefs.current[destSlot]
    const rootNode = rootRef.current
    if (!tileNode || !slotNode || !rootNode || reduceMotionRef.current) return
    rootNode.measureInWindow((rootX: number, rootY: number) => {
      tileNode.measureInWindow((fx: number, fy: number, fw: number, fh: number) => {
        slotNode.measureInWindow((tx: number, ty: number, tw: number, th: number) => {
          flightProgress.value = 0
          setCardFlight({
            card, destSlot,
            from: { x: fx - rootX, y: fy - rootY, w: fw, h: fh },
            to: { x: tx - rootX, y: ty - rootY, w: tw, h: th },
          })
          flightProgress.value = withTiming(1, { duration: CARD_FLIGHT_MS, easing: Easing.out(Easing.quad) }, finished => {
            if (finished) runOnJS(setCardFlight)(null)
          })
        })
      })
    })
  }

  useEffect(() => {
    if (phase !== 'playing') return
    const id = setInterval(() => setTick(t => t + 1), 1000)
    return () => clearInterval(id)
  }, [phase])

  const playerSalt = usePlayerStore(s => s.profile?.stackSolo.playerSalt ?? '')
  useEffect(() => {
    if (phase !== 'cleared' || isDailyMode) return // Daily ไม่มี "ด่านถัดไป" ให้ prefetch
    const handle = InteractionManager.runAfterInteractions(() => {
      try { getCachedLevel(session.level + 1, playerSalt) } catch { /* เผื่อ level เกินขอบ — ไม่ critical */ }
    })
    return () => handle.cancel()
  }, [phase, session.level, playerSalt, isDailyMode])

  const todayKey = useMemo(() => dailyDateKey(), [])

  const showToast = (msg: string) => {
    setToastMsg(msg)
    if (toastTimer.current) clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToastMsg(null), 1600)
  }

  // Chunk 7/8: replay/daily มาจาก Level Map ต้องกลับไป Level Map ไม่ใช่ mode-select
  const handleExit = () => router.replace(isSideMode ? '/game/tier-d/level-map' : '/game/tier-d/mode-select')

  // Chunk 6: natural break ระหว่างจบด่านกับไปต่อ (เล่นด่านใหม่/ออก) — เรียกครั้งเดียวต่อครั้งที่
  // interstitialDue (threshold ไม่บ่อย) ไม่บล็อก flow ต่อแม้โฆษณาโหลดไม่ขึ้น (fail-open) ตารางเดียว
  // กับ Rise (shouldShowSoloInterstitial) เพราะแชร์ level counter เดียวกัน
  const showInterstitialIfDue = async () => {
    if (clearedResult?.kind !== 'level' || !clearedResult.outcome.interstitialDue) return
    const result = await adProvider.showInterstitial()
    if (result.shown) usePlayerStore.getState().markInterstitialShown()
  }
  const handleClearedExit = async () => { await showInterstitialIfDue(); handleExit() }

  // ต้นฉบับโชว์ไพ่ใบสุดท้าย (5 ใบแล้วยังแพ้) ค้างสั้นๆก่อนเด้ง overlay — เคสกระดานตันไม่มีดีเลย์นี้
  // (checkStuck() เดิมเรียก fail() ทันที) ตัดสินจาก pile.length ก่อน mutate เท่านั้น
  const playFailSequence = async (reason: string) => {
    const showLandedHand = session.pile.length === 5
    session.done = true
    // Chunk 7/8: failStackLevel เทียบ session.level กับ frontier จริงเองเป็น gate เดียว (ไม่ตรงกัน
    // ทั้งตอน replay ด่านเก่าและ Daily Challenge's level=0 sentinel) เรียกตรงๆ ได้ทุกครั้งไม่ต้องเช็ค
    // isSideMode ซ้ำที่นี่เอง — ดูคอมเมนต์หัวฟังก์ชันที่ stackSoloLocalRuntime.ts
    failStackLevel(session.level)
    setSession({ ...session })
    if (showLandedHand) await wait(900)
    audio.play(AudioEvent.GAME_OVER_TRY_AGAIN)
    setFailReason(reason)
    setPhase('failed')
  }

  const playWinSequence = async (pending: StackPendingWin) => {
    setWinVfx({ phase: 'landed', pending })
    setSession({ ...session }) // โชว์ไพ่ใบสุดท้ายที่ลงกองเต็มก่อน (เหมือนต้นฉบับ renderGame(true))
    await wait(450)
    setWinVfx({ phase: 'reveal', pending })
    audio.play(AudioEvent.PILE_WIN)
    await wait(1100)
    setWinVfx({ phase: 'burst', pending })
    await wait(750)

    // กองสุดท้ายของเซ็ตสุดท้าย — ไพ่ที่เหลือทั้งบอร์ดระเบิด (เฉพาะโมเมนต์นี้ ไม่ใช่ปลดจริง)
    if (pending.isLastPileOfLevel) {
      setBoardBurstActive(true)
      audio.play(AudioEvent.MATCH_WIN)
      await wait(1100)
      setBoardBurstActive(false)
    }

    const commit = commitWin(session, pending.result)
    setWinVfx(null)
    setSession({ ...session }) // โชว์กองถัดไป — ไพ่ purge (ถ้ามี) ยังค้างบน board เพราะ on[i] ยังไม่ถูกปลด

    if (commit.pendingPurgeIds.length) {
      setPurgeBurstIds(commit.pendingPurgeIds)
      audio.play(AudioEvent.TOKEN_REWARD)
      showToast(`${commit.pendingPurgeIds.length} duplicate card${commit.pendingPurgeIds.length > 1 ? 's' : ''} removed`)
      await wait(900 + commit.pendingPurgeIds.length * 40)
      applyPurge(session, commit.pendingPurgeIds)
      setPurgeBurstIds([])
      setSession({ ...session })
    } else if (commit.setMessage) {
      showToast(commit.setMessage)
    }

    if (commit.levelCleared) {
      if (isDailyMode) {
        const outcome = completeDailyChallenge(session, commit.levelCleared)
        setClearedResult({ kind: 'daily', cleared: commit.levelCleared, outcome })
      } else {
        const outcome = completeStackLevel(session, commit.levelCleared)
        setClearedResult({ kind: 'level', cleared: commit.levelCleared, outcome })
      }
      setPhase('cleared')
    }
  }

  const handleAfter = (after: StackAfterPlaceResult) => {
    setHintTile(null); setHintSlot(false)
    if (after.kind === 'failed') { void playFailSequence(after.reason); return }
    if (after.kind === 'pending_win') { void playWinSequence(after.pending); return }
    setSession({ ...session })
  }

  const handleTapCard = (i: number) => {
    if (phase !== 'playing' || inputLocked) return
    // ต้องอ่าน card/destSlot ไว้ก่อนเรียก tapCard (mutate session.pile/session.on ตรงๆ) — tile index i
    // ที่แตะคือ slot ที่ card ไปแทนที่ (session.pile.length ก่อน push คือ index ที่จะไปลงจริง)
    const card = session.board[i]
    const destSlot = session.pile.length
    const result = tapCard(session, i)
    switch (result.kind) {
      case 'ignored': triggerShake(i); return
      case 'peeked': setSession({ ...session }); return
      case 'blocked': triggerShake(i); if (result.bothSides) showToast('Blocked on both sides'); return
      case 'locked': triggerShake(i); showToast('Deck B unlocks at Set 3'); return
      case 'duplicate': triggerShake(i); showToast('Duplicate card'); return
      case 'joker_banked': showToast('Joker saved to the slot'); handleAfter(result.after); return
      // ต้องวัดพิกัด tile ก่อน handleAfter's setSession (ซึ่งจะ re-render แล้วเอา tile นี้ออกเพราะ on[i]=0)
      case 'played': triggerCardFlight(i, destSlot, card); handleAfter(result.after); return
    }
  }

  const handleUseJoker = () => {
    if (phase !== 'playing' || inputLocked) return
    const result = useJoker(session)
    if (result.kind === 'ignored') return
    if (result.kind === 'already_has_joker') { showToast('One Joker per pile'); return }
    handleAfter(result.after)
  }

  const runAssist = async (action: () => void | Promise<void>) => {
    if (phase !== 'playing' || inputLocked || assistBusy) return
    setAssistBusy(true)
    const ad = await adProvider.showRewarded('STACK_ASSIST')
    if (!ad.earned) { setAssistBusy(false); showToast('Ad unavailable'); return }
    await action()
    setAssistBusy(false)
  }

  const handleUndo = () => runAssist(() => { undo(session); setSession({ ...session }) })
  const handleShuffle = () => runAssist(async () => {
    shuffleBoard(session)
    if (!usableExists(session)) { await playFailSequence('No playable cards left.'); return }
    showToast('Board shuffled')
    setSession({ ...session })
  })
  const handleHint = () => runAssist(() => {
    const result: StackHintResult = hint(session)
    setSession({ ...session })
    if (result.kind === 'none') { showToast('No winning line from here. Try Undo or Shuffle.'); return }
    if (result.kind === 'play_joker') { setHintSlot(true); showToast('Play your Joker'); return }
    setHintTile(result.index)
    if (result.partial) showToast('Hint for this pile only')
  })

  const handleRetrySameMode = async () => {
    await showInterstitialIfDue()
    setPhase('playing')
    setFailReason('')
    setClearedResult(null)
    setHintTile(null); setHintSlot(false)
    // Chunk 7/8: replay/daily ต้องเล่นด่านเดิมซ้ำ ไม่ใช่ไปอ่าน frontier ใหม่จาก store
    setSession(isDailyMode ? startDailyChallenge() : isReplayMode ? startStackLevelReplay(session.level) : startStackLevel())
  }

  const a = ai(session)
  const cm = comm(session)
  const pc = pileCards(session)
  const myScore = pc.length >= 3 ? rankName(bestScoreWild([...pc, ...cm])) : null
  const bestScoreForLevel = usePlayerStore(s => (
    isDailyMode ? s.profile?.stackSolo.dailyBest[todayKey]?.score ?? 0 : s.profile?.stackSolo.levels[session.level]?.bestScore ?? 0
  ))
  const fit = useMemo(
    () => computeFit(feltSize.w, feltSize.h, duelWidth, playerWidth, session.bwPx, session.bhPx),
    [feltSize, duelWidth, playerWidth, session.bwPx, session.bhPx]
  )

  const onFeltLayout = (e: LayoutChangeEvent) => setFeltSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })
  const onDuelLayout = (e: LayoutChangeEvent) => setDuelWidth(e.nativeEvent.layout.width)
  const onPlayerLayout = (e: LayoutChangeEvent) => setPlayerWidth(e.nativeEvent.layout.width)

  const setGroups: boolean[][] = []
  for (let s = 0; s < session.sets; s++) {
    const row: boolean[] = []
    for (let p = 0; p < 3; p++) {
      const k = s * 3 + p
      row.push(k < session.s * 3 + session.p ? true : false)
    }
    setGroups.push(row)
  }

  return (
    <View ref={rootRef} style={[styles.root, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 8 }]}>
      <View style={styles.top}>
        <Pressable accessibilityRole="button" accessibilityLabel={isSideMode ? 'Back to level map' : 'Back to mode select'} onPress={handleExit} style={styles.backBtn}>
          <Text style={styles.backBtnText}>‹</Text>
        </Pressable>
        <View style={styles.ttlBox}>
          <Text style={styles.ttlB}>TRIPLEPOKER: STACK</Text>
          <Text style={styles.ttlSub}>
            {isDailyMode ? 'Daily Challenge' : `Level ${session.level}${isReplayMode ? ' (Replay)' : ''}`} · Set {session.s + 1} of {session.sets}
          </Text>
          <View style={styles.dotsRow}>
            {setGroups.map((row, s) => (
              <View key={s} style={styles.dotGrp}>
                {row.map((won, p) => {
                  const cur = s === session.s && p === session.p
                  return <View key={p} style={[styles.dot, won && styles.dotWon, cur && styles.dotCur]} />
                })}
              </View>
            ))}
          </View>
        </View>
        <View style={{ width: 36 }} />
      </View>

      {/* มติลุงเยาะ 2026-12-05 รอบที่สอง: ย้าย slot วางไพ่ผู้เล่นมาแทนตำแหน่งกล่อง stats (เดิมโชว์
          SCORE/TIME/BEST) ตรงนี้ — SCORE/TIME ย้ายลงไปรวมแถวกับไอคอนด้านล่างกล่อง Stack แล้ว (ดู fbar) */}
      <View style={styles.playerBox} onLayout={onPlayerLayout}>
        <View style={styles.playerHdr}>
          <View>
            <Text style={styles.lab2}>YOU · {pc.length}/3–5</Text>
            {myScore
              ? <Text style={[styles.rk, { color: GREEN_HI }]}>{myScore}</Text>
              : <Text style={styles.rkWait}>Add {3 - pc.length} more</Text>}
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={styles.statLab}>BEST</Text>
            <Text style={styles.statBig}>{bestScoreForLevel}</Text>
          </View>
        </View>
        <View style={styles.playerRow}>
          {Array.from({ length: 5 }).map((_, k) => {
            const played = session.pile[k]
            // ไพ่ที่ "มาถึง" slot นี้ด้วย CardFlightVFX อยู่ตอนนี้ยังไม่โชว์ตัวจริง (ซ้อนกับไพ่ลอยพอดี —
            // ซ่อนไว้จนกว่า flight จบแล้ว cardFlight เคลียร์เป็น null ดู triggerCardFlight ด้านบน)
            const arriving = cardFlight?.destSlot === k
            if (played && !arriving) {
              return (
                <Animated.View key={k} ref={(ref: any) => { slotRefs.current[k] = ref }} style={winVfx?.phase === 'burst' && burstStyle}>
                  {cardFace(played.c, fit.cwPlayer, fit.chPlayer, false)}
                </Animated.View>
              )
            }
            return <View key={k} ref={(ref: any) => { slotRefs.current[k] = ref }} style={[styles.emptySlot, { width: fit.cwPlayer, height: fit.chPlayer }, k < 3 && styles.emptySlotNeed]} />
          })}
        </View>
      </View>

      <View style={styles.duel} onLayout={onDuelLayout}>
        {/* label + hand ranking อยู่แถวเดียวกัน (มติลุงเยาะ 2026-12-05 รอบที่ห้า) — เดิมซ้อน 2 บรรทัด
            กินความสูงเกินจำเป็น ลดเหลือ 1 บรรทัดให้ duelRow ด้านล่างขยับขึ้น เพิ่มพื้นที่กล่อง Stack ได้อีก */}
        <View style={styles.duelHdr}>
          <Text style={styles.lab2}>AI · PILE {session.p + 1}</Text>
          <Text style={[styles.rk, { color: RED }]}>{rankName(a.score)}</Text>
        </View>
        {/* AI/กองกลาง อยู่แถวเดียวกัน ตรงกลาง ขยายใหญ่ขึ้น (มติลุงเยาะ 2026-12-05 รอบที่สอง — slot
            ผู้เล่นย้ายขึ้นไปแทนตำแหน่ง TIME เดิมแล้ว ดู playerBox ด้านบน ไม่อยู่แถวนี้ร่วมด้วยอีกต่อไป) */}
        <View style={styles.duelRow}>
          <View style={styles.duelGroup}>
            {a.cards.map((c, k) => <View key={k} style={{ marginLeft: k === 0 ? 0 : -fit.cwAi * 0.4 }}>{cardFace(c, fit.cwAi, fit.chAi, false)}</View>)}
          </View>
          <View style={[styles.duelGroup, styles.duelGroupGap]}>
            {cm.map((c, k) => <View key={k} style={{ marginLeft: k === 0 ? 0 : -fit.cwAi * 0.4 }}>{cardFace(c, fit.cwAi, fit.chAi, false, COMM_BORDER)}</View>)}
          </View>
        </View>
      </View>

      <View style={styles.felt}>
        {/* ลุงเยาะเทสจริงแล้วขอย้าย Hand Ranking ตอนหงายไพ่มาไว้บริเวณว่างเหนือกองไพ่ในกล่อง stack
            (เดิมลอยอยู่กลางกล่อง slot ด้านบน ทับแถวไพ่ AI/กองกลาง/ผู้เล่นที่ตอนนี้แน่นขึ้นมากแล้ว) */}
        {winVfx?.phase === 'reveal' && <WinRevealBanner pending={winVfx.pending} aiScore={a.score} />}
        <View style={styles.boardWrap} onLayout={onFeltLayout}>
          <View style={{ width: session.bwPx * fit.k, height: session.bhPx * fit.k }}>
            {session.lv.slots.map((sl, i) => {
              if (!session.on[i]) return null
              const card = session.board[i]
              const free = isFree(session, i)
              const locked = lockedB(session, i)
              const faceDown = isFaceDown(session, i)
              const covered = !free && !faceDown
              const w = 45 * fit.k, h = 60 * fit.k
              // มติลุงเยาะ 2026-12-04: ไพ่ชั้นเดียวกัน (z เท่ากัน) ต้องชนขอบพอดีเท่านั้น ไม่ทับกัน — ใช้
              // ตำแหน่งที่บีบช่องว่างแล้ว (slotsCompact ดู comment ที่ compactAxis ใน stackRuntime.ts)
              // แทน sl.x/sl.y ดิบ ปิดช่องว่างที่บาง layout (เช่น Split Plateau) มีโดยตั้งใจในข้อมูลดิบ
              // ไพ่ต่างชั้นยังเยื้องทแยงซ้อนกันได้ตามปกติ (-sl.z*3/-sl.z*5) ไม่เปลี่ยน
              const cp = session.slotsCompact[i]
              const left = (cp.x * UX + 6 - sl.z * 3) * fit.k
              const top = (cp.y * UY + 10 - sl.z * 5) * fit.k
              return (
                <Pressable
                  key={i}
                  ref={ref => { if (ref) tileRefs.current.set(i, ref); else tileRefs.current.delete(i) }}
                  accessibilityRole="button"
                  accessibilityLabel={faceDown ? 'Face-down card, tap to peek' : locked ? 'Deck B card, unlocks at Set 3' : free ? 'Free card' : isCovTop(session, i) ? 'Covered card' : 'Blocked card'}
                  onPress={() => handleTapCard(i)}
                  style={[
                    styles.tile,
                    { left, top, width: w, height: h, zIndex: sl.z + 1 },
                    free && styles.tileFree,
                    covered && styles.tileCovered,
                    hintTile === i && styles.tileHinted,
                  ]}
                >
                  <Animated.View style={[{ width: w * 0.86, height: h * 0.86, borderRadius: 6, overflow: 'hidden', opacity: locked && !faceDown ? 0.45 : 1 }, purgeBurstIds.includes(i) && purgeStyle, shakeTile === i && shakeStyle]}>
                    {cardFace(card, w * 0.86, h * 0.86, faceDown)}
                  </Animated.View>
                  {locked && !faceDown && <Text style={[styles.lockGlyph, { right: w * 0.08 }]}>🔒</Text>}
                </Pressable>
              )
            })}
          </View>
        </View>

        <View style={styles.fbar}>
          {/* โจ๊กเกอร์ย้ายขึ้นมาแถวบนของไอคอน (มติลุงเยาะ 2026-12-05 รอบที่สอง) */}
          <View style={styles.jslots}>
            {[0, 1].map(k => (
              k < session.slot
                ? <Pressable key={k} accessibilityRole="button" accessibilityLabel="Play Joker on this pile" onPress={handleUseJoker} style={[styles.jslot, hintSlot && styles.tileHinted]}>
                    <JokerFace width={40} height={56} />
                  </Pressable>
                : <View key={k} style={[styles.jslot, styles.jslotEmpty]} />
            ))}
          </View>
          {/* SCORE/TIME ย้ายมารวมแถวกับไอคอนด้านล่างกล่อง Stack แล้ว (มติลุงเยาะ 2026-12-05 รอบที่สอง —
              เดิมอยู่ใน stats ด้านบนสุด ตำแหน่งนั้นตอนนี้เป็น slot ผู้เล่นแล้ว ดู playerBox) */}
          <View style={styles.fbarBottomRow}>
            <View style={styles.miniStats}>
              <View>
                <Text style={styles.statLab}>SCORE</Text>
                <Text style={[styles.statBig, { color: GOLD }]}>{session.score}</Text>
              </View>
              <View>
                <Text style={styles.statLab}>TIME</Text>
                <Text style={styles.statBig}>{fmtTime(Date.now() - session.t0)}</Text>
              </View>
            </View>
            <View style={styles.icons}>
              <Pressable accessibilityRole="button" accessibilityLabel="Undo (ad)" disabled={!session.hist.length || assistBusy || inputLocked} onPress={handleUndo} style={[styles.icb, (!session.hist.length || assistBusy || inputLocked) && styles.icbDisabled]}>
                <Text style={styles.icbText}>↺</Text><Text style={styles.icbAd}>AD</Text>
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel="Hint (ad)" disabled={assistBusy || inputLocked} onPress={handleHint} style={[styles.icb, (assistBusy || inputLocked) && styles.icbDisabled]}>
                <Text style={styles.icbText}>💡</Text><Text style={styles.icbAd}>AD</Text>
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel="Shuffle (ad)" disabled={assistBusy || inputLocked} onPress={handleShuffle} style={[styles.icb, (assistBusy || inputLocked) && styles.icbDisabled]}>
                <Text style={styles.icbText}>⤨</Text><Text style={styles.icbAd}>AD</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </View>

      {toastMsg && (
        <View style={styles.toast}><Text style={styles.toastText}>{toastMsg}</Text></View>
      )}

      {boardBurstActive && <ComboCardBurst eventKey={`stack-level-${session.level}-clear`} kind="YOU_WIN" />}

      {cardFlight && <CardFlightVFX flight={cardFlight} progress={flightProgress} />}

      {phase === 'cleared' && clearedResult?.kind === 'daily' && (
        <View style={styles.overlay}>
          <View style={styles.overlayCard}>
            <Text style={styles.overlayTitle}>DAILY CHALLENGE CLEARED!</Text>
            <Text style={styles.overlayLine}>SCORE {clearedResult.cleared.score} · TIME {fmtTime(clearedResult.cleared.elapsedMs)}</Text>
            {clearedResult.outcome.isNewBest && (
              <Text style={styles.milestoneLine}>New best for today!</Text>
            )}
            <Pressable accessibilityRole="button" accessibilityLabel="Play again" onPress={handleRetrySameMode} style={styles.primaryButton}>
              <Text style={styles.primaryButtonText}>PLAY AGAIN</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="View leaderboard" onPress={() => void showDailyChallengeLeaderboard()} style={styles.secondaryButton}>
              <Text style={styles.secondaryButtonText}>VIEW LEADERBOARD</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Back to map" onPress={handleExit} style={styles.secondaryButton}>
              <Text style={styles.secondaryButtonText}>BACK TO MAP</Text>
            </Pressable>
          </View>
        </View>
      )}

      {phase === 'cleared' && clearedResult?.kind === 'level' && (
        <View style={styles.overlay}>
          <View style={styles.overlayCard}>
            <Text style={styles.overlayTitle}>LEVEL CLEARED!</Text>
            <Text style={styles.overlayStars}>{'★'.repeat(clearedResult.cleared.stars)}{'☆'.repeat(3 - clearedResult.cleared.stars)}</Text>
            <Text style={styles.overlayLine}>SCORE {clearedResult.cleared.score} · TIME {fmtTime(clearedResult.cleared.elapsedMs)}</Text>
            <SoloLevelRewardSummary
              rewardedItems={clearedResult.outcome.rewardedItems}
              milestoneTokensGranted={clearedResult.outcome.milestoneTokensGranted}
              styles={{ rewardBox: styles.rewardBox, rewardTitle: styles.rewardTitle, rewardLine: styles.rewardLine, milestoneLine: styles.milestoneLine }}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={clearedResult.outcome.isReplay ? `Retry level ${session.level}` : `Play Level ${session.level + 1}`}
              onPress={handleRetrySameMode}
              style={styles.primaryButton}
            >
              <Text style={styles.primaryButtonText}>{clearedResult.outcome.isReplay ? `RETRY LEVEL ${session.level}` : `PLAY LEVEL ${session.level + 1}`}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={clearedResult.outcome.isReplay ? 'Back to map' : 'Save and exit'} onPress={handleClearedExit} style={styles.secondaryButton}>
              <Text style={styles.secondaryButtonText}>{clearedResult.outcome.isReplay ? 'BACK TO MAP' : 'SAVE & EXIT'}</Text>
            </Pressable>
          </View>
        </View>
      )}

      {phase === 'failed' && (
        <View style={styles.overlay}>
          <View style={styles.overlayCard}>
            <Text style={styles.overlayTitleFail}>LEVEL FAILED</Text>
            <Text style={styles.overlayLine}>{failReason}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel={isSideMode ? 'Back to map' : 'Continue'} onPress={handleExit} style={styles.primaryButton}>
              <Text style={styles.primaryButtonText}>{isSideMode ? 'BACK TO MAP' : 'CONTINUE'}</Text>
            </Pressable>
          </View>
        </View>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: BG },
  top: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, paddingBottom: 4, gap: 6 },
  backBtn: { width: 36, height: 36, borderRadius: 10, borderWidth: 1, borderColor: BORDER, backgroundColor: PANEL, alignItems: 'center', justifyContent: 'center' },
  backBtnText: { color: TEXT, fontSize: 20, fontWeight: '800' },
  ttlBox: { flex: 1, alignItems: 'center' },
  ttlB: { color: GOLD, fontSize: 15, fontWeight: '800', letterSpacing: 1 },
  ttlSub: { color: TEXT_DIM, fontSize: 11 },
  dotsRow: { flexDirection: 'row', gap: 4, marginTop: 3, flexWrap: 'wrap', justifyContent: 'center' },
  dotGrp: { flexDirection: 'row', gap: 2, padding: 3, borderRadius: 6, backgroundColor: BG },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: BORDER },
  dotWon: { backgroundColor: GREEN_HI },
  dotCur: { backgroundColor: GOLD },
  // playerBox แทนที่ตำแหน่งกล่อง stats (SCORE/TIME/BEST) เดิม — ย้าย slot วางไพ่ผู้เล่นมาไว้ตรงนี้แทน
  // (มติลุงเยาะ 2026-12-05 รอบที่สอง) คงสไตล์กล่องพาเนลเดิม (PANEL/BORDER) ไว้ ส่วน SCORE/TIME ย้ายลงไป
  // รวมแถวกับไอคอนด้านล่างกล่อง Stack แล้ว (ดู miniStats/fbarBottomRow)
  playerBox: { marginHorizontal: 10, marginBottom: 6, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 12, backgroundColor: PANEL, borderWidth: 1, borderColor: BORDER, gap: 6 },
  playerHdr: { flexDirection: 'row', justifyContent: 'space-between' },
  // ห่างกันเป็น gap จริง ไม่ซ้อนทับกันแบบ AI/กองกลาง (มติลุงเยาะ 2026-12-05 รอบที่สี่)
  playerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', minHeight: 10, gap: 6 },
  statLab: { color: TEXT_DIM, fontSize: 9, fontWeight: '700', letterSpacing: 1 },
  statBig: { color: TEXT, fontSize: 16, fontWeight: '800' },
  // ลุงเยาะขอกล่อง slot ด้านบนเป็นแถบสีดำยาวเกือบเต็มความกว้างจอ (เทียบรูปอ้างอิง) — margin แคบลง + พื้นหลังเข้มขึ้นจาก PANEL (เขียว) เป็นดำเกือบมิด
  duel: { marginHorizontal: 4, padding: 10, borderRadius: 14, backgroundColor: '#0B0B0B', borderWidth: 1, borderColor: '#262626', gap: 6 },
  duelHdr: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  lab2: { color: TEXT_DIM, fontSize: 9, fontWeight: '700', letterSpacing: 1 },
  rk: { fontSize: 13, fontWeight: '800' },
  rkWait: { color: TEXT_DIM, fontSize: 11, fontWeight: '600' },
  // ตรงกลาง (มติลุงเยาะ 2026-12-05 รอบที่สอง) — เดิม duelGroupMe (flex:1) ดันกลุ่มอื่นไปทางซ้ายอัตโนมัติ
  // พอย้าย slot ผู้เล่นออกจากแถวนี้ไปแล้วเลยต้องสั่ง center ตรงๆ แทน
  duelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', minHeight: 10 },
  duelGroup: { flexDirection: 'row', alignItems: 'center' },
  duelGroupGap: { marginLeft: 10 },
  winBannerAnchor: { position: 'absolute', left: 0, right: 0, top: 6, alignItems: 'center', zIndex: 20 },
  winBanner: { backgroundColor: 'rgba(10,26,16,0.94)', borderWidth: 1, borderColor: GOLD, borderRadius: 14, paddingVertical: 10, paddingHorizontal: 18, alignItems: 'center', gap: 2 },
  winBannerTitle: { color: GOLD, fontSize: 16, fontWeight: '800', letterSpacing: 0.5 },
  winBannerSub: { color: TEXT_DIM, fontSize: 11 },
  winBannerPts: { color: GREEN_HI, fontSize: 13, fontWeight: '800', marginTop: 2 },
  felt: { flex: 1, marginHorizontal: 10, marginTop: 6, marginBottom: 4, borderRadius: 16, borderWidth: 2, borderColor: FELT_BORDER, backgroundColor: FELT, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', paddingVertical: 8 },
  boardWrap: { width: '100%', flex: 1, alignItems: 'center', justifyContent: 'center' },
  tile: {
    position: 'absolute', backgroundColor: TILE_BASE, borderRadius: 8, alignItems: 'center', justifyContent: 'center',
    // มิติแบบเดียวกับ .t ใน stack_prototype.html (box-shadow: inset -2px -3px 0 #8A521D, 0 3px 6px #04110A) —
    // RN ไม่มี inset shadow จริง จึงจำลองขอบเข้มล่าง/ขวาด้วย border แทน ส่วน drop shadow ใช้ elevation (Android)
    borderBottomWidth: 2, borderRightWidth: 2, borderBottomColor: '#8A521D', borderRightColor: '#8A521D',
    shadowColor: '#04110A', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.6, shadowRadius: 4, elevation: 4,
  },
  tileFree: { borderWidth: 2, borderColor: GOLD },
  tileCovered: { opacity: 0.62 },
  tileHinted: { borderWidth: 2, borderColor: GREEN_HI },
  lockGlyph: { position: 'absolute', bottom: 3, fontSize: 10 },
  jokerFace: { backgroundColor: '#2A1333', borderRadius: 6, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#7B3FA0' },
  jokerText: { color: '#D9A8FF', fontWeight: '800', letterSpacing: 1 },
  emptySlot: { borderWidth: 2, borderColor: BORDER, borderStyle: 'dashed', borderRadius: 6 },
  emptySlotNeed: { borderColor: GREEN_HI },
  // แยกเป็น 2 แถว (มติลุงเยาะ 2026-12-05 รอบที่สอง): โจ๊กเกอร์อยู่แถวบน, SCORE/TIME+ไอคอนอยู่แถวล่างแถวเดียวกัน
  fbar: { width: '100%', paddingHorizontal: 4, marginTop: 8, gap: 8 },
  jslots: { flexDirection: 'row', gap: 6, justifyContent: 'center' },
  jslot: { width: 40, height: 56, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  jslotEmpty: { borderWidth: 2, borderColor: 'rgba(201,137,58,0.6)', borderStyle: 'dashed' },
  fbarBottomRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  miniStats: { flexDirection: 'row', gap: 16 },
  icons: { flexDirection: 'row', gap: 8 },
  icb: { width: 46, height: 42, borderRadius: 12, borderWidth: 1, borderColor: BORDER, backgroundColor: '#1C4830', alignItems: 'center', justifyContent: 'center' },
  icbDisabled: { opacity: 0.4 },
  icbText: { color: TEXT, fontSize: 18 },
  icbAd: { position: 'absolute', right: -4, top: -5, fontSize: 8, fontWeight: '800', color: '#0F2418', backgroundColor: GOLD, borderRadius: 5, paddingHorizontal: 3 },
  toast: { position: 'absolute', left: '50%', bottom: 90, transform: [{ translateX: -90 }], backgroundColor: '#0A1A10', borderWidth: 1, borderColor: GOLD, borderRadius: 10, paddingVertical: 8, paddingHorizontal: 14, minWidth: 180, alignItems: 'center' },
  // top/left ของ CardFlightVFX set สดจาก from.x/from.y ที่วัด measureInWindow มาแล้ว (ดู render ด้านบน) —
  // ที่เหลือในสไตล์นี้แค่ position/ไม่กินแตะ (zIndex สูงกว่าทุกอย่างในหน้า ยกเว้น overlay จบเกม)
  cardFlightLayer: { position: 'absolute', zIndex: 150, elevation: 20 },
  toastText: { color: TEXT, fontSize: 13 },
  overlay: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: 'rgba(6,18,11,0.9)', alignItems: 'center', justifyContent: 'center', padding: 20 },
  overlayCard: { width: '100%', maxWidth: 360, backgroundColor: PANEL, borderWidth: 1, borderColor: FELT_BORDER, borderRadius: 18, padding: 22, alignItems: 'center', gap: 8 },
  overlayTitle: { color: GOLD, fontSize: 22, fontWeight: '800', letterSpacing: 1 },
  overlayTitleFail: { color: RED, fontSize: 22, fontWeight: '800', letterSpacing: 1 },
  overlayStars: { color: GOLD, fontSize: 26, letterSpacing: 4 },
  overlayLine: { color: TEXT_DIM, fontSize: 13, textAlign: 'center' },
  rewardBox: { width: '100%', backgroundColor: BG, borderRadius: 10, padding: 10, gap: 2 },
  rewardTitle: { color: GOLD, fontSize: 12, fontWeight: '700' },
  rewardLine: { color: TEXT, fontSize: 12 },
  milestoneLine: { color: GREEN_HI, fontSize: 13, fontWeight: '700' },
  primaryButton: { width: '100%', backgroundColor: GOLD, borderRadius: 12, paddingVertical: 14, alignItems: 'center', marginTop: 6 },
  primaryButtonText: { color: BG, fontSize: 15, fontWeight: '800', letterSpacing: 0.5 },
  secondaryButton: { width: '100%', borderRadius: 12, paddingVertical: 14, alignItems: 'center', marginTop: 4, borderWidth: 1, borderColor: BORDER },
  secondaryButtonText: { color: TEXT_DIM, fontSize: 14, fontWeight: '700' },
})
