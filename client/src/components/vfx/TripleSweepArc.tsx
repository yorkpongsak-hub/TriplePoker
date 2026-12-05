import React, { useEffect, useRef } from 'react'
import { Animated, Easing, StyleSheet, Text, View } from 'react-native'
import Svg, { Path } from 'react-native-svg'
import { audio } from '../../audio/AudioManager'
import { AudioEvent } from '../../audio/audioEvents'

const LABEL = 'TRIPLE SWEEP'
const DURATION_MS = 3500

/**
 * Table-local, non-modal Triple Sweep title arranged along an upward arc.
 * lightningFlash (opt-in, default false — มติลุงเยาะ 2026-12-05): เดิมมีแค่เสียงฟ้าผ่า
 * (TRIPLE_SWEEP_THUNDER ด้านล่าง) ไม่มี VFX จริงคู่กันเลย ลุงเยาะแจ้งว่าควรมีแสงแฟลชประกอบเสียงด้วย
 * — ไฟล์นี้ใช้ร่วมกันทุก Tier (Initiate/Adept/Mastermind/HighNoble/Rise) จึงทำเป็น opt-in ให้ Rise
 * (tier-d) เปิดใช้งานเท่านั้น (ตามธรรมเนียมเดียวกับ prop shiftY ของ WinnerHandShowcase) Tier อื่นที่
 * เทสผ่านแล้วไม่ส่ง prop นี้ พฤติกรรม/หน้าตาเดิมไม่เปลี่ยนเลย
 */
export default function TripleSweepArc({ scores, onFinish, lightningFlash = false }: { scores: { game: 1|2|3; points: number }[]; onFinish: () => void; lightningFlash?: boolean }) {
  const progress = useRef(new Animated.Value(0)).current
  const flash = useRef(new Animated.Value(0)).current
  const bolt = useRef(new Animated.Value(0)).current
  const finish = useRef(onFinish)
  const scoreKey = scores.map(score => `${score.game}-${score.points}`).join(':')
  finish.current = onFinish

  useEffect(() => {
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: DURATION_MS,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    })
    animation.start(({ finished }) => { if (finished) finish.current() })
    return () => animation.stop()
  }, [progress])

  useEffect(() => {
    // The lightning lanes peak just after their initial flash. Keep this cue
    // local and deduped: a remount or delayed render must not create a second
    // thunder hit for the same already-settled Triple Sweep.
    const thunder = setTimeout(() => audio.play(AudioEvent.TRIPLE_SWEEP_THUNDER, { dedupeKey: `tier-d:triple-sweep-thunder:${scoreKey}` }), 260)
    return () => clearTimeout(thunder)
  }, [scoreKey])

  // ไฟแฟลช+ฟ้าผ่า (lightningFlash) — ตั้งเวลาให้แสงวาบจริงมาก่อนเสียงฟ้าผ่าเล็กน้อย (แสงเร็วกว่าเสียงใน
  // ธรรมชาติ) double-flash แรกสั้นๆ แล้วค่อยเฟดลง ตรงกับจังหวะเสียง TRIPLE_SWEEP_THUNDER ที่ 260ms ด้านบน
  useEffect(() => {
    if (!lightningFlash) return
    const flashAnim = Animated.sequence([
      Animated.timing(flash, { toValue: 1, duration: 70, useNativeDriver: true }),
      Animated.timing(flash, { toValue: .12, duration: 70, useNativeDriver: true }),
      Animated.timing(flash, { toValue: .85, duration: 60, useNativeDriver: true }),
      Animated.timing(flash, { toValue: 0, duration: 320, useNativeDriver: true }),
    ])
    const boltAnim = Animated.sequence([
      Animated.timing(bolt, { toValue: 1, duration: 90, useNativeDriver: true }),
      Animated.timing(bolt, { toValue: 0, duration: 420, useNativeDriver: true }),
    ])
    flashAnim.start()
    boltAnim.start()
    return () => { flashAnim.stop(); boltAnim.stop() }
  }, [lightningFlash, flash, bolt])

  const opacity = progress.interpolate({
    inputRange: [0, .10, .55, 1],
    outputRange: [0, 1, 1, 0],
  })
  const scale = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [.62, 1.48],
  })
  const scoreOpacity = progress.interpolate({ inputRange: [0, .14, .72, 1], outputRange: [0, 1, 1, 0] })
  const scoreLift = progress.interpolate({ inputRange: [0, 1], outputRange: [32, -52] })
  const scoreScale = progress.interpolate({ inputRange: [0, .2, 1], outputRange: [.55, 1.3, 1.04] })

  const boltScale = bolt.interpolate({ inputRange: [0, 1], outputRange: [.7, 1] })
  // flash \u0e40\u0e1b\u0e47\u0e19 sibling \u0e41\u0e22\u0e01\u0e08\u0e32\u0e01 root \u0e15\u0e31\u0e49\u0e07\u0e43\u0e08 (\u0e44\u0e21\u0e48\u0e0b\u0e49\u0e2d\u0e19\u0e2d\u0e22\u0e39\u0e48\u0e02\u0e49\u0e32\u0e07\u0e43\u0e19) \u0e40\u0e1e\u0e23\u0e32\u0e30 root \u0e16\u0e39\u0e01\u0e08\u0e33\u0e01\u0e31\u0e14\u0e2a\u0e39\u0e07 185px \u0e44\u0e27\u0e49\u0e41\u0e25\u0e49\u0e27\u0e2a\u0e33\u0e2b\u0e23\u0e31\u0e1a
  // \u0e41\u0e16\u0e1a "TRIPLE SWEEP"+\u0e04\u0e30\u0e41\u0e19\u0e19 \u2014 \u0e16\u0e49\u0e32\u0e27\u0e32\u0e07\u0e44\u0e1f\u0e41\u0e1f\u0e25\u0e0a\u0e44\u0e27\u0e49\u0e02\u0e49\u0e32\u0e07\u0e43\u0e19\u0e08\u0e30\u0e01\u0e25\u0e32\u0e22\u0e40\u0e1b\u0e47\u0e19\u0e41\u0e1f\u0e25\u0e0a\u0e41\u0e04\u0e48\u0e41\u0e16\u0e1a\u0e19\u0e31\u0e49\u0e19\u0e41\u0e17\u0e19\u0e17\u0e35\u0e48\u0e08\u0e30\u0e27\u0e32\u0e1a\u0e17\u0e31\u0e48\u0e27\u0e08\u0e2d\u0e08\u0e23\u0e34\u0e07\u0e46
  return <>
    {lightningFlash && <Animated.View pointerEvents="none" style={[s.flash, { opacity: flash }]} />}
    <Animated.View
      pointerEvents="none"
      accessibilityLabel="Triple Sweep"
      style={[s.root, { opacity, transform: [{ scale }] }]}
    >
      {lightningFlash && (
        <View pointerEvents="none" style={s.boltLayer}>
          {scores.map((score, index) => (
            <Animated.View key={score.game} style={[s.boltWrap, { left: 20 + index * 90, opacity: bolt, transform: [{ scale: boltScale }] }]}>
              <Svg width={34} height={140} viewBox="0 0 34 140">
                <Path d="M20 0 L4 58 L16 58 L0 140 L34 70 L18 70 Z" fill="#FFE98A" stroke="#FFD76A" strokeWidth={1.5} />
              </Svg>
            </Animated.View>
          ))}
        </View>
      )}
      <View style={s.arc}>
        {[...LABEL].map((character, index) => {
          const middle = (LABEL.length - 1) / 2
          const normalized = (index - middle) / middle
          const top = 38 * normalized * normalized
          const rotate = normalized * 18
          return <Text key={`${character}-${index}`} style={[s.letter, { left: index * 25, top, transform: [{ rotate: `${rotate}deg` }] }]}>{character === ' ' ? '\u00a0' : character}</Text>
        })}
      </View>
      <View style={s.scoreRow}>
        {scores.map(score => <Animated.View key={score.game} style={[s.scoreFloat,{opacity:scoreOpacity,transform:[{translateY:scoreLift},{scale:scoreScale}]}]}><Text style={s.scoreGame}>G{score.game}</Text><Text style={s.scoreValue}>+{score.points}</Text></Animated.View>)}
      </View>
    </Animated.View>
  </>
}

const s = StyleSheet.create({
  // lightningFlash (opt-in) — วาบทั่วจอจริง ไม่ผูกกับ root ที่สูงจำกัดแค่ 185px (ดู comment ที่ return)
  flash: { ...StyleSheet.absoluteFill, backgroundColor: '#FFF6D2', zIndex: 31, elevation: 31 },
  boltLayer: { ...StyleSheet.absoluteFill, alignItems: 'center' },
  boltWrap: { position: 'absolute', top: -70 },
  root: { position: 'absolute', top: '15%', marginTop: 30, left: 0, right: 0, height: 185, zIndex: 30, elevation: 30, alignItems: 'center', justifyContent: 'center' },
  arc: { width: 300, height: 105, position: 'relative' },
  letter: { position: 'absolute', color: '#FFF0A8', fontSize: 31, fontWeight: '900', textShadowColor: '#FF9D00', textShadowRadius: 12 },
  scoreRow: { width: 250, flexDirection: 'row', justifyContent: 'space-between', marginTop: -2 },
  scoreFloat: { minWidth: 68, alignItems: 'center' },
  scoreGame: { color: '#FFF0A8', fontSize: 10, fontWeight: '900', letterSpacing: 1 },
  scoreValue: { color: '#8DFFB5', fontSize: 29, fontWeight: '900', textShadowColor: '#0B3E24', textShadowRadius: 7 },
})
