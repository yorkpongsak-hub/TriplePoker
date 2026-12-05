/**
 * BossHandRow.tsx — ไพ่ของ Boss/AI แถวตรง (ไฟล์กลาง ใช้ได้ทุก Tier)
 * แสดง 3 กอง label "P1 / P2 / P3" เป็นแถวตรง (ไม่ทำพัด)
 *   - ปกติ (ยังไม่ showdown): ไพ่คว่ำ (card back) ทั้งหมด
 *   - ตอน showdown: ส่ง revealed มา จะหงายเป็นหน้าไพ่ (ใบที่ยังไม่รู้คงคว่ำ)
 * แทนที่ pattern AIPiles เดิมในไฟล์ Tier
 *
 * The Sage Unicorn Studio Co., Ltd.
 */

import React from 'react'
import { Image, StyleSheet, Text, View } from 'react-native'
import { CARD_IMG, CARD_BACK_IMG } from './cardAssets'

export interface BossHandRowProps {
  // ไพ่ที่รู้แล้ว เรียงต่อกัน p1(3) + p2(3) + p3(5) — ใบที่เป็น undefined/ไม่รู้ = คว่ำ
  revealed?: string[]
  // จำนวนไพ่แต่ละกอง (default 3/3/5)
  pileSizes?: [number, number, number]
  cardImages?: Record<string, any>
  cardBack?: any
  // ขนาดไพ่ (default 24×34 ตามดีไซน์ aiPilesFrame เดิม)
  cardW?: number
  cardH?: number
  overlap?: number
  /** Compact table layout for two AI seats: P1/P2 above, P3 below. */
  twoRows?: boolean
  /** Tier D already identifies its three groups by their table position. */
  showPileLabels?: boolean
  /** The outer hand frame can be hidden without changing individual card borders. */
  showFrame?: boolean
  // Rise deal/retire VFX (มติลุงเยาะ 2026-12-05): กอง pi (0-indexed) ที่อยู่ใน hiddenPiles จะไม่ render
  // ไพ่เลยสักใบ (ไม่ใช่คว่ำ) — opt-in ล้วน (ไม่ส่ง = พฤติกรรมเดิมทุกประการทุก Tier ที่ใช้ component นี้)
  hiddenPiles?: number[]
  // กอง pi (0-indexed) ที่เก็บกลับไปแล้ว — ไม่ render โหนดกองนั้นเลยทั้งก้อน (ต่างจาก hiddenPiles ที่ยัง
  // คงโหนดไว้แค่ไม่โชว์ไพ่) ให้กองที่เหลือขยับมากึ่งกลางแถวเองผ่าน flex ของ frame (มติลุงเยาะ 2026-12-05 —
  // Full System recenter) opt-in ล้วนเหมือนกัน
  omitPiles?: number[]
  // ให้ parent ขอพิกัดจริงของกอง pi (0-indexed) ทั้งกลุ่ม ใช้คำนวณปลายทาง/ต้นทางของไพ่ลอย VFX
  registerPileRef?: (pi: number, ref: any) => void
}

const BossHandRow: React.FC<BossHandRowProps> = ({
  revealed = [],
  pileSizes = [3, 3, 5],
  cardImages = CARD_IMG,
  cardBack = CARD_BACK_IMG,
  cardW = 24,
  cardH = 34,
  overlap = -16,
  twoRows = false,
  showPileLabels = true,
  showFrame = true,
  hiddenPiles = [],
  omitPiles = [],
  registerPileRef,
}) => {
  // offset เริ่มต้นของแต่ละกองใน array revealed แบบ flatten
  const startIdx = [0, pileSizes[0], pileSizes[0] + pileSizes[1]]

  const pile = (cnt:number, pi:number) => {
    if (omitPiles.includes(pi)) return null
    const hidden = hiddenPiles.includes(pi)
    return (
        <View key={pi} ref={(ref: any) => registerPileRef?.(pi, ref)} style={styles.pileGroup}>
          {showPileLabels ? <Text style={styles.pileLabel}>P{pi + 1}</Text> : null}
          <View style={styles.row}>
            {Array.from({ length: cnt }).map((_, ci) => {
              const code = revealed[startIdx[pi] + ci]
              const ml = ci === 0 ? 0 : overlap
              const faceUp = !!(code && cardImages[code])
              return (
                <View
                  key={`${pi}-${ci}-${code ?? 'back'}`}
                  style={[
                    styles.card,
                    { width: cardW, height: cardH, borderRadius: cardW * 0.14, marginLeft: ml },
                    hidden && styles.cardHidden,
                  ]}
                >
                  {!hidden && (
                    <Image
                      source={faceUp ? cardImages[code as string] : cardBack}
                      style={{ width: cardW, height: cardH }}
                      resizeMode="cover"
                    />
                  )}
                </View>
              )
            })}
          </View>
        </View>
    )
  }

  return (
    <View style={[styles.frame,twoRows&&styles.twoRowFrame,!showFrame&&styles.frameBorderHidden]}>
      {twoRows ? <><View style={styles.topRow}>{pile(pileSizes[0],0)}{pile(pileSizes[1],1)}</View><View style={styles.bottomRow}>{pile(pileSizes[2],2)}</View></> : pileSizes.map(pile)}
    </View>
  )
}

const styles = StyleSheet.create({
  // ดีไซน์เดิม aiPilesFrame
  frame: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 3,
    paddingHorizontal: 6,
    backgroundColor: 'rgba(0, 30, 15, 0.45)',
    borderWidth: 1.2,
    borderColor: '#c9a84c',
    borderRadius: 10,
  },
  // Override the normal one-row frame: topRow and bottomRow are vertical siblings.
  twoRowFrame: { flexDirection: 'column', gap: 3, paddingVertical: 3 },
  topRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'center', gap: 6 },
  bottomRow: { alignItems: 'center' },
  pileGroup: { alignItems: 'center' },
  pileLabel: { fontSize: 8, color: '#FFD76A', fontWeight: '800', marginBottom: 2 },
  row: { flexDirection: 'row' },
  card: {
    backgroundColor: '#091808',
    borderWidth: 1,
    borderColor: 'rgba(201,168,76,.5)',
    overflow: 'hidden',
  },
  frameBorderHidden: { borderWidth: 0, backgroundColor: 'transparent' },
  // hiddenPiles (ดู comment ที่ BossHandRowProps): ลบพื้นหลัง/กรอบของ styles.card ทิ้งด้วย ไม่งั้นเห็น
  // กล่องเขียวเข้ม+กรอบทองเปล่าๆ ดูเหมือนมีไพ่คว่ำอยู่แล้ว
  cardHidden: { backgroundColor: 'transparent', borderWidth: 0 },
})

export default BossHandRow
