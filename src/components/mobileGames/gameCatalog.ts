import type { SiteLocale } from '../../services/siteLocale'
import { siteText } from '../../services/tourTranslations'

export const MOBILE_GAMES = [
  { id: 'han-river', icon: '🚲', tone: 'green', title: ['Han River ride', '한강 라이딩'], description: ['Collect coins and dodge cones.', '고깔을 피해서 코인을 모으세요.'] },
  { id: 'coin-tap', icon: '🪙', tone: 'gold', title: ['Coin dash', '코인 터치'], description: ['Tap the moving coin for 15 seconds.', '15초 동안 자리를 바꾸는 코인을 누르세요.'] },
  { id: 'pairs', icon: '🃏', tone: 'violet', title: ['Find the pairs', '자전거 짝맞추기'], description: ['Flip cards to find four matching pairs.', '카드를 뒤집어 자전거 용품 네 쌍을 찾으세요.'] },
  { id: 'sequence', icon: '🎵', tone: 'blue', title: ['Follow the order', '순서 기억'], description: ['Watch the numbers light up and repeat them.', '불이 들어온 숫자를 순서대로 누르세요.'] },
  { id: 'reaction', icon: '⚡', tone: 'gold', title: ['Quick start', '출발 타이밍'], description: ['Wait for the cue and test your reaction.', '출발 표시가 나오면 빠르게 누르세요.'] },
  { id: 'distance', icon: '🎯', tone: 'pink', title: ['Stop on the mark', '거리 맞추기'], description: ['Stop the moving pointer inside the target.', '움직이는 표시를 목표 구간 안에 멈추세요.'] },
  { id: 'trail', icon: '🧭', tone: 'green', title: ['Connect the trail', '자전거길 잇기'], description: ['Rotate tiles to connect the start and finish.', '길 조각을 돌려 출발과 도착을 연결하세요.'] },
  { id: 'slide', icon: '🧩', tone: 'blue', title: ['Slide puzzle', '숫자 밀기 퍼즐'], description: ['Slide tiles into the empty space to sort them.', '숫자를 빈칸으로 밀어 1부터 8까지 정렬하세요.'] },
  { id: 'quiz', icon: '💡', tone: 'violet', title: ['Bicycle quiz', '자전거 퀴즈'], description: ['Answer five questions about bikes and maps.', '자전거와 지도에 관한 문제 다섯 개를 풀어보세요.'] },
  { id: 'sum', icon: '🔢', tone: 'pink', title: ['Make the sum', '두 수 더하기'], description: ['Choose two numbers that add up to the target.', '두 숫자를 골라 목표 합을 맞추세요.'] },
] as const

export type MobileGameId = (typeof MOBILE_GAMES)[number]['id']
export type GameText = (en: string, ko: string) => string
export type MiniGameProps = { text: GameText }

export function gameText(locale: SiteLocale): GameText {
  return (en, ko) => siteText(locale, en, ko)
}

export function readMobileGame(): MobileGameId | null {
  const id = new URLSearchParams(window.location.search).get('game')
  return MOBILE_GAMES.find(game => game.id === id)?.id ?? null
}

export function shuffled<T>(items: readonly T[]): T[] {
  const values = [...items]
  for (let index = values.length - 1; index > 0; index--) {
    const other = Math.floor(Math.random() * (index + 1))
    ;[values[index], values[other]] = [values[other], values[index]]
  }
  return values
}
