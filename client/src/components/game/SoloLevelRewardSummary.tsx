// SoloLevelRewardSummary.tsx
// สรุป item/milestone token ที่ได้ตอนเคลียร์ level ของ Tier D solo — Rise (app/game/tier-d/index.tsx's
// LevelCompleteView) และ Stack (app/game/tier-d/stack.tsx) ใช้ร่วมกัน เพราะทั้งคู่แจกรางวัลตรรกะ
// เดียวกันทุกอย่าง (มติ Chunk 4) ต่างกันแค่สีสัน/ระยะห่าง จึงรับ styles เป็น prop จากผู้เรียกเอง
// แทนการ hardcode พาเลตต์ตายตัวไว้ที่นี่ — แก้ pluralization/label format ครั้งเดียวมีผลทั้งสอง Tier
import React from 'react'
import { StyleProp, Text, TextStyle, View, ViewStyle } from 'react-native'

export type SoloLevelRewardSummaryStyles = {
  rewardBox: StyleProp<ViewStyle>
  rewardTitle: StyleProp<TextStyle>
  rewardLine: StyleProp<TextStyle>
  milestoneLine: StyleProp<TextStyle>
}

export default function SoloLevelRewardSummary({
  rewardedItems, milestoneTokensGranted, styles,
}: {
  rewardedItems: { item: string; quantity: number }[]
  milestoneTokensGranted: number
  styles: SoloLevelRewardSummaryStyles
}) {
  return (
    <>
      {rewardedItems.length > 0 && (
        <View style={styles.rewardBox}>
          <Text style={styles.rewardTitle}>Items earned</Text>
          {rewardedItems.map(reward => (
            <Text key={reward.item} style={styles.rewardLine}>{reward.item.replace('_', ' ')} x{reward.quantity}</Text>
          ))}
        </View>
      )}
      {milestoneTokensGranted > 0 && (
        <Text style={styles.milestoneLine}>Milestone bonus: +{milestoneTokensGranted} Tokens</Text>
      )}
    </>
  )
}
