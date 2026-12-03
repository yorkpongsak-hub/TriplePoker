import { isInterstitialLevel, shouldShowSoloInterstitial, MIN_INTERSTITIAL_GAP_MS } from './soloInterstitialSchedule'

describe('isInterstitialLevel', () => {
  test('level 1-29 ไม่มี interstitial เลย', () => {
    for (const level of [1, 10, 20, 21, 29]) expect(isInterstitialLevel(level)).toBe(false)
  })

  test('threshold เฉพาะ 30/39/47/54/60/65/69/72/74 เป็น true', () => {
    for (const level of [30, 39, 47, 54, 60, 65, 69, 72, 74]) expect(isInterstitialLevel(level)).toBe(true)
  })

  test('level ระหว่าง threshold ที่ไม่อยู่ในรายการ (ก่อน 75) เป็น false', () => {
    for (const level of [31, 38, 40, 46, 48, 53, 55, 59, 61, 64, 66, 68, 70, 71, 73]) expect(isInterstitialLevel(level)).toBe(false)
  })

  test('ทุก level ตั้งแต่ 75 เป็นต้นไปเป็น true เสมอ', () => {
    for (const level of [75, 76, 100, 999, 5000]) expect(isInterstitialLevel(level)).toBe(true)
  })
})

describe('shouldShowSoloInterstitial', () => {
  test('level ไม่ตรง threshold → false ไม่ว่า lastInterstitialAt เป็นอะไร', () => {
    expect(shouldShowSoloInterstitial({ level: 10, now: 1_000_000, lastInterstitialAt: null })).toBe(false)
  })

  test('level ตรง threshold + ยังไม่เคยโชว์มาก่อน (null) → true', () => {
    expect(shouldShowSoloInterstitial({ level: 30, now: 1_000_000, lastInterstitialAt: null })).toBe(true)
  })

  test('โชว์ไปแล้วไม่ถึง 5 นาที → false (กันโชว์ซ้ำ/double-fire)', () => {
    const now = 1_000_000
    expect(shouldShowSoloInterstitial({ level: 75, now, lastInterstitialAt: now - (MIN_INTERSTITIAL_GAP_MS - 1) })).toBe(false)
  })

  test('โชว์ไปแล้วเกิน 5 นาที → true อีกครั้งได้', () => {
    const now = 1_000_000
    expect(shouldShowSoloInterstitial({ level: 75, now, lastInterstitialAt: now - MIN_INTERSTITIAL_GAP_MS })).toBe(true)
  })
})
