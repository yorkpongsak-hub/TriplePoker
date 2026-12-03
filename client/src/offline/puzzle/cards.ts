// cards.ts
// Card/deck helpers ของ Stack engine — พอร์ตตรงจาก docs/reference/stack_prototype.html's Stack module
// (isJoker=T, faceKey=A, label=g0, makeJoker=U, RANK_LABEL=s0, deck builder=Y)
// deck: 'A' | 'B' = สำรับไพ่จริง 2 สำรับ (Deck-B locked จนกว่าจะปลด — ดู UI), 'J' = Joker เสมือน
// rank: 2-14 (14=Ace), rank 0 = Joker. suit: 0=spade,1=heart,2=diamond,3=club, -1 = Joker

export type StackDeckLetter = 'A' | 'B'
export type StackCardDeck = StackDeckLetter | 'J'

export interface StackCard {
  id: string
  deck: StackCardDeck
  rank: number
  suit: number
}

const SUIT_LETTER = ['s', 'h', 'd', 'c'] as const

export const RANK_LABEL: Record<number, string> = {
  2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', 9: '9',
  10: 'T', 11: 'J', 12: 'Q', 13: 'K', 14: 'A',
}

export const isJoker = (card: StackCard): boolean => card.deck === 'J'

/** กันซ้ำระหว่างไพ่ของสำรับ A และสำรับ B หน้าเดียวกัน (rank+suit ตรงกัน) — ใช้หา duplicate ไพ่บนบอร์ด */
export const faceKey = (card: StackCard): string =>
  isJoker(card) ? card.id : `${card.rank}${SUIT_LETTER[card.suit]}`

/** ป้ายชื่อที่โชว์ผู้เล่น เช่น "As", "Th", "JOKER" */
export const label = (card: StackCard): string =>
  isJoker(card) ? 'JOKER' : `${RANK_LABEL[card.rank]}${SUIT_LETTER[card.suit]}`

export const makeJoker = (n: number): StackCard => ({ id: `J-${n}`, deck: 'J', rank: 0, suit: -1 })

/** สร้างสำรับ 52 ใบ (ไม่มี Joker) ของ deck letter ที่ระบุ — ใบเดียวกัน rank/suit ต่างกันแค่ deck letter */
export function buildDeck(deckLetter: StackDeckLetter): StackCard[] {
  const cards: StackCard[] = []
  for (let suit = 0; suit < 4; suit++) {
    for (let rank = 2; rank <= 14; rank++) {
      cards.push({ id: `${deckLetter}-${rank}${SUIT_LETTER[suit]}`, deck: deckLetter, rank, suit })
    }
  }
  return cards
}
