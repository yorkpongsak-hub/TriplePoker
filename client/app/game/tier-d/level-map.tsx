// app/game/tier-d/level-map.tsx
// Level Map เต็มรูปแบบ (Chunk 7) — virtualized winding path ของ shared level counter เดียวกับ
// Rise/Stack (tierDSolo.level) ผ่าน FlatList แนวตั้ง (รองรับหลักพัน level โดยไม่วาดทุก node พร้อมกัน)
// แท็กต่อ node ตามลำดับความสำคัญเดียวกับต้นแบบ (stack_prototype.html's showMap()):
// BOSS (level%10===0) > 🎲 random level (isRandomLevel) > Jx joker (jokersForLevel) > ไม่มีแท็ก
// เนื้อ node: ป้าย RISE ถ้าเคลียร์ด้วย Rise (clearedBy==='D'), ดาว 0-2 ถ้าเคลียร์ด้วย Stack
// (clearedBy==='S'), ▶ ถ้าเป็น level ปัจจุบันที่ยังไม่เคลียร์ · ธีมสีขอบ node เปลี่ยนทุก 100 level
// แตะ level เก่า (< frontier) = เล่นซ้ำผ่าน Stack เสมอ (ไม่ขยับ frontier/streak/reward ใดๆ —
// ดู isReplay guard ใน stackSoloLocalRuntime.ts's completeStackLevel/failStackLevel) ไม่ว่า level
// นั้นเคลียร์ด้วย Rise หรือ Stack มาก่อนก็ตาม (ตรง spec "Stack only") · แตะ level ปัจจุบัน = เล่นปกติ
// (ไม่ส่ง replayLevel param) · level เกิน frontier = ล็อก กดไม่ได้
// Chunk 8: เพิ่มกล่อง Daily Challenge เหนือ FlatList — กดเข้า Stack ด้วย param daily=1 (ไม่เกี่ยวกับ
// frontier เลย ดู startDailyChallenge/completeDailyChallenge ใน stackSoloLocalRuntime.ts)
// ไม่มีในชุดนี้ (ตั้งใจ): ช่อง QA jump-to-level ของต้นแบบ
import React, { useCallback, useMemo, useRef } from 'react'
import { FlatList, Pressable, StyleSheet, Text, View, type ListRenderItemInfo } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { router } from 'expo-router'
import { usePlayerStore } from '../../../src/offline/playerStore'
import { isRandomLevel, jokersForLevel, dailyDateKey } from '../../../src/offline/puzzle'

const BG = '#0F2418'
const PANEL = '#1C4830'
const PANEL_LOCKED = '#163A25'
const GOLD = '#FFD76A'
const GREEN = '#8DFFB5'
const TEXT = '#F5F2E8'
const TEXT_DIM = '#C8C4B0'
const TEXT_LOCKED = '#7A7A6A'
const BORDER = '#2A4A34'

const ITEM_HEIGHT = 92
const NODE_SIZE = 64
const WAVE_AMPLITUDE = 46

// ธีมขอบ node เปลี่ยนทุก 100 level - วนพาเลตต์สีในธีมเกมเดิม (ดู CLAUDE.md's Official Theme)
const THEME_BANDS = [GOLD, GREEN, '#FFC857', '#FF6B6B', TEXT_DIM]

function themeAccent(level: number): string {
  const band = Math.floor((level - 1) / 100)
  return THEME_BANDS[band % THEME_BANDS.length]
}

function waveOffset(level: number): number {
  return Math.sin(level * 0.6) * WAVE_AMPLITUDE
}

type NodeTag = { label: string; kind: 'boss' | 'random' | 'joker' } | null

function tagForLevel(level: number, playerSalt: string): NodeTag {
  if (level % 10 === 0) return { label: 'BOSS', kind: 'boss' }
  if (isRandomLevel(level, playerSalt)) return { label: '\u{1F3B2}', kind: 'random' }
  const jokers = jokersForLevel(level)
  if (jokers > 0) return { label: `J${jokers}`, kind: 'joker' }
  return null
}

export default function TierDLevelMap() {
  const insets = useSafeAreaInsets()
  const frontier = usePlayerStore(state => state.profile?.tierDSolo.level ?? 1)
  const playerSalt = usePlayerStore(state => state.profile?.stackSolo.playerSalt ?? '')
  const clearedBy = usePlayerStore(state => state.profile?.soloProgress.clearedBy ?? {})
  const stackLevels = usePlayerStore(state => state.profile?.stackSolo.levels ?? {})
  const todayKey = dailyDateKey()
  const dailyBestToday = usePlayerStore(state => state.profile?.stackSolo.dailyBest[todayKey]?.score)
  const listRef = useRef<FlatList<number>>(null)

  const handlePlayDaily = useCallback(() => {
    router.push({ pathname: '/game/tier-d/stack', params: { daily: '1' } })
  }, [])

  // memoize ตาม frontier เท่านั้น — กันสร้าง array ใหม่ (reference เปลี่ยน ทำให้ FlatList re-diff ทั้ง
  // list) ทุกครั้งที่ clearedBy/stackLevels/dailyBestToday เปลี่ยนโดยที่ frontier ไม่ได้ขยับเลย
  const data = useMemo(() => Array.from({ length: frontier }, (_, i) => i + 1), [frontier])

  const handleTapLevel = useCallback((level: number) => {
    if (level > frontier) return
    if (level === frontier) {
      router.push('/game/tier-d/stack')
      return
    }
    router.push({ pathname: '/game/tier-d/stack', params: { replayLevel: String(level) } })
  }, [frontier])

  const getItemLayout = useCallback((_: unknown, index: number) => (
    { length: ITEM_HEIGHT, offset: ITEM_HEIGHT * index, index }
  ), [])

  const renderItem = useCallback(({ item: level }: ListRenderItemInfo<number>) => {
    const locked = level > frontier
    const isCurrent = level === frontier
    const mode = clearedBy[level]
    const stars = stackLevels[level]?.stars ?? 0
    const tag = locked ? null : tagForLevel(level, playerSalt)
    const accent = locked ? TEXT_LOCKED : isCurrent ? GOLD : themeAccent(level)

    return (
      <View style={[styles.row, { transform: [{ translateX: waveOffset(level) }] }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Level ${level}${locked ? ', locked' : isCurrent ? ', current level' : ', replay'}`}
          disabled={locked}
          onPress={() => handleTapLevel(level)}
          style={[
            styles.node,
            { borderColor: accent, backgroundColor: locked ? PANEL_LOCKED : PANEL },
            isCurrent && styles.nodeCurrent,
          ]}
        >
          <Text style={[styles.levelNumber, locked && styles.levelNumberLocked]}>{level}</Text>
          {mode === 'D' ? (
            <Text style={styles.riseTag}>RISE</Text>
          ) : mode === 'S' ? (
            <Text style={styles.starsText}>{'★'.repeat(stars)}{'☆'.repeat(3 - stars)}</Text>
          ) : isCurrent ? (
            <Text style={styles.playIcon}>{'▶'}</Text>
          ) : null}
          {tag && (
            <View style={[styles.tagBadge, tag.kind === 'boss' && styles.tagBadgeBoss]}>
              <Text style={styles.tagBadgeText}>{tag.label}</Text>
            </View>
          )}
        </Pressable>
      </View>
    )
  }, [frontier, clearedBy, stackLevels, playerSalt, handleTapLevel])

  return (
    <View style={[styles.root, { paddingTop: insets.top + 16, paddingBottom: insets.bottom }]}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => router.back()} style={styles.backButton}>
          <Text style={styles.backButtonText}>Back</Text>
        </Pressable>
        <Text style={styles.title}>LEVEL MAP</Text>
        <View style={styles.backButton} />
      </View>
      <Text style={styles.subtitle}>Tap a cleared level to replay it in Stack</Text>

      <Pressable accessibilityRole="button" accessibilityLabel="Play Daily Challenge" onPress={handlePlayDaily} style={styles.dailyBox}>
        <Text style={styles.dailyBoxTitle}>DAILY CHALLENGE</Text>
        <Text style={styles.dailyBoxSub}>
          {dailyBestToday != null ? `Today's best: ${dailyBestToday}` : "Today's puzzle - not played yet"}
        </Text>
      </Pressable>

      <FlatList
        ref={listRef}
        data={data}
        keyExtractor={level => String(level)}
        renderItem={renderItem}
        getItemLayout={getItemLayout}
        initialScrollIndex={Math.max(0, frontier - 1)}
        onScrollToIndexFailed={info => {
          listRef.current?.scrollToOffset({ offset: info.averageItemLength * info.index, animated: false })
        }}
        inverted
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: BG },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16 },
  title: { color: GOLD, fontSize: 18, fontWeight: '800', letterSpacing: 1 },
  subtitle: { color: TEXT_DIM, fontSize: 12, textAlign: 'center', marginTop: 6, marginBottom: 4 },
  dailyBox: {
    marginHorizontal: 16, marginTop: 10, marginBottom: 4, paddingVertical: 12, paddingHorizontal: 16,
    borderRadius: 14, borderWidth: 1, borderColor: GOLD, backgroundColor: PANEL, alignItems: 'center', gap: 2,
  },
  dailyBoxTitle: { color: GOLD, fontSize: 14, fontWeight: '800', letterSpacing: 1 },
  dailyBoxSub: { color: TEXT_DIM, fontSize: 12 },
  backButton: { minWidth: 56, paddingVertical: 8, paddingHorizontal: 4 },
  backButtonText: { color: TEXT_DIM, fontSize: 13, fontWeight: '600' },
  listContent: { paddingVertical: 20, alignItems: 'center' },
  row: { height: ITEM_HEIGHT, alignItems: 'center', justifyContent: 'center', width: '100%' },
  node: {
    width: NODE_SIZE, height: NODE_SIZE, borderRadius: NODE_SIZE / 2, borderWidth: 2,
    alignItems: 'center', justifyContent: 'center',
  },
  nodeCurrent: { borderWidth: 3 },
  levelNumber: { color: TEXT, fontSize: 11, fontWeight: '700', position: 'absolute', top: 6 },
  levelNumberLocked: { color: TEXT_LOCKED },
  riseTag: { color: GREEN, fontSize: 11, fontWeight: '800', letterSpacing: 0.5 },
  starsText: { color: GOLD, fontSize: 14 },
  playIcon: { color: GOLD, fontSize: 18 },
  tagBadge: {
    position: 'absolute', bottom: -8, backgroundColor: PANEL, borderWidth: 1, borderColor: BORDER,
    borderRadius: 8, paddingHorizontal: 6, paddingVertical: 2,
  },
  tagBadgeBoss: { borderColor: GOLD },
  tagBadgeText: { color: TEXT_DIM, fontSize: 10, fontWeight: '800' },
})
