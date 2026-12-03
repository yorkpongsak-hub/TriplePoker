// quickSolve.ts
// ตรวจว่าบอร์ดแก้ได้จริงไหม (DFS พร้อม node budget) — พอร์ตตรงจาก
// docs/reference/stack_prototype.html's Stack module (quickSolve=V + internal enumerate=u, solve=b)
// ห้ามแก้ลำดับการวนไพ่/เงื่อนไข banked-joker แม้แต่จุดเดียว เพราะผลลัพธ์ (แก้ได้/ไม่ได้) ต้องตรงกับ
// ต้นฉบับเป๊ะ — ใช้ตัดสินว่าบอร์ด candidate ที่ generator.ts สร้างมาใช้งานได้จริงหรือทิ้ง
//
// นี่ไม่ใช่ solver ที่หา optimal path เต็มรูปแบบ แค่หา "มีทางแก้ได้อย่างน้อย 1 ทาง" ภายในงบ node ที่กำหนด
// คืน false ถ้าหาไม่ทันภายในงบ ไม่ได้แปลว่าบอร์ดนั้นแก้ไม่ได้จริง (อาจแค่หาไม่เจอในงบที่ให้)

import { faceKey, isJoker, makeJoker, type StackCard } from './cards'
import { bestScoreWild } from './scoring'
import { freeChecker } from './layout'
import { findDuplicateCardIndices, type StackBoardResult } from './generator'

const QUICKSOLVE_SACRIFICE_CARD = makeJoker(99)

interface QuickSolveCandidate {
  picks: number[] // board index ที่ใช้ (3-5 ใบ)
  jokersTaken: number // จำนวน Joker ที่หยิบขึ้นมาธนาคารไว้ระหว่างหาทางนี้ (ยังไม่ได้ใช้)
  jokerUsed: boolean // ทางนี้ใช้ Joker ที่ธนาคารไว้ (จากกองก่อน) เป็นตัวแทน 1 ใบไหม
  size: number
}

/** ตรวจว่าบอร์ดนี้แก้ได้จริงไหม (DFS พร้อม node budget) — nodeBudget ยิ่งมากยิ่งแน่ใจ แต่ช้าขึ้น */
export function quickSolve(board: StackBoardResult, nodeBudget = 20000): boolean {
  const isFree = freeChecker(board.slots)
  const slotCount = board.board.length
  const present = new Uint8Array(slotCount).fill(1)
  let nodesVisited = 0
  const canPick = (index: number) => isFree(present, index)

  // หา candidate การ์ดที่จบ pile (player, pileIdx) ได้ ไม่เกิน maxCandidates ทาง — DFS ย่อยของตัวเอง
  function enumeratePileCompletions(player: number, pileIdx: number, bankedJokers: number, maxCandidates: number): QuickSolveCandidate[] {
    const targetScore = board.aiSets[player][pileIdx].score
    const community = board.community[pileIdx]
    const found: QuickSolveCandidate[] = []
    const seen = new Set<string>()
    const pickedIndices: number[] = []
    const pendingCards: StackCard[] = []
    let takenJokers = 0
    let usedSacrifice = false

    const search = () => {
      if (found.length >= maxCandidates || ++nodesVisited > nodeBudget) return
      const key = [...pickedIndices].sort((a, b) => a - b).join() + '|' + (usedSacrifice ? 1 : 0)
      if (seen.has(key)) return
      seen.add(key)
      if (pendingCards.length >= 3) {
        if (bestScoreWild([...pendingCards, ...community]) >= targetScore) {
          found.push({ picks: [...pickedIndices], jokersTaken: takenJokers, jokerUsed: usedSacrifice, size: pickedIndices.length })
          return
        }
        if (pendingCards.length === 5) return
      }
      if (!usedSacrifice && bankedJokers + takenJokers > 0) {
        usedSacrifice = true
        pendingCards.push(QUICKSOLVE_SACRIFICE_CARD)
        search()
        pendingCards.pop()
        usedSacrifice = false
      }
      const usedFaces = new Set([...pendingCards.map(faceKey), ...community.map(faceKey)])
      for (let i = 0; i < slotCount; i++) {
        if (!canPick(i)) continue
        const card = board.board[i]
        if (card.deck === 'B' && player < 2) continue
        if (isJoker(card)) {
          present[i] = 0
          pickedIndices.push(i)
          takenJokers++
          search()
          takenJokers--
          pickedIndices.pop()
          present[i] = 1
          continue
        }
        if (usedFaces.has(faceKey(card))) continue
        present[i] = 0
        pickedIndices.push(i)
        pendingCards.push(card)
        search()
        pendingCards.pop()
        pickedIndices.pop()
        present[i] = 1
      }
    }
    search()
    return found.sort((a, b) => Number(a.jokerUsed) - Number(b.jokerUsed) || a.size - b.size)
  }

  const duplicateIndices = findDuplicateCardIndices(board)
  let duplicatesRemoved = false

  function solveFromPile(pile: number, bankedJokers: number): boolean {
    if (pile === 12) return true
    if (nodesVisited > nodeBudget) return false
    if (pile === 6 && !duplicatesRemoved) {
      const stillPresent = duplicateIndices.filter(i => present[i])
      stillPresent.forEach(i => { present[i] = 0 })
      duplicatesRemoved = true
      const result = solveFromPile(pile, bankedJokers)
      stillPresent.forEach(i => { present[i] = 1 })
      duplicatesRemoved = false
      return result
    }
    const player = Math.floor(pile / 3)
    const pileIdx = pile % 3
    for (const candidate of enumeratePileCompletions(player, pileIdx, bankedJokers, 8)) {
      candidate.picks.forEach(i => { present[i] = 0 })
      if (solveFromPile(pile + 1, bankedJokers + candidate.jokersTaken - (candidate.jokerUsed ? 1 : 0))) return true
      candidate.picks.forEach(i => { present[i] = 1 })
      if (nodesVisited > nodeBudget) return false
    }
    return false
  }

  return solveFromPile(0, 0)
}
