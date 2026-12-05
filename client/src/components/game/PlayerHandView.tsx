/**
 * PlayerHandView.tsx — โซนไพ่ในมือผู้เล่น (ไฟล์กลาง ใช้ได้ทุก Tier)
 * แสดง 3 กอง: Pile 1 (3 ใบ) / Pile 2 (3 ใบ) / Pile 3 (5 ใบ)
 *
 * 2 โหมดตาม VIP status:
 *   - Free (isVip=false): กรอบทองแถวเดียว ไพ่ overlap เหลื่อมกันเป็นแถวตรง
 *   - VIP  (isVip=true):  fan จริงแบบเกมไพ่จีน — pivot-rotation (translateY(R)→rotate→translateY(-R))
 *                         หมุนรอบจุดหมุนสมมติใต้กอง ไม่ใช่รอบจุดศูนย์กลางตัวเอง (ดู FanCard/VIP_PIVOT_R)
 *                         จัด 2 แถว: บน=Pile1+Pile2 (เว้นห่างกว่าเดิม), ล่าง=Pile3 ซ้อนทับแถวบน ~30%
 *                         ของความสูงพัด Pile3 + อยู่หน้า (เหมือนถือสำรับไพ่จริง — ดู VIP_ROW_OVERLAP_RATIO)
 *                         ใบที่เลือกเด้งขึ้น -12px ด้วย Reanimated v4
 *
 * The Sage Unicorn Studio Co., Ltd.
 */

import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import {
  GestureResponderEvent, Image, Pressable, StyleSheet, Text, useWindowDimensions, View,
} from 'react-native'
import Animated, {
  useAnimatedStyle, useSharedValue, withRepeat, withTiming,
} from 'react-native-reanimated'
import { CARD_BACK_IMG, CARD_IMG } from './cardAssets'
import { AnimatedCardFlip } from './AnimatedCardFlip'

// ── Types ──
export interface HandCardData { id: string; key: string }

export interface PlayerHandViewProps {
  // ไพ่ 3 กอง (Pile 1 / Pile 2 / Pile 3)
  piles: [HandCardData[], HandCardData[], HandCardData[]]
  // ไพ่ที่ถูกเลือกเพื่อสลับ (null = ยังไม่เลือก)
  selected: { pi: number; ci: number } | null
  onCardPress: (pi: number, ci: number) => void
  /** Optional launch-safe drag swap. Tap-to-swap remains available. */
  onCardDrop?: (from: { pi: number; ci: number }, to: { pi: number; ci: number }) => void
  isVip: boolean

  // ── Optional (เผื่อ mastermind/highNoble ใน Phase 3 — initiate ยังไม่ส่ง) ──
  // index กองที่จะแสดง (default [0,1,2]) — ใช้ซ่อน Pile1/2 หลัง Fog of War
  visiblePiles?: number[]
  // ไพ่หงายแทน interactive (per-pile) — ใช้ตอน reveal/showdown ของ Tier บน
  revealedCards?: Record<number, string[]>
  // map รูปไพ่ (default = CARD_IMG กลาง) — เผื่อ skin อื่นในอนาคต
  cardImages?: Record<string, any>

  // มติลุงเยาะ 2026-08-04: ขยายมุมกางพัดไพ่เฉพาะ VIP mode (default 1 = ไม่กระทบ Tier ที่ไม่ส่ง prop
  // นี้เลย — opt-in เหมือน pattern leftSlot ของ GameTopBar) ไม่แตะ Free mode/exposed calc
  handFanAngleScale?: number
  discardMarked?: { pi: number; ci: number } | null
  /** Early Tier D lesson: cards that currently form a winning shown-AI pile. */
  winningCardKeys?: string[][]

  // Rise deal-intro VFX (มติลุงเยาะ 2026-12-05): แทนที่จะลอยการ์ดแยก overlay ต่างหากตอนหงาย ให้ flip
  // การ์ดจริงที่ตำแหน่ง/ขนาดเดียวกับตอนเล่นจริงเลย — opt-in ล้วน (ไม่ส่ง = พฤติกรรมเดิมทุกประการทุก Tier)
  // รองรับแค่ Free mode (Rise ใช้ isVip={false} เสมอ) VIP ยังไม่มี caller ต้องการ
  revealState?: HandRevealState
}

// emptyPiles (มติลุงเยาะ 2026-12-05 — ก่อนแจกไพ่ต้องไม่มีไพ่โชว์เลยสักใบ ไม่ใช่แค่คว่ำ): กองที่อยู่ใน
// emptyPiles จะไม่ render อะไรเลยในช่องไพ่ (ไม่ใช่ card back) ต่างจาก hiddenPiles ที่ยัง render card back
export type HandRevealState = { hiddenPiles: number[]; flippingPile: number | null; emptyPiles?: number[] }

// เปิดให้ parent เรียก measureCards() ขอพิกัดจริงของไพ่ทุกใบในมือ (window coords ผ่าน measureInWindow)
// ใช้กับ VFX แจกไพ่/เก็บไพ่กลับกองของ Rise ที่ต้องรู้ตำแหน่งจริงเป๊ะ (ดู tier-d/index.tsx, duel.tsx)
export interface PlayerHandViewHandle {
  measureCards: () => Promise<{ position: CardPosition; x: number; y: number; width: number; height: number }[]>
}

// ── ค่าคงที่ layout ──
// Free mode (Phase 3.5 Step 1): เป้าหมาย 62×90 (เท่า .bak เดิม) — MIN_EXPOSED ลดจาก 28→22
// (เทสจริงพิสูจน์แล้วว่า VIP โผล่ ~17px ยังกดได้ ปลอดภัยที่จะลดพื้น Free ลงมา)
const FREE_CW = 62; const FREE_CH = 90
const FREE_HARD_MIN_CW = 54 // เพดานล่างสุดตอนจอแคบจริงๆ (ยอมย่อไพ่เป็นทางเลือกสุดท้าย)
const FREE_MIN_EXPOSED = 20 // ส่วนที่โผล่ให้กด ต้องกว้างอย่างน้อยเท่านี้ (touch target)
const FREE_MAX_EXPOSED = 38 // ลดระยะไพ่ซ้อนในมือผู้เล่นลง 2px
const MAX_EXPOSED = 40      // ส่วนที่โผล่ต่อใบสูงสุด — กันไพ่ห่างเวิ้งว้าง (ใช้ร่วมกัน)
// VIP mode: ค่าเดิมจาก Phase 2.1 แช่แข็งไว้ตรงนี้ (ห้ามแตะ — "ลงตัวแล้ว") แยกจาก Free เพื่อไม่ให้
// การขยายไพ่ Free ใน Step 1 กระทบพัด VIP โดยไม่ตั้งใจ (เดิมทั้งสองโหมดใช้ค่าตั้งต้นชุดเดียวกัน)
const VIP_CW = 54; const VIP_CH = 78
const VIP_HARD_MIN_CW = 46
const VIP_MIN_EXPOSED = 28
// Free mode: keep the new top row at the former Pile 1 Y position.
const FREE_TOP_ROW_Y = -20
const FREE_BOTTOM_ROW_Y_RATIO = 1.05
const SELECT_LIFT = 12     // ระยะเด้งขึ้นตอนเลือกไพ่ (VIP fan — คงที่เป็น px)
// Free mode: เด้งขึ้น ~10% ของความสูงไพ่ (มติลุงเยาะ 2026-12-05) แทนเลขตายตัว เพราะ cw/ch
// ของ Free mode ปรับตามความกว้างจอ/จำนวนไพ่ซ้อน (ดู computeLayout) เลขคงที่จะดูไม่สมส่วนตอนไพ่เล็ก/ใหญ่
const SELECT_LIFT_RATIO = 0.10
// VIP pivot-rotation: R = รัศมีจุดหมุนสมมติใต้กอง (px) ต่อจำนวนใบในกอง — R เล็ก = การ์ดใกล้ pivot มาก
// ขึ้น = เหลื่อมกันมากขึ้นที่มุมเท่าเดิม (ดูโค้งกว่า) ค่านี้ simulate bounding-box แล้วว่าพอดีกรอบ
// ที่จอ 360-768px ทั้งกรณีปกติ (3/3/5) และกรณี arrangement_2 ที่ pile อาจมี 4 ใบชั่วคราว
const VIP_PIVOT_R: Record<number, number> = { 3: 100, 4: 125, 5: 150 }
const VIP_TOP_PAD = SELECT_LIFT // เผื่อพื้นที่ด้านบนให้การ์ดที่เด้งขึ้นไม่โดนตัด (riseY จากหมุนเป็นบวกลงล่างเสมอ)
// VIP 2-row layout: แถวบน Pile1+Pile2 (เว้นห่างกว่าเดิมมาก เพราะ Pile3 ย้ายไปแถวล่างแล้ว เหลือที่ว่าง
// เยอะ — simulate แล้วพอเหลือ margin หลักร้อย px ทุกความกว้างจอที่เทส) แถวล่าง Pile3 ซ้อนทับแถวบน
// ~30% ของความสูงพัด Pile3 เอง + อยู่หน้า (zIndex สูงกว่า) เหมือนถือสำรับไพ่จริง
const VIP_TOP_ROW_GAP = 48
const VIP_ROW_OVERLAP_RATIO = 0.30
const PILE_GAP = 6         // ช่องไฟระหว่างกอง
const FRAME_H_PAD = 6      // paddingHorizontal ของกรอบทอง
const FRAME_W_RATIO = 0.98 // กรอบทองกว้าง 98% ของจอ

const AspectView = Animated.createAnimatedComponent(View)
const AnimatedPressable = Animated.createAnimatedComponent(Pressable)

type CardPosition = { pi: number; ci: number }
type CardRefRegistry = (position: CardPosition, ref: any | null) => void
type DropResolver = (from: CardPosition, pageX: number, pageY: number) => void
type DragPreview = (from: CardPosition, pageX: number, pageY: number) => void

function useCardDrag(enabled: boolean, from: CardPosition, onTap: () => void, beginDrag?: () => void, previewDrop?: DragPreview, resolveDrop?: DropResolver) {
  const x = useSharedValue(0)
  const y = useSharedValue(0)
  const dragging = useSharedValue(0)
  const start = useRef({ pageX: 0, pageY: 0 })
  const moved = useRef(false)
  const suppressPress = useRef(false)
  const reset = useCallback(() => {
    x.value = withTiming(0, { duration: 150 })
    y.value = withTiming(0, { duration: 150 })
    dragging.value = 0
  }, [dragging, x, y])
  const touchHandlers = useMemo(() => enabled ? {
    onTouchStart: (event: GestureResponderEvent) => {
      start.current = { pageX: event.nativeEvent.pageX, pageY: event.nativeEvent.pageY }
      moved.current = false
      suppressPress.current = false
      beginDrag?.()
    },
    onTouchMove: (event: GestureResponderEvent) => {
      const dx = event.nativeEvent.pageX - start.current.pageX
      const dy = event.nativeEvent.pageY - start.current.pageY
      if (Math.abs(dx) > 6 || Math.abs(dy) > 6) moved.current = true
      if (moved.current) {
        dragging.value = 1
        x.value = dx
        y.value = dy
        previewDrop?.(from, event.nativeEvent.pageX, event.nativeEvent.pageY)
      }
    },
    onTouchEnd: (event: GestureResponderEvent) => {
      if (moved.current) {
        suppressPress.current = true
        resolveDrop?.(from, event.nativeEvent.pageX, event.nativeEvent.pageY)
      }
      reset()
    },
    onTouchCancel: () => { previewDrop?.(from, Number.NaN, Number.NaN); reset() },
  } : {}, [beginDrag, dragging, enabled, from.ci, from.pi, previewDrop, reset, resolveDrop, x, y])
  const handlePress = useCallback(() => {
    if (suppressPress.current) { suppressPress.current = false; return }
    onTap()
  }, [onTap])
  return { x, y, dragging, touchHandlers, handlePress }
}

interface LayoutTarget { cw: number; ch: number; hardMinCw: number; minExposed: number; maxExposed: number }

// VIP pivot-rotation: geometry ของพัด 1 กอง (bounding box + R ที่ใช้จริง) — ใช้ร่วมกันทั้ง PileColumn
// (ตำแหน่งใบไพ่แต่ละใบ) และ PlayerHandView (คำนวณ overlap ของแถวล่างที่ทับแถวบน 2-row layout)
export function vipFanGeometry(n: number, cw: number, ch: number, angleScale = 1) {
  const maxAngle = (n >= 5 ? 16 : n >= 4 ? 12 : 8) * angleScale
  const R = VIP_PIVOT_R[n] ?? VIP_PIVOT_R[3]
  const maxAngleRad = (maxAngle * Math.PI) / 180
  const spreadX = R * Math.sin(maxAngleRad)       // ระยะห่างแนวนอนของใบขอบสุดจากศูนย์กลาง
  const riseY   = R * (1 - Math.cos(maxAngleRad)) // ระยะห่างแนวตั้งของใบขอบสุด (ลงล่างเสมอ)
  const containerW = Math.ceil(2 * spreadX + cw)
  const containerH = Math.ceil(ch + riseY + VIP_TOP_PAD)
  return { maxAngle, R, containerW, containerH }
}

/**
 * คำนวณ layout responsive จากความกว้างจอ (parameterize ด้วย target เพื่อแยก Free/VIP อิสระจากกัน)
 * ลำดับความสำคัญ (ตามกติกา): คงขนาดไพ่ไว้ก่อน เพิ่ม overlap (ลด exposed) ลงถึง minExposed
 * ถ้าจอแคบจนไม่พอแม้ overlap สุด ค่อยย่อขนาดไพ่เป็นทางเลือกสุดท้าย
 */
function computeLayout(screenW: number, pileSizes: number[], target: LayoutTarget) {
  const { cw: targetCw, ch: targetCh, hardMinCw, minExposed, maxExposed } = target
  const innerW   = screenW * FRAME_W_RATIO - FRAME_H_PAD * 2
  const gapsW    = Math.max(0, pileSizes.length - 1) * PILE_GAP
  const availW   = innerW - gapsW
  const nPiles   = pileSizes.length
  // จำนวนใบที่ซ้อน (ทุกใบยกเว้นใบแรกของแต่ละกอง)
  const overlapSlots = pileSizes.reduce((sum, n) => sum + Math.max(0, n - 1), 0)

  let cw = targetCw
  let ch = targetCh

  if (overlapSlots === 0) {
    return { cw, ch, exposed: cw }
  }

  // exposed ที่ "พอดีกรอบ" ถ้าใช้ไพ่ขนาดเต็ม (แบ่งพื้นที่การ์ดที่เหลือหลังหักใบแรกของทุกกอง)
  let exposed = (availW - nPiles * cw) / overlapSlots
  // clamp บน: ไม่เกิน maxExposed (กันไพ่ห่างเวิ้ง) และไม่เกินความกว้างไพ่
  exposed = Math.min(exposed, maxExposed, cw)

  if (exposed < minExposed) {
    // จอแคบ: ตรึง exposed ที่ขั้นต่ำ (touch target) แล้วย่อไพ่ให้พอดีเป็นทางเลือกสุดท้าย
    exposed = minExposed
    const fittedCw = (availW - overlapSlots * exposed) / nPiles
    cw = Math.max(hardMinCw, Math.min(targetCw, fittedCw))
    ch = Math.round(cw * (targetCh / targetCw))
  }

  // การันตีไม่ล้นกรอบ: ผลรวมความกว้างทุกกอง + gap ต้องไม่เกิน innerW
  // (exposed ถูกหักลงด้วย Math.min ข้างบนแล้ว จุดนี้เป็น assert กันพลาดขอบเคส)
  const totalW = nPiles * cw + overlapSlots * exposed + gapsW
  if (totalW > innerW && overlapSlots > 0) {
    exposed = Math.max(0, (availW - nPiles * cw) / overlapSlots)
  }

  return { cw, ch, exposed }
}

// ── ไพ่ 1 ใบในโหมด Free (แถวตรง overlap) ──
const FreeCard: React.FC<{
  code: string; first: boolean; selected: boolean; discardMarked: boolean; winning: boolean; onPress: () => void
  cw: number; ch: number; overlapML: number; zIndex: number
  images: Record<string, any>
  position: CardPosition; dragEnabled: boolean; dropTarget: boolean; registerCardRef: CardRefRegistry; beginDrag?: () => void; previewDrop?: DragPreview; resolveDrop?: DropResolver
  revealPhase?: 'empty' | 'hidden' | 'flipping'
}> = ({ code, first, selected, discardMarked, winning, onPress, cw, ch, overlapML, zIndex, images, position, dragEnabled, dropTarget, registerCardRef, beginDrag, previewDrop, resolveDrop, revealPhase }) => {
  const pulse = useSharedValue(1)
  useEffect(() => { pulse.value = winning ? withRepeat(withTiming(.42, { duration: 620 }), -1, true) : 1 }, [pulse, winning])
  const pulseStyle = useAnimatedStyle(() => ({ opacity: pulse.value }))
  const drag = useCardDrag(dragEnabled, position, onPress, beginDrag, previewDrop, resolveDrop)
  // เด้งขึ้นตอนถูกเลือก (เหมือน FanCard ของ VIP) — ต้องรวมเข้า transform เดียวกับ drag ที่นี่เลย ห้ามแยก
  // เป็น static style ชื่อ cardSel (ของเดิมทำแบบนั้นแต่ตายสนิท เพราะ dragStyle มาทีหลังใน style array แล้ว
  // transform ของ dragStyle (แม้ x/y = 0 เฉยๆ) ทับ transform ของ cardSel จนไม่เห็นผลเลยทุก Tier)
  const lift = useSharedValue(0)
  useEffect(() => { lift.value = withTiming(selected ? -Math.round(ch * SELECT_LIFT_RATIO) : 0, { duration: 140 }) }, [selected, ch, lift])
  const dragStyle = useAnimatedStyle(() => ({
    zIndex: drag.dragging.value ? 1000 : zIndex,
    elevation: drag.dragging.value ? 30 : 0,
    transform: [{ translateY: lift.value }, { translateX: drag.x.value }, { translateY: drag.y.value }],
  }))
  return (
  <AnimatedPressable
    ref={(ref: any) => registerCardRef(position, ref)}
    onPress={revealPhase ? undefined : drag.handlePress}
    {...(revealPhase ? {} : drag.touchHandlers)}
    style={[
      styles.card,
      { width: cw, height: ch },
      !first && { marginLeft: overlapML },
      selected && styles.cardSel,
      winning && styles.cardWin,
      { zIndex },
      dragStyle,
      // flipping ก็ต้องลบพื้นหลังครีม+กรอบทองของ styles.card ทิ้งเหมือน empty (มติลุงเยาะ 2026-12-05 —
      // บั๊ก: ไพ่มือตอนหงาย 180° มีพื้นหลังสีขาวเหลืออยู่ที่มุม/ระหว่างหมุน ต่างจากไพ่กองกลางที่ไม่มี wrapper
      // นี้เลย) AnimatedCardFlip มีพื้นหลัง/กรอบเป็นของตัวเองแล้วทั้งตอนคว่ำ(CARD_BACK_IMG)และหงาย(Card)
      (revealPhase === 'empty' || revealPhase === 'flipping') && styles.cardEmpty,
    ]}
  >
    {revealPhase === 'empty'
      ? null
      : revealPhase === 'hidden'
        ? <Image source={CARD_BACK_IMG} style={{ width: cw, height: ch }} resizeMode="cover" />
        : revealPhase === 'flipping'
          ? <AnimatedCardFlip cardKey={code} delay={position.ci * 90} width={cw} height={ch} />
          : images[code]
            ? <Image source={images[code]} style={{ width: cw, height: ch }} resizeMode="cover" />
            : <Text style={styles.fallbackTxt}>{code}</Text>}
    {!revealPhase && discardMarked && <View pointerEvents="none" style={styles.discardMark}><Text style={styles.discardMarkText}>×</Text></View>}
    {!revealPhase && winning && <Animated.View pointerEvents="none" style={[styles.cardWinGlow, pulseStyle]} />}
    {!revealPhase && dropTarget && <View pointerEvents="none" style={styles.dropTargetGlow} />}
  </AnimatedPressable>
)}

// ── ไพ่ 1 ใบในโหมด VIP (pivot-rotation fan + เด้งตอนเลือกด้วย Reanimated) ──
// ทุกใบวางที่ตำแหน่ง base เดียวกัน (left/top เท่ากันหมด, ผู้เรียกเป็นคนกึ่งกลางไว้แล้ว) แล้วปล่อยให้
// transform 3 ชั้น (translateY(R) → rotate → translateY(-R)) หมุนรอบจุดหมุนสมมติที่อยู่ R px ใต้ตัวการ์ด
// เป็นตัวกวาดแต่ละใบออกเป็นพัดจริง (แทน marginLeft คงที่ + rotate รอบจุดศูนย์กลางตัวเองแบบเดิม)
const FanCard: React.FC<{
  code: string; selected: boolean; discardMarked: boolean; winning: boolean; onPress: () => void
  cw: number; ch: number; zIndex: number
  angleDeg: number; R: number; left: number; top: number
  images: Record<string, any>
  position: CardPosition; dragEnabled: boolean; dropTarget: boolean; registerCardRef: CardRefRegistry; beginDrag?: () => void; previewDrop?: DragPreview; resolveDrop?: DropResolver
}> = ({ code, selected, discardMarked, winning, onPress, cw, ch, zIndex, angleDeg, R, left, top, images, position, dragEnabled, dropTarget, registerCardRef, beginDrag, previewDrop, resolveDrop }) => {
  const lift = useSharedValue(0)
  // เด้งขึ้นตอนถูกเลือก (Reanimated v4 — withTiming)
  useEffect(() => {
    lift.value = withTiming(selected ? -SELECT_LIFT : 0, { duration: 140 })
  }, [selected])
  const pulse = useSharedValue(1)
  useEffect(() => { pulse.value = winning ? withRepeat(withTiming(.42, { duration: 620 }), -1, true) : 1 }, [pulse, winning])
  const pulseStyle = useAnimatedStyle(() => ({ opacity: pulse.value }))
  const drag = useCardDrag(dragEnabled, position, onPress, beginDrag, previewDrop, resolveDrop)

  const aStyle = useAnimatedStyle(() => ({
    // RN typing เข้มกับ transform array ที่ปนหลาย key — cast ผ่าน (ค่าถูกต้องตอน runtime)
    // ลำดับ compose: translateY(-R) ทำงานก่อน (ย้ายไปอ้างอิงจุดหมุน) → rotate → translateY(R) ย้ายกลับ
    // → translateY(lift) ยกขึ้นตามแกนของตัวเอง "หลัง" หมุนแล้ว (ธรรมชาติของการ์ดที่เอียงอยู่แล้ว)
    transform: [
      { translateY: R },
      { rotate: `${angleDeg}deg` },
      { translateY: -R },
      { translateY: lift.value },
      { translateX: drag.x.value },
      { translateY: drag.y.value },
    ] as any,
    zIndex: drag.dragging.value ? 1000 : zIndex,
    elevation: drag.dragging.value ? 30 : 0,
  }))

  return (
    <AspectView
      style={[
        { position: 'absolute', left, top, zIndex },
        aStyle,
      ]}
    >
      <Pressable
        ref={(ref: any) => registerCardRef(position, ref)}
        onPress={drag.handlePress}
        {...drag.touchHandlers}
        style={[
          styles.card,
          { width: cw, height: ch },
          selected && styles.cardSelVip,
          winning && styles.cardWin,
        ]}
      >
        {images[code]
          ? <Image source={images[code]} style={{ width: cw, height: ch }} resizeMode="cover" />
          : <Text style={styles.fallbackTxt}>{code}</Text>}
        {discardMarked && <View pointerEvents="none" style={styles.discardMark}><Text style={styles.discardMarkText}>×</Text></View>}
        {winning && <Animated.View pointerEvents="none" style={[styles.cardWinGlow, pulseStyle]} />}
        {dropTarget && <View pointerEvents="none" style={styles.dropTargetGlow} />}
      </Pressable>
    </AspectView>
  )
}

// ── 1 กอง (Free หรือ VIP) ──
const PileColumn: React.FC<{
  cards: HandCardData[]; pi: number; isVip: boolean
  selected: { pi: number; ci: number } | null
  onCardPress: (pi: number, ci: number) => void
  cw: number; ch: number; exposed: number
  images: Record<string, any>
  fanAngleScale?: number
  discardMarked?: { pi: number; ci: number } | null
  winningCardKeys?: string[]
  dragEnabled: boolean; dropTarget: CardPosition | null; registerCardRef: CardRefRegistry; beginDrag?: () => void; previewDrop?: DragPreview; resolveDrop?: DropResolver
  revealPhase?: 'empty' | 'hidden' | 'flipping'
}> = ({ cards, pi, isVip, selected, onCardPress, cw, ch, exposed, images, fanAngleScale = 1, discardMarked, winningCardKeys = [], dragEnabled, dropTarget, registerCardRef, beginDrag, previewDrop, resolveDrop, revealPhase }) => {
  const n = cards.length
  const center = n > 1 ? (n - 1) / 2 : 0

  if (isVip) {
    // VIP pivot-rotation: ทุกใบวาง base เดียวกันกึ่งกลาง container แล้วปล่อยให้ transform ของ FanCard
    // กวาดออกเป็นพัดเอง — geometry (R/มุม/bounding box) มาจาก vipFanGeometry() ตัวเดียวกับที่
    // PlayerHandView ใช้คำนวณ overlap ของ 2-row layout ด้านล่าง กันเลขสองจุดขัดกัน
    const { maxAngle, R, containerW, containerH } = vipFanGeometry(n, cw, ch, fanAngleScale)
    const baseLeft = (containerW - cw) / 2
    const baseTop  = VIP_TOP_PAD

    return (
      <View style={styles.pileGroup}>
        <View style={{ width: containerW, height: containerH, position: 'relative' }}>
          {cards.map((card, ci) => {
            const isSel = selected?.pi === pi && selected?.ci === ci
            // t อยู่ช่วง -1..1 (ซ้ายสุด..ขวาสุด)
            const t = center === 0 ? 0 : (ci - center) / center
            const angleDeg = t * maxAngle
            return (
              <FanCard
                key={card.id}
                code={card.key}
                selected={isSel}
                discardMarked={discardMarked?.pi === pi && discardMarked?.ci === ci}
                winning={winningCardKeys.includes(card.key)}
                onPress={() => onCardPress(pi, ci)}
                cw={cw} ch={ch} zIndex={ci}
                angleDeg={angleDeg} R={R}
                left={baseLeft} top={baseTop}
                images={images}
                position={{ pi, ci }} dragEnabled={dragEnabled} dropTarget={dropTarget?.pi === pi && dropTarget?.ci === ci} registerCardRef={registerCardRef} beginDrag={beginDrag} previewDrop={previewDrop} resolveDrop={resolveDrop}
              />
            )
          })}
        </View>
      </View>
    )
  }

  // Free mode: overlap remains horizontal; row positioning is owned by PlayerHandView.
  const overlapML = -(cw - exposed) // marginLeft ติดลบ = ระยะซ้อน
  return (
    <View style={styles.pileGroup}>
      <View style={styles.cardRow}>
        {cards.map((card, ci) => {
          const isSel = selected?.pi === pi && selected?.ci === ci
          return (
            <FreeCard
              key={card.id}
              code={card.key}
              first={ci === 0}
              selected={isSel}
              discardMarked={discardMarked?.pi === pi && discardMarked?.ci === ci}
              winning={winningCardKeys.includes(card.key)}
              onPress={() => onCardPress(pi, ci)}
              cw={cw} ch={ch} overlapML={overlapML} zIndex={ci}
              images={images}
              position={{ pi, ci }} dragEnabled={dragEnabled} dropTarget={dropTarget?.pi === pi && dropTarget?.ci === ci} registerCardRef={registerCardRef} beginDrag={beginDrag} previewDrop={previewDrop} resolveDrop={resolveDrop}
              revealPhase={revealPhase}
            />
          )
        })}
      </View>
    </View>
  )
}

const PlayerHandView = forwardRef<PlayerHandViewHandle, PlayerHandViewProps>(({
  piles, selected, onCardPress, onCardDrop, isVip,
  visiblePiles = [0, 1, 2],
  revealedCards,
  cardImages = CARD_IMG,
  handFanAngleScale = 1,
  discardMarked = null,
  winningCardKeys,
  revealState,
}, forwardedRef) => {
  const { width: screenW } = useWindowDimensions()
  const [dropTarget, setDropTarget] = useState<CardPosition | null>(null)
  const cardRefs = useRef(new Map<string, { position: CardPosition; ref: any }>())
  const measuredCards = useRef<{ position: CardPosition; x: number; y: number; width: number; height: number }[]>([])
  const registerCardRef = useCallback<CardRefRegistry>((position, ref) => {
    const key = `${position.pi}:${position.ci}`
    if (ref) cardRefs.current.set(key, { position, ref })
    else cardRefs.current.delete(key)
  }, [])
  const measureCards = useCallback(() => {
    const candidates = [...cardRefs.current.values()]
    return Promise.all(candidates.map(entry => new Promise<{ position: CardPosition; x: number; y: number; width: number; height: number } | null>(resolve => {
      if (!entry.ref?.measureInWindow) { resolve(null); return }
      entry.ref.measureInWindow((x: number, y: number, width: number, height: number) => resolve({ position: entry.position, x, y, width, height }))
    }))).then(measured => measured.filter((item): item is NonNullable<typeof item> => Boolean(item)))
  }, [])
  const beginDrag = useCallback(() => {
    setDropTarget(null)
    void measureCards().then(measured => { measuredCards.current = measured })
  }, [measureCards])
  const targetAt = useCallback((from: CardPosition, pageX: number, pageY: number) => {
    const targets = measuredCards.current.filter(item => item.position.pi !== from.pi || item.position.ci !== from.ci)
        .filter(item => pageX >= item.x && pageX <= item.x + item.width && pageY >= item.y && pageY <= item.y + item.height)
    return targets.at(-1)?.position ?? null
  }, [])
  const previewDrop = useCallback<DragPreview>((from, pageX, pageY) => {
    const target = targetAt(from, pageX, pageY)
    setDropTarget(current => current?.pi === target?.pi && current?.ci === target?.ci ? current : target)
  }, [targetAt])
  const resolveDrop = useCallback<DropResolver>((from, pageX, pageY) => {
    const target = targetAt(from, pageX, pageY)
    setDropTarget(null)
    if (target) { onCardDrop?.(from, target); return }
    // A very fast drag can finish before native measurement callbacks return.
    void measureCards().then(measured => {
      measuredCards.current = measured
      const lateTarget = targetAt(from, pageX, pageY)
      if (lateTarget) onCardDrop?.(from, lateTarget)
    })
  }, [measureCards, onCardDrop, targetAt])
  useImperativeHandle(forwardedRef, () => ({ measureCards }), [measureCards])

  // กองที่จะแสดงจริง (รองรับ Fog of War ของ Tier บนใน Phase 3)
  const shown = [0, 1, 2].filter(i => visiblePiles.includes(i))

  // ถ้ามี revealedCards ให้ใช้แทนไพ่ interactive (ไพ่หงาย reveal)
  const resolvedPiles: HandCardData[][] = shown.map(i => {
    if (revealedCards && revealedCards[i]) {
      return revealedCards[i].map((k, ci) => ({ id: `rev-${i}-${ci}-${k}`, key: k }))
    }
    return piles[i] ?? []
  })

  const pileSizes = resolvedPiles.map(p => p.length)
  // Free/VIP คำนวณ layout แยกอิสระกันคนละชุดค่าคงที่ — กันการขยายไพ่ Free (Step 1) กระทบพัด VIP
  const layoutTarget: LayoutTarget = isVip
    ? { cw: VIP_CW, ch: VIP_CH, hardMinCw: VIP_HARD_MIN_CW, minExposed: VIP_MIN_EXPOSED, maxExposed: MAX_EXPOSED }
    : { cw: FREE_CW, ch: FREE_CH, hardMinCw: FREE_HARD_MIN_CW, minExposed: FREE_MIN_EXPOSED, maxExposed: FREE_MAX_EXPOSED }
  const paired = resolvedPiles.map((cards, idx) => ({ cards, pi: shown[idx] }))
  const layout = isVip
    ? computeLayout(screenW, pileSizes, layoutTarget)
    : (() => {
        // Free layout has two independent rows. Size against the widest row instead of pretending
        // all three piles share one line, otherwise responsive fitting shrinks the cards needlessly.
        const rowLayouts = [
          paired.filter(p => p.pi !== 2).map(p => p.cards.length),
          paired.filter(p => p.pi === 2).map(p => p.cards.length),
        ].filter(row => row.length > 0).map(row => computeLayout(screenW, row, layoutTarget))
        if (rowLayouts.length === 0) return computeLayout(screenW, [], layoutTarget)
        return {
          cw: Math.min(...rowLayouts.map(row => row.cw)),
          ch: Math.min(...rowLayouts.map(row => row.ch)),
          exposed: Math.min(...rowLayouts.map(row => row.exposed)),
        }
      })()
  const { cw, ch, exposed } = layout

  if (isVip) {
    // VIP 2-row layout: แถวบน = Pile1+Pile2 (pi!==2), แถวล่าง = Pile3 (pi===2) ซ้อนทับแถวบน ~30%
    // ของความสูงพัด Pile3 เอง + อยู่หน้า (zIndex สูงกว่า) — ใช้ pi (index จริง) ไม่ใช่ลำดับที่แสดง
    // เผื่อ Fog of War (visiblePiles) ซ่อนบางกองไป แถวที่ไม่มีกองเหลือจะไม่ render เลย
    const topPiles = paired.filter(p => p.pi !== 2)
    const bottomPiles = paired.filter(p => p.pi === 2)
    const bottomN = bottomPiles[0]?.cards.length ?? 0
    const overlapPx = bottomN > 0 ? Math.round(vipFanGeometry(bottomN, cw, ch, handFanAngleScale).containerH * VIP_ROW_OVERLAP_RATIO) : 0

    const renderPile = (p: { cards: HandCardData[]; pi: number }) => (
      <PileColumn
        key={p.pi}
        cards={p.cards}
        pi={p.pi}
        isVip
        selected={selected}
        onCardPress={onCardPress}
        cw={cw} ch={ch} exposed={exposed}
        images={cardImages}
        fanAngleScale={handFanAngleScale}
        discardMarked={discardMarked}
        winningCardKeys={winningCardKeys?.[p.pi]}
        dragEnabled={Boolean(onCardDrop)} dropTarget={dropTarget} registerCardRef={registerCardRef} beginDrag={beginDrag} previewDrop={previewDrop} resolveDrop={resolveDrop}
      />
    )

    return (
      <View style={styles.vipFrame}>
        {topPiles.length > 0 && (
          <View style={[styles.vipTopRow, { zIndex: 1 }]}>
            {topPiles.map(renderPile)}
          </View>
        )}
        {bottomPiles.length > 0 && (
          <View style={[styles.vipBottomRow, { marginTop: topPiles.length > 0 ? -overlapPx : 0, zIndex: 2 }]}>
            {bottomPiles.map(renderPile)}
          </View>
        )}
      </View>
    )
  }

  const topPiles = paired.filter(p => p.pi !== 2)
  const bottomPiles = paired.filter(p => p.pi === 2)
  const revealPhaseFor = (pi: number): 'empty' | 'hidden' | 'flipping' | undefined => {
    if (!revealState) return undefined
    if (revealState.flippingPile === pi) return 'flipping'
    if (revealState.emptyPiles?.includes(pi)) return 'empty'
    return revealState.hiddenPiles.includes(pi) ? 'hidden' : undefined
  }
  const renderFreePile = ({ cards, pi }: { cards: HandCardData[]; pi: number }) => (
        <PileColumn
          key={pi}
          cards={cards}
          pi={pi}
          isVip={false}
          selected={selected}
          onCardPress={onCardPress}
          cw={cw} ch={ch} exposed={exposed}
          images={cardImages}
          discardMarked={discardMarked}
          winningCardKeys={winningCardKeys?.[pi]}
          dragEnabled={Boolean(onCardDrop)} dropTarget={dropTarget} registerCardRef={registerCardRef} beginDrag={beginDrag} previewDrop={previewDrop} resolveDrop={resolveDrop}
          revealPhase={revealPhaseFor(pi)}
        />
  )

  return (
    <View style={styles.freeFrame}>
      {topPiles.length > 0 && (
        <View style={styles.freeTopRow}>{topPiles.map(renderFreePile)}</View>
      )}
      {bottomPiles.length > 0 && (
        <View style={[
          styles.freeBottomRow,
          { marginTop: topPiles.length > 0 ? -Math.round(ch * (1 - FREE_BOTTOM_ROW_Y_RATIO)) : 0 },
        ]}>
          {bottomPiles.map(renderFreePile)}
        </View>
      )}
    </View>
  )
})
PlayerHandView.displayName = 'PlayerHandView'

const styles = StyleSheet.create({
  // กรอบทองครอบ 3 กองแถวเดียว (ดีไซน์เดิม pilesContainerFrame)
  // Phase 3.5 Step 2: paddingVertical 8->14 ให้กรอบสูงขึ้น (ไพ่/พัด centered อัตโนมัติจาก
  // alignItems:'center' ด้านล่างอยู่แล้ว ไม่ต้องแก้เพิ่ม) — ระยะห่างกรอบ-ปุ่ม Auto Sort/Ready
  // เป็นคนละเรื่องกับ paddingVertical ตรงนี้ (ควบคุมโดย userArea.paddingBottom + actionBar.paddingTop
  // ในแต่ละไฟล์ Tier = 4+4 = 8px อยู่แล้ว ตรวจแล้วอยู่ในช่วง 8-12px ที่ต้องการพอดี ไม่ต้องแตะ)
  freeFrame: {
    flexDirection: 'column',
    alignItems: 'center',
    width: '98%',
    paddingVertical: 14,
    paddingHorizontal: FRAME_H_PAD,
    marginTop: 4,
    transform: [{ translateY: FREE_TOP_ROW_Y }],
  },
  freeTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: PILE_GAP },
  freeBottomRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  // VIP 2-row layout: กรอบเดียวกันแต่เป็น column ของ 2 แถว
  // แทนที่จะเรียงแถวเดียว — แถวล่าง (Pile3) ซ้อนทับแถวบนด้วย marginTop ติดลบ (คำนวณสดใน component)
  vipFrame: {
    flexDirection: 'column',
    alignItems: 'center',
    width: '98%',
    paddingVertical: 14,
    paddingHorizontal: FRAME_H_PAD,
    marginTop: 4,
  },
  vipTopRow:    { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: VIP_TOP_ROW_GAP },
  vipBottomRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  pileGroup: { flexDirection: 'column', alignItems: 'center' },
  cardRow: { flexDirection: 'row', alignItems: 'center' },
  card: {
    borderRadius: 4, backgroundColor: '#fdfaf3',
    borderWidth: 1, borderColor: 'rgba(201,168,76,.65)',
    alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
  },
  // revealPhase 'empty' (มติลุงเยาะ 2026-12-05 — ก่อนแจก/หลังเก็บไพ่กลับกองต้องไม่มีอะไรโชว์เลยสักใบ
  // ไม่ใช่แค่คว่ำ): ลบพื้นหลัง/กรอบของ styles.card ทิ้งด้วย ไม่งั้นเห็นกล่องครีม+กรอบทองเปล่าๆ ดูเหมือนมีไพ่อยู่
  cardEmpty: { backgroundColor: 'transparent', borderWidth: 0 },
  // transform เด้งขึ้นย้ายไปรวมกับ dragStyle ของ FreeCard แล้ว (ดูคอมเมนต์ที่ FreeCard) เหลือแค่กรอบตรงนี้
  cardSel:    { borderColor: '#6ec87a', borderWidth: 2 },
  cardSelVip: { borderColor: '#6ec87a', borderWidth: 2 }, // เด้งทำผ่าน Reanimated แทน transform static
  cardWin: { borderColor: '#FFF2A5', borderWidth: 2, shadowColor: '#FFD469', shadowOpacity: .9, shadowRadius: 9, elevation: 7 },
  cardWinGlow: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, borderWidth: 2, borderColor: '#FFF7C7', borderRadius: 4, backgroundColor: 'rgba(255,211,105,.17)' },
  dropTargetGlow: { ...StyleSheet.absoluteFill, borderWidth: 3, borderColor: '#7DE7FF', borderRadius: 4, backgroundColor: 'rgba(125,231,255,.22)', shadowColor: '#FFD76A', shadowOpacity: 1, shadowRadius: 10, elevation: 12 },
  discardMark: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(52,5,5,0.24)' },
  discardMarkText: { color: '#FF4D4D', fontSize: 42, lineHeight: 44, fontWeight: '900', textShadowColor: '#240000', textShadowRadius: 3 },
  fallbackTxt: { fontSize: 8 },
})

export default PlayerHandView
