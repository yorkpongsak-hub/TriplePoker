import React, { useEffect, useRef } from 'react'
import { Animated, Dimensions, Easing, StyleSheet, Text, View } from 'react-native'
import Svg, { Path } from 'react-native-svg'
import { audio } from '../../audio/AudioManager'
import { AudioEvent } from '../../audio/audioEvents'

const LABEL = 'TRIPLE SWEEP'
const DURATION_MS = 3500
const BOLT_PATH = 'M20 0 L4 58 L16 58 L0 140 L34 70 L18 70 Z'
// บอลต์สูงพอๆ กับจอจริง (ไม่ใช่เลขตายตัว) — มติลุงเยาะ 2026-12-06: เดิมฟ้าแลบบีบอยู่แค่แถบ 185px เดียวกับ
// แถบ "TRIPLE SWEEP" ทำให้มองแทบไม่เห็นฟ้าผ่า เหลือแต่จอสว่างวาบเต็มจอดูเหมือนบั๊ก — ย้ายฟ้าผ่าออกมาเป็น
// เลเยอร์แยกเต็มจอ ให้เป็นพระเอกของเอฟเฟกต์แทนจอแฟลช
const SCREEN_H = Dimensions.get('window').height
const BOLT_H = SCREEN_H * 0.6
const BOLT_GLOW_W = 50
const BOLT_CORE_W = 28
const BOLT_CORE_LEFT = (BOLT_GLOW_W - BOLT_CORE_W) / 2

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
  // — ลดความสว่างสูงสุดลงมาก (มติลุงเยาะ 2026-12-06: เดิมวาบเกือบเต็ม 100% ดูเหมือนจอค้าง/บั๊ก) ให้จอแค่
  // สว่างขึ้นเป็น "แสงแวดล้อมจากฟ้าผ่า" ประกอบฟ้าผ่า (boltLayer) ที่เป็นพระเอกจริงแทน
  useEffect(() => {
    if (!lightningFlash) return
    const flashAnim = Animated.sequence([
      Animated.timing(flash, { toValue: .5, duration: 55, useNativeDriver: true }),
      Animated.timing(flash, { toValue: .08, duration: 70, useNativeDriver: true }),
      Animated.timing(flash, { toValue: .32, duration: 55, useNativeDriver: true }),
      Animated.timing(flash, { toValue: 0, duration: 300, useNativeDriver: true }),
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
  // flash/boltLayer เป็น sibling แยกจาก root ตั้งใจ (ไม่ซ้อนอยู่ข้างใน) เพราะ root ถูกจำกัดสูงแค่ 185px ไว้
  // แล้วสำหรับแถบ "TRIPLE SWEEP"+คะแนน — ถ้าวางไว้ข้างในจะกลายเป็นแค่แถบนั้นแทนที่จะเต็มจอจริงๆ — ลำดับชั้น
  // (มติลุงเยาะ 2026-12-06): boltLayer (ฟ้าผ่าตัวจริง) ซ้อนบนสุด เหนือ flash (แสงแวดล้อม) เหนือ root (ข้อความ)
  // ให้ฟ้าผ่าคมชัดมองเห็นได้แม้ตอนจอสว่างขึ้นพร้อมกัน ไม่ใช่จอสว่างกลืนฟ้าผ่าแบบเดิม
  return <>
    {lightningFlash && <Animated.View pointerEvents="none" style={[s.flash, { opacity: flash }]} />}
    {lightningFlash && (
      <View pointerEvents="none" style={s.boltLayer}>
        {scores.map(score => (
          <Animated.View key={score.game} style={[s.boltWrap, { opacity: bolt, transform: [{ scale: boltScale }] }]}>
            <Svg width={BOLT_GLOW_W} height={BOLT_H} viewBox="0 0 34 140" preserveAspectRatio="none" style={s.boltGlow}>
              <Path d={BOLT_PATH} fill="#BFE3FF" opacity={0.55} />
            </Svg>
            <Svg width={BOLT_CORE_W} height={BOLT_H} viewBox="0 0 34 140" preserveAspectRatio="none" style={[s.boltCore, { left: BOLT_CORE_LEFT }]}>
              <Path d={BOLT_PATH} fill="#F5FBFF" stroke="#FFD76A" strokeWidth={1.5} />
            </Svg>
          </Animated.View>
        ))}
      </View>
    )}
    <Animated.View
      pointerEvents="none"
      accessibilityLabel="Triple Sweep"
      style={[s.root, { opacity, transform: [{ scale }] }]}
    >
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
  // lightningFlash (opt-in) — วาบทั่วจอจริง ไม่ผูกกับ root ที่สูงจำกัดแค่ 185px (ดู comment ที่ return) —
  // โทนฟ้าอมขาวเย็น (เดิม #FFF6D2 โทนครีมอุ่น) ให้เข้ากับฟ้าผ่าจริง ไม่ใช่แค่จอสว่างสีแปลกๆ
  flash: { ...StyleSheet.absoluteFill, backgroundColor: '#D7E8FF', zIndex: 31, elevation: 31 },
  // zIndex สูงกว่า flash (31) ให้ฟ้าผ่าโชว์ทับแสงแวดล้อมได้ชัด — แถวฟ้าผ่ากางเต็มความกว้างจอด้วย space-evenly
  // (ไม่ใช่ left คำนวณเองแบบเดิมที่ชนจอแคบ) แต่ละเส้นสูงเกือบเต็มจอ (BOLT_H) ไม่ใช่ไอคอนเล็กๆ แถบเดียวอีกต่อไป
  boltLayer: { ...StyleSheet.absoluteFill, zIndex: 32, elevation: 32, flexDirection: 'row', justifyContent: 'space-evenly', alignItems: 'flex-start' },
  boltWrap: { position: 'relative', width: BOLT_GLOW_W, height: BOLT_H },
  boltGlow: { position: 'absolute', top: 0, left: 0 },
  boltCore: { position: 'absolute', top: 0 },
  root: { position: 'absolute', top: '15%', marginTop: 30, left: 0, right: 0, height: 185, zIndex: 30, elevation: 30, alignItems: 'center', justifyContent: 'center' },
  arc: { width: 300, height: 105, position: 'relative' },
  letter: { position: 'absolute', color: '#FFF0A8', fontSize: 31, fontWeight: '900', textShadowColor: '#FF9D00', textShadowRadius: 12 },
  scoreRow: { width: 250, flexDirection: 'row', justifyContent: 'space-between', marginTop: -2 },
  scoreFloat: { minWidth: 68, alignItems: 'center' },
  scoreGame: { color: '#FFF0A8', fontSize: 10, fontWeight: '900', letterSpacing: 1 },
  scoreValue: { color: '#8DFFB5', fontSize: 29, fontWeight: '900', textShadowColor: '#0B3E24', textShadowRadius: 7 },
})
