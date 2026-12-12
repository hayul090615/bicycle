import { useEffect, useRef, useState } from 'react'
import type { MiniGameProps } from './gameCatalog'

const COIN_SECONDS = 15
const COIN_CELLS = Array.from({ length: 9 }, (_, index) => index)
const sequencePads = [0, 1, 2, 3] as const
const randomPad = () => sequencePads[Math.floor(Math.random() * sequencePads.length)]

export function CoinTapGame({ text }: MiniGameProps) {
  const [endAt, setEndAt] = useState<number | null>(null)
  const [seconds, setSeconds] = useState(COIN_SECONDS)
  const [round, setRound] = useState({ target: 4, score: 0 })
  const playing = endAt !== null && seconds > 0
  const finished = endAt !== null && seconds === 0

  useEffect(() => {
    if (endAt === null) return
    const update = () => {
      const left = Math.max(0, Math.ceil((endAt - performance.now()) / 1000))
      setSeconds(left)
      if (left === 0) window.clearInterval(interval)
    }
    const interval = window.setInterval(update, 100)
    return () => window.clearInterval(interval)
  }, [endAt])

  const start = () => {
    setRound({ target: Math.floor(Math.random() * COIN_CELLS.length), score: 0 })
    setSeconds(COIN_SECONDS)
    setEndAt(performance.now() + COIN_SECONDS * 1000)
  }
  const tap = (index: number) => {
    if (endAt === null || performance.now() >= endAt) return
    const offset = 1 + Math.floor(Math.random() * (COIN_CELLS.length - 1))
    setRound(current => current.target === index
      ? { target: (index + offset) % COIN_CELLS.length, score: current.score + 1 }
      : current)
  }

  return <>
    <div className="mini-metrics"><span>{text('Coins', '코인')} <strong>{round.score}</strong></span><span>{text('Time left', '남은 시간')} <strong>{seconds}{text('s', '초')}</strong></span></div>
    <div className="mini-grid mini-grid--three" role="group" aria-label={text('Coin board', '코인 판')}>
      {COIN_CELLS.map(index => <button type="button" key={index} className="mini-tile mini-coin-cell" data-coin={playing && round.target === index}
        aria-label={playing && round.target === index ? text(`Coin in cell ${index + 1}`, `${index + 1}번 칸 코인`) : text(`Empty cell ${index + 1}`, `${index + 1}번 빈칸`)}
        disabled={!playing} onClick={() => tap(index)}>{playing && round.target === index ? '✦' : '·'}</button>)}
    </div>
    {finished && <p className="mini-result" role="status">{text(`Time is up · ${round.score} coins`, `시간 종료 · 코인 ${round.score}개`)}</p>}
    {!playing && <button type="button" className="mini-button mini-button--primary" onClick={start}>{finished ? text('Play again', '다시 하기') : text('Start', '시작하기')}</button>}
  </>
}

type SequencePhase = 'ready' | 'watch' | 'repeat' | 'lost' | 'won'

export function SequenceGame({ text }: MiniGameProps) {
  const [sequence, setSequence] = useState<number[]>([])
  const [phase, setPhase] = useState<SequencePhase>('ready')
  const [flash, setFlash] = useState(0)
  const [entered, setEntered] = useState(0)
  const lit = phase === 'watch' && flash % 2 === 0 ? sequence[flash / 2] : null

  useEffect(() => {
    if (phase !== 'watch') return
    const timeout = window.setTimeout(() => {
      if (flash + 1 === sequence.length * 2) setPhase('repeat')
      else setFlash(flash + 1)
    }, flash % 2 === 0 ? 540 : 260)
    return () => window.clearTimeout(timeout)
  }, [flash, phase, sequence.length])

  const showSequence = (next: number[]) => {
    setSequence(next)
    setEntered(0)
    setFlash(0)
    setPhase('watch')
  }
  const press = (pad: number) => {
    if (phase !== 'repeat') return
    if (pad !== sequence[entered]) setPhase('lost')
    else if (entered + 1 < sequence.length) setEntered(entered + 1)
    else if (sequence.length === 6) setPhase('won')
    else showSequence([...sequence, randomPad()])
  }
  const playing = phase === 'watch' || phase === 'repeat'
  const message = {
    ready: text('Remember the order of the numbers.', '불이 들어온 숫자의 순서를 기억하세요.'),
    watch: lit === null ? text('Watch the numbers', '숫자를 보세요') : text(`Showing ${lit + 1}`, `${lit + 1}번 표시 중`),
    repeat: text(`Your turn · ${entered}/${sequence.length}`, `따라 누르세요 · ${entered}/${sequence.length}`),
    lost: text('That was a different number.', '다른 숫자를 눌렀어요.'),
    won: text('You remembered all six numbers!', '숫자 여섯 개의 순서를 모두 맞혔어요!'),
  }[phase]

  return <>
    <p className="mini-status" data-phase={phase} role="status">{message}</p>
    <div className="mini-grid mini-grid--two" role="group" aria-label={text('Sequence pads', '순서 기억 숫자판')}>
      {sequencePads.map(pad => <button type="button" key={pad} className="mini-tile mini-sequence-pad" data-pad={pad} data-lit={lit === pad}
        disabled={phase !== 'repeat'} onClick={() => press(pad)}>{pad + 1}</button>)}
    </div>
    {!playing && <button type="button" className="mini-button mini-button--primary" onClick={() => showSequence([randomPad(), randomPad()])}>{phase === 'ready' ? text('Start', '시작하기') : text('Play again', '다시 하기')}</button>}
  </>
}

type ReactionPhase = 'ready' | 'waiting' | 'go' | 'early' | 'result'

export function ReactionGame({ text }: MiniGameProps) {
  const [phase, setPhase] = useState<ReactionPhase>('ready')
  const [results, setResults] = useState<number[]>([])
  const goTime = useRef(0)

  useEffect(() => {
    if (phase !== 'waiting') return
    const timeout = window.setTimeout(() => {
      goTime.current = performance.now()
      setPhase('go')
    }, 1100 + Math.random() * 2200)
    return () => window.clearTimeout(timeout)
  }, [phase])

  const finished = results.length === 3
  const tap = () => {
    if (phase === 'waiting') setPhase('early')
    else if (phase === 'go') {
      const time = Math.round(performance.now() - goTime.current)
      setResults(previous => [...previous, time])
      setPhase('result')
    } else {
      if (finished) setResults([])
      setPhase('waiting')
    }
  }
  const instructions = {
    ready: text('Tap to get ready', '눌러서 준비하기'),
    waiting: text('Wait…', '기다리세요…'),
    go: text('Tap now!', '지금 누르세요!'),
    early: text('Too early · try again', '너무 빨랐어요 · 다시 시도'),
    result: finished ? text('Play again', '다시 하기') : text('Next attempt', '다음 도전'),
  }[phase]

  return <>
    <div className="mini-metrics"><span>{text('Attempts', '도전')} <strong>{results.length}/3</strong></span>
      <span>{text('Fastest', '최고 기록')} <strong>{results.length ? `${Math.min(...results)} ms` : '—'}</strong></span></div>
    <button type="button" className="mini-reaction-pad" data-phase={phase} onClick={tap}>{instructions}</button>
    {phase === 'result' && <p className="mini-result" role="status">{text(`Reaction time: ${results.at(-1)} ms`, `반응 시간 ${results.at(-1)}ms`)}</p>}
  </>
}

const distanceTargets = [27, 64, 39, 76, 51]
const DISTANCE_TOLERANCE = 9
type DistancePhase = 'ready' | 'moving' | 'result' | 'finished'

export function DistanceGame({ text }: MiniGameProps) {
  const [phase, setPhase] = useState<DistancePhase>('ready')
  const [attempt, setAttempt] = useState(0)
  const [score, setScore] = useState(0)
  const [position, setPosition] = useState(0)
  const [hit, setHit] = useState(false)
  const latestPosition = useRef(0)
  const target = distanceTargets[attempt]

  useEffect(() => {
    if (phase !== 'moving') return
    const start = performance.now()
    let frame = 0
    const tick = (time: number) => {
      const travel = ((time - start) / 11) % 200
      latestPosition.current = travel <= 100 ? travel : 200 - travel
      setPosition(latestPosition.current)
      frame = window.requestAnimationFrame(tick)
    }
    frame = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(frame)
  }, [phase])

  const advance = () => {
    if (phase === 'moving') {
      const success = Math.abs(latestPosition.current - target) <= DISTANCE_TOLERANCE
      setHit(success)
      if (success) setScore(previous => previous + 1)
      setPhase(attempt + 1 === distanceTargets.length ? 'finished' : 'result')
      return
    }
    if (phase === 'finished') { setAttempt(0); setScore(0) }
    if (phase === 'result') setAttempt(previous => previous + 1)
    latestPosition.current = 0
    setPosition(0)
    setPhase('moving')
  }

  return <>
    <div className="mini-metrics"><span>{text('Round', '라운드')} <strong>{attempt + 1}/5</strong></span><span>{text('Hits', '성공')} <strong>{score}</strong></span></div>
    <div className="mini-distance-track" aria-hidden="true">
      <span className="mini-distance-zone" style={{ left: `${target - DISTANCE_TOLERANCE}%`, width: `${2 * DISTANCE_TOLERANCE}%` }} />
      <span className="mini-distance-pointer" style={{ left: `${position}%` }} />
    </div>
    {(phase === 'result' || phase === 'finished') && <p className="mini-result" role="status">{hit ? text('Inside the target!', '목표 구간에 맞혔어요!') : text('Outside the target.', '목표 구간을 벗어났어요.')} {phase === 'finished' && text(`Final score: ${score}/5`, `최종 점수 ${score}/5`)}</p>}
    <button type="button" className="mini-button mini-button--primary" data-phase={phase} onClick={advance}>
      {phase === 'moving' ? text('Stop', '멈추기') : phase === 'result' ? text('Next round', '다음 라운드') : phase === 'finished' ? text('Play again', '다시 하기') : text('Start', '시작하기')}
    </button>
  </>
}
