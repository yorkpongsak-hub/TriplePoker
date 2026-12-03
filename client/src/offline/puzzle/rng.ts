// rng.ts
// RNG ต่างๆ ของ Stack engine — พอร์ตตรงจาก docs/reference/stack_prototype.html's Stack module
// (hashSeed=$, rng=L, shuffle=I) ห้ามแก้ logic แม้แต่จุดเดียว เพราะ getLevel()/getDailyLevel() ต้อง
// reproduce บอร์ดเดิมได้ทุกครั้งจาก seed เดียวกัน (ดู levelSource.ts) — ยืนยันด้วย golden test

/** FNV-1a hash: string → unsigned 32-bit seed ใช้แปลง key เช่น "stack-level-123" เป็นเลข seed */
export function hashSeed(key: string): number {
  let hash = 2166136261
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i)
    hash = Math.imul(hash, 16777619) >>> 0
  }
  return hash >>> 0
}

/** Seeded PRNG — คืนฟังก์ชันที่ return เลข [0,1) ใหม่ทุกครั้งที่เรียก, deterministic ต่อ seed เดียวกันเสมอ */
export function rng(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 1831565813) >>> 0
    let s = state
    s = Math.imul(s ^ (s >>> 15), s | 1)
    s ^= s + Math.imul(s ^ (s >>> 7), s | 61)
    return ((s ^ (s >>> 14)) >>> 0) / 4294967296
  }
}

/** Fisher-Yates shuffle ด้วย rng ที่ส่งมา — คืน array ใหม่ ไม่แก้ของเดิม */
export function shuffle<T>(items: T[], random: () => number): T[] {
  const result = items.slice()
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[result[i], result[j]] = [result[j], result[i]]
  }
  return result
}
