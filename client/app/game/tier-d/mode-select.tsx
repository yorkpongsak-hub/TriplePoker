// app/game/tier-d/mode-select.tsx
// จุดเลือกโหมดของ Tier D "Rise" — level เดียวใช้ร่วมกันข้าม Rise (เกมเดิม) และ Stack (puzzle mode
// ใหม่ พอร์ตจาก docs/reference/stack_prototype.html) ผ่าน playerStore's tierDSolo.level (ดู
// SoloProgressState ใน playerStore.ts) แพ้โหมดไหนก็วนกลับมาที่นี่เพื่อเลือกโหมดใหม่ของ level เดิมได้
// หน้านี้ออฟไลน์ล้วนเหมือนกัน (bypass auth guard ผ่าน TIER_D_LOCAL_PATHS ใน app/game/_layout.tsx)
// ห้ามใช้คำว่า "Tier D"/"Piles" ในหน้าจอ — ผู้เล่นเห็นแค่ชื่อ "RISE" เท่านั้น
import React from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { router } from 'expo-router'
import { usePlayerStore } from '../../../src/offline/playerStore'

const BG = '#0F2418'
const PANEL = '#1C4830'
const GOLD = '#FFD76A'
const TEXT = '#F5F2E8'
const TEXT_DIM = '#C8C4B0'
const BORDER = '#2A4A34'

export default function TierDModeSelect() {
  const insets = useSafeAreaInsets()
  const level = usePlayerStore(state => state.profile?.tierDSolo.level ?? 1)

  return (
    <View style={[styles.root, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }]}>
      <Text style={styles.levelLabel}>LEVEL {level}</Text>
      <Text style={styles.title}>CHOOSE HOW TO CLEAR IT</Text>
      <Text style={styles.subtitle}>One level · two ways to clear it</Text>

      <Pressable accessibilityRole="button" accessibilityLabel="Play Stack" onPress={() => router.replace('/game/tier-d/stack')} style={styles.card}>
        <Text style={styles.cardTitle}>PLAY STACK</Text>
        <Text style={styles.cardBody}>Clear a seeded layered board into poker hands.</Text>
      </Pressable>

      <Pressable accessibilityRole="button" accessibilityLabel="Play Rise" onPress={() => router.replace('/game/tier-d')} style={styles.card}>
        <Text style={styles.cardTitle}>PLAY RISE</Text>
        <Text style={styles.cardBody}>Arrange three piles against AI opponents. Climb the level ladder.</Text>
      </Pressable>

      <Pressable accessibilityRole="button" accessibilityLabel="Level Map" onPress={() => router.push('/game/tier-d/level-map')} style={styles.mapCard}>
        <Text style={styles.mapCardText}>LEVEL MAP</Text>
      </Pressable>

      <Pressable accessibilityRole="button" accessibilityLabel="Back to launch" onPress={() => router.replace('/launch')} style={styles.backButton}>
        <Text style={styles.backButtonText}>Back</Text>
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: BG, paddingHorizontal: 20, gap: 14 },
  levelLabel: { color: TEXT_DIM, fontSize: 13, textAlign: 'center', letterSpacing: 1 },
  title: { color: GOLD, fontSize: 22, fontWeight: '800', letterSpacing: 1, textAlign: 'center' },
  subtitle: { color: TEXT_DIM, fontSize: 13, textAlign: 'center', marginBottom: 8 },
  card: { backgroundColor: PANEL, borderRadius: 16, borderWidth: 1, borderColor: BORDER, padding: 20, gap: 8 },
  cardTitle: { color: GOLD, fontSize: 18, fontWeight: '800', letterSpacing: 1 },
  cardBody: { color: TEXT, fontSize: 13, lineHeight: 18 },
  mapCard: { alignItems: 'center', paddingVertical: 14, borderRadius: 12, borderWidth: 1, borderColor: BORDER },
  mapCardText: { color: TEXT_DIM, fontSize: 13, fontWeight: '800', letterSpacing: 1 },
  backButton: { alignItems: 'center', paddingVertical: 12, marginTop: 8 },
  backButtonText: { color: TEXT_DIM, fontSize: 13, fontWeight: '600' },
})
