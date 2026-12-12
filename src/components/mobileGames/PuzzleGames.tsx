import { useEffect, useState } from 'react'
import { shuffled, type MiniGameProps } from './gameCatalog'

const pairCards = [
  { icon: '🚲', label: ['Bicycle', '자전거'] },
  { icon: '🧤', label: ['Glove', '장갑'] },
  { icon: '🔧', label: ['Wrench', '렌치'] },
  { icon: '🎒', label: ['Backpack', '가방'] },
] as const
const newDeck = () => shuffled([0, 1, 2, 3, 0, 1, 2, 3])

export function PairsGame({ text }: MiniGameProps) {
  const [deck, setDeck] = useState(newDeck)
  const [open, setOpen] = useState<number[]>([])
  const [matched, setMatched] = useState<number[]>([])
  const [attempts, setAttempts] = useState(0)
  const finished = matched.length === deck.length

  useEffect(() => {
    if (open.length !== 2) return
    const [first, second] = open
    const match = deck[first] === deck[second]
    const timer = window.setTimeout(() => {
      if (match) setMatched(current => [...current, first, second])
      setOpen([])
    }, match ? 260 : 750)
    return () => window.clearTimeout(timer)
  }, [deck, open])

  const flip = (index: number) => {
    if (open.length >= 2 || open.includes(index) || matched.includes(index)) return
    if (open.length === 1) setAttempts(current => current + 1)
    setOpen([...open, index])
  }
  const reset = () => { setDeck(newDeck()); setMatched([]); setOpen([]); setAttempts(0) }

  return <>
    <div className="mini-metrics"><span>{text('Pairs', '짝')} <strong>{matched.length / 2}/4</strong></span><span>{text('Attempts', '시도')} <strong>{attempts}</strong></span></div>
    <div className="mini-grid mini-grid--pairs" role="group" aria-label={text('Matching cards', '짝맞추기 카드')}>
      {deck.map((item, index) => {
        const face = pairCards[item]
        const complete = matched.includes(index)
        const visible = complete || open.includes(index)
        const label = visible ? text(face.label[0], face.label[1]) : text(`Face-down card ${index + 1}`, `${index + 1}번 뒤집힌 카드`)
        return <button type="button" key={index} className="mini-tile mini-pair-card" data-card={index} data-open={visible} data-matched={complete}
          aria-label={label} disabled={complete || visible || open.length === 2} onClick={() => flip(index)}>{visible ? face.icon : '?'}</button>
      })}
    </div>
    {finished && <p className="mini-result" role="status">{text(`All four pairs in ${attempts} attempts!`, `${attempts}번 만에 네 쌍을 모두 맞혔어요!`)}</p>}
    <button type="button" className="mini-button" onClick={reset}>{text('New cards', '카드 다시 섞기')}</button>
  </>
}

const NORTH = 1, EAST = 2, SOUTH = 4, WEST = 8
const arms = [
  { side: NORTH, row: -1, column: 0, opposite: SOUTH, css: 'north', label: ['Up', '위쪽'] },
  { side: EAST, row: 0, column: 1, opposite: WEST, css: 'east', label: ['Right', '오른쪽'] },
  { side: SOUTH, row: 1, column: 0, opposite: NORTH, css: 'south', label: ['Down', '아래쪽'] },
  { side: WEST, row: 0, column: -1, opposite: EAST, css: 'west', label: ['Left', '왼쪽'] },
] as const
const trailSolution = [WEST | SOUTH, SOUTH | EAST, WEST | SOUTH, NORTH | EAST, WEST | NORTH, NORTH | SOUTH, NORTH | EAST, SOUTH | WEST, NORTH | EAST]
const turn = (piece: number) => ((piece << 1) & 15) | (piece >> 3)

function followTrail(board: number[]) {
  const connected = new Set<number>()
  let index = 0
  let from = WEST
  while (!connected.has(index) && (board[index] & from)) {
    connected.add(index)
    const exit = arms.find(arm => arm.side === (board[index] & ~from))
    if (!exit) break
    if (index === 8 && exit.side === EAST) return { connected, won: true }
    const row = Math.floor(index / 3) + exit.row
    const column = index % 3 + exit.column
    if (row < 0 || row >= 3 || column < 0 || column >= 3) break
    index = row * 3 + column
    from = exit.opposite
  }
  return { connected, won: false }
}

function newTrail() {
  const board = trailSolution.map(piece => {
    const rotations = Math.floor(Math.random() * 4)
    let rotated = piece
    for (let step = 0; step < rotations; step++) rotated = turn(rotated)
    return rotated
  })
  if (followTrail(board).won) board[0] = turn(board[0])
  return board
}

export function TrailGame({ text }: MiniGameProps) {
  const [board, setBoard] = useState(newTrail)
  const [turns, setTurns] = useState(0)
  const { won, connected } = followTrail(board)

  const rotate = (index: number) => {
    setBoard(previous => previous.map((tile, tileIndex) => tileIndex === index ? turn(tile) : tile))
    setTurns(previous => previous + 1)
  }
  const reset = () => { setBoard(newTrail()); setTurns(0) }

  return <>
    <div className="mini-metrics"><span>{text('Start: top left', '출발: 왼쪽 위')}</span><span>{text('Finish: bottom right', '도착: 오른쪽 아래')}</span></div>
    <div className="mini-grid mini-grid--three" role="group" aria-label={text('Trail pieces', '길 조각')}>
      {board.map((piece, index) => <button type="button" key={index} className="mini-tile mini-trail-tile" data-connected={connected.has(index)} data-piece={piece}
        disabled={won} aria-label={text(`Piece ${index + 1}`, `${index + 1}번 조각`) + `: ${arms.filter(arm => piece & arm.side).map(arm => text(arm.label[0], arm.label[1])).join(', ')}`}
        onClick={() => rotate(index)}>
        <span className="mini-trail-center" aria-hidden="true" />
        {arms.filter(arm => piece & arm.side).map(arm => <span className={`mini-trail-arm mini-trail-arm--${arm.css}`} key={arm.side} aria-hidden="true" />)}
        {(index === 0 || index === 8) && <small>{index === 0 ? text('Start', '출발') : text('Finish', '도착')}</small>}
      </button>)}
    </div>
    <p className={won ? 'mini-result' : 'mini-status'} role="status">{won ? text(`Trail connected in ${turns} turns!`, `${turns}번 돌려 자전거길을 이었어요!`) : text(`Turns: ${turns}`, `돌린 횟수 ${turns}회`)}</p>
    <button type="button" className="mini-button" onClick={reset}>{text('New trail', '새 길 만들기')}</button>
  </>
}

const sortedTiles = [1, 2, 3, 4, 5, 6, 7, 8, 0]
const adjacent = (first: number, second: number) => Math.abs(Math.floor(first / 3) - Math.floor(second / 3)) + Math.abs(first % 3 - second % 3) === 1
const isSorted = (board: number[]) => board.every((value, index) => value === sortedTiles[index])

function moveTile(board: number[], first: number, second: number) {
  return board.map((tile, index) => index === first ? board[second] : index === second ? board[first] : tile)
}

function newSlide() {
  let board = [...sortedTiles], blank = 8, previous = -1
  for (let step = 0; step < 23; step++) {
    const moves = board.map((_, index) => index).filter(next => next !== previous && adjacent(next, blank))
    const next = moves[Math.floor(Math.random() * moves.length)]
    board = moveTile(board, next, blank)
    previous = blank
    blank = next
  }
  return board
}

export function SlideGame({ text }: MiniGameProps) {
  const [board, setBoard] = useState(newSlide)
  const [moves, setMoves] = useState(0)
  const blank = board.indexOf(0)
  const won = isSorted(board)

  const slide = (index: number) => {
    if (won || !adjacent(index, blank)) return
    setBoard(moveTile(board, index, blank))
    setMoves(previous => previous + 1)
  }
  const reset = () => { setBoard(newSlide()); setMoves(0) }

  return <>
    <div className="mini-metrics"><span>{text('Moves', '이동')} <strong>{moves}</strong></span></div>
    <div className="mini-grid mini-grid--three" role="group" aria-label={text('Number slide puzzle', '숫자 밀기 판')}>
      {board.map((value, index) => value === 0
        ? <span className="mini-tile mini-slide-blank" key={0} aria-label={text('Empty cell', '빈칸')} />
        : <button type="button" className="mini-tile mini-slide-tile" key={value} data-movable={adjacent(index, blank)}
          disabled={won || !adjacent(index, blank)} onClick={() => slide(index)}>{value}</button>)}
    </div>
    {won && <p className="mini-result" role="status">{text(`Solved in ${moves} moves!`, `${moves}번 움직여 풀었어요!`)}</p>}
    <button type="button" className="mini-button" onClick={reset}>{text('New puzzle', '새 퍼즐')}</button>
  </>
}

const questions = [
  { prompt: ['What puts air in a bicycle tire?', '자전거 타이어에 바람을 넣는 도구는?'], choices: [['Bell', '벨'], ['Pump', '공기주입기'], ['Lock', '자물쇠']], correct: 1 },
  { prompt: ['Which river runs through Seoul?', '서울을 가로지르는 강은?'], choices: [['Han River', '한강'], ['Nakdong River', '낙동강'], ['Geum River', '금강']], correct: 0 },
  { prompt: ['What part of your body does a helmet protect?', '헬멧으로 보호하는 부위는?'], choices: [['Hands', '손'], ['Knees', '무릎'], ['Head', '머리']], correct: 2 },
  { prompt: ['Two 500-meter sections make how many meters?', '500m 구간 두 개를 합치면 몇 m일까요?'], choices: [['1,000 m', '1,000m'], ['750 m', '750m'], ['100 m', '100m']], correct: 0 },
  { prompt: ['What do you push with your feet to ride a bike?', '자전거를 움직이려고 발로 밟는 부품은?'], choices: [['Handlebar', '핸들'], ['Pedals', '페달'], ['Seat', '안장']], correct: 1 },
] as const

export function QuizGame({ text }: MiniGameProps) {
  const [step, setStep] = useState(0)
  const [answer, setAnswer] = useState<number | null>(null)
  const [score, setScore] = useState(0)
  const question = questions[step]
  const finished = step === questions.length

  const choose = (index: number) => {
    if (answer !== null) return
    setAnswer(index)
    if (index === question.correct) setScore(previous => previous + 1)
  }
  const next = () => { setStep(previous => previous + 1); setAnswer(null) }
  const reset = () => { setStep(0); setAnswer(null); setScore(0) }

  if (finished) return <>
    <p className="mini-result" role="status">{text(`Quiz complete · ${score}/5 correct`, `퀴즈 완료 · 5문제 중 ${score}문제 정답`)}</p>
    <button type="button" className="mini-button mini-button--primary" onClick={reset}>{text('Play again', '다시 풀기')}</button>
  </>

  const correctChoice = question.choices[question.correct]
  const correctLabel = text(correctChoice[0], correctChoice[1])
  return <>
    <div className="mini-metrics"><span>{text('Question', '문제')} <strong>{step + 1}/5</strong></span><span>{text('Correct', '정답')} <strong>{score}</strong></span></div>
    <h2>{text(question.prompt[0], question.prompt[1])}</h2>
    <div className="mini-quiz-options">{question.choices.map((choice, index) => <button type="button" className="mini-button" key={index}
      disabled={answer !== null} data-correct={answer !== null && question.correct === index} data-chosen={answer === index}
      onClick={() => choose(index)}>{text(choice[0], choice[1])}</button>)}</div>
    {answer !== null && <><p className="mini-status" role="status">{answer === question.correct ? text('Correct!', '정답이에요!') : text(`Correct answer: ${correctLabel}`, `정답은 ${correctLabel}이에요.`)}</p>
      <button type="button" className="mini-button mini-button--primary" onClick={next}>{step === questions.length - 1 ? text('See result', '결과 보기') : text('Next question', '다음 문제')}</button></>}
  </>
}

function newSum() {
  const numbers = shuffled([1, 2, 3, 4, 5, 6, 7, 8, 9])
  const [first, second] = shuffled(numbers)
  return { numbers, target: first + second }
}

export function SumGame({ text }: MiniGameProps) {
  const [challenge, setChallenge] = useState(newSum)
  const [round, setRound] = useState(1)
  const [selected, setSelected] = useState<number[]>([])
  const hasAnswer = selected.length === 2
  const answer = selected.reduce((sum, index) => sum + challenge.numbers[index], 0)
  const solved = hasAnswer && answer === challenge.target
  const finished = round === 5 && solved

  const choose = (index: number) => {
    if (solved) return
    setSelected(previous => previous.includes(index) ? previous.filter(value => value !== index) : [...previous.slice(-1), index])
  }
  const next = () => {
    setRound(finished ? 1 : round + 1)
    setChallenge(newSum())
    setSelected([])
  }

  return <>
    <div className="mini-metrics"><span>{text('Round', '라운드')} <strong>{round}/5</strong></span><span>{text('Target', '목표 합')} <strong>{challenge.target}</strong></span></div>
    <div className="mini-grid mini-grid--three" role="group" aria-label={text('Pick two numbers', '두 숫자 선택')}>
      {challenge.numbers.map((number, index) => <button type="button" className="mini-tile mini-sum-tile" key={number} aria-pressed={selected.includes(index)}
        disabled={solved} onClick={() => choose(index)}>{number}</button>)}
    </div>
    <p className={solved ? 'mini-result' : 'mini-status'} role="status">{
      finished ? text('All five sums solved!', '다섯 라운드를 모두 맞혔어요!')
        : solved ? text(`Correct sum: ${answer}`, `합이 ${answer}, 정답이에요!`)
          : hasAnswer ? text(`Sum: ${answer}. Choose a different pair.`, `합 ${answer} · 다른 두 숫자를 골라 보세요.`)
            : text('Tap two different tiles.', '서로 다른 숫자 칸 두 개를 누르세요.')
    }</p>
    {solved && <button type="button" className="mini-button mini-button--primary" onClick={next}>{finished ? text('Play again', '다시 하기') : text('Next round', '다음 라운드')}</button>}
  </>
}
