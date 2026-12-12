import { useCallback, useEffect, useRef, useState } from 'react'
import { initialSiteLocale } from '../services/siteLocale'
import { siteText } from '../services/tourTranslations'
import { BIKE_IMAGE_PATH } from './BikeMarker'
import './MobileRideGame.css'

type Lane = 0 | 1 | 2
type Phase = 'ready' | 'playing' | 'paused' | 'finished'
type Row = { coin: Lane; cone: Lane; position: number; id: number }
type Ride = { elapsed: number; score: number; lives: number; rows: Row[]; nextRowAt: number; nextId: number }

const LANES = [0, 1, 2] as const
const RIDE_SECONDS = 30
const RIDER_POSITION = .82

function newRide(): Ride {
  return { elapsed: 0, score: 0, lives: 3, rows: [], nextRowAt: .35, nextId: 0 }
}

function advanceRide(ride: Ride, duration: number, lane: Lane): Ride {
  const elapsed = Math.min(RIDE_SECONDS, ride.elapsed + duration)
  const advance = (.34 + elapsed * .005) * (elapsed - ride.elapsed)
  const rows: Row[] = []
  let score = ride.score
  let lives = ride.lives
  for (const row of ride.rows) {
    const position = row.position + advance
    if (position < RIDER_POSITION) rows.push({ ...row, position })
    else if (row.coin === lane) score++
    else if (row.cone === lane) lives--
  }

  let { nextRowAt, nextId } = ride
  if (elapsed >= nextRowAt) {
    const coin = LANES[Math.floor(Math.random() * LANES.length)]
    const cone = LANES[(coin + 1 + Math.floor(Math.random() * 2)) % LANES.length]
    rows.push({ coin, cone, position: -.07, id: nextId++ })
    nextRowAt += .98
  }
  return { elapsed, score, lives: Math.max(0, lives), rows, nextRowAt, nextId }
}

export function MobileRideGame({ onReturn, darkMode }: { onReturn: () => void; darkMode: boolean }) {
  const [locale] = useState(initialSiteLocale)
  const [phase, setPhase] = useState<Phase>('ready')
  const [lane, setLane] = useState<Lane>(1)
  const [ride, setRide] = useState(newRide)
  const currentRide = useRef(ride)
  const currentLane = useRef(lane)
  const text = (en: string, ko: string) => siteText(locale, en, ko)

  const selectLane = useCallback((next: Lane) => {
    currentLane.current = next
    setLane(next)
  }, [])
  const steer = useCallback((direction: -1 | 1) => {
    selectLane(LANES[Math.max(0, Math.min(2, currentLane.current + direction))])
  }, [selectLane])
  const start = () => {
    currentRide.current = newRide()
    setRide(currentRide.current)
    selectLane(1)
    setPhase('playing')
  }

  useEffect(() => {
    if (phase !== 'playing') return
    let frame = 0
    let previousTime: number | null = null
    const tick = (time: number) => {
      const duration = previousTime === null ? 0 : Math.min(.05, (time - previousTime) / 1000)
      previousTime = time
      const next = advanceRide(currentRide.current, duration, currentLane.current)
      currentRide.current = next
      setRide(next)
      if (next.elapsed >= RIDE_SECONDS || next.lives === 0) setPhase('finished')
      else frame = window.requestAnimationFrame(tick)
    }
    const keyDown = (event: KeyboardEvent) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
      event.preventDefault()
      steer(event.key === 'ArrowLeft' ? -1 : 1)
    }
    const pauseWhenHidden = () => { if (document.hidden) setPhase('paused') }
    frame = window.requestAnimationFrame(tick)
    window.addEventListener('keydown', keyDown)
    document.addEventListener('visibilitychange', pauseWhenHidden)
    return () => {
      window.cancelAnimationFrame(frame)
      window.removeEventListener('keydown', keyDown)
      document.removeEventListener('visibilitychange', pauseWhenHidden)
    }
  }, [phase, steer])

  const timeLeft = Math.ceil(RIDE_SECONDS - ride.elapsed)
  const laneLabels = [text('Left lane', '왼쪽 차선'), text('Middle lane', '가운데 차선'), text('Right lane', '오른쪽 차선')]
  return <main className={`mobile-ride${darkMode ? ' mobile-ride--dark' : ''}`}>
    <div className="mobile-ride-shell">
      <header className="mobile-ride-header">
        <h1>{text('Han River ride', '한강 라이딩')}</h1>
        <button type="button" className="mobile-ride-return" onClick={onReturn}>{text('Game list', '게임 목록')}</button>
      </header>
      <dl className="mobile-ride-stats">
        <div><dt>{text('Coins', '코인')}</dt><dd>{ride.score}</dd></div>
        <div><dt>{text('Time left', '남은 시간')}</dt><dd>{timeLeft}<span>{text(' s', '초')}</span></dd></div>
        <div><dt>{text('Lives', '남은 기회')}</dt><dd>{ride.lives}<span> / 3</span></dd></div>
      </dl>
      <div className="mobile-ride-board">
        <div className="mobile-ride-road" aria-hidden="true">
          <span className="mobile-ride-lane-divider" /><span className="mobile-ride-lane-divider" />
          {ride.rows.map(row => <div key={row.id} className="mobile-ride-row" style={{ transform: `translateY(${100 * row.position}%)` }}>
            <span className="mobile-ride-coin" style={{ left: `${(row.coin + .5) * 100 / 3}%` }}>✦</span>
            <span className="mobile-ride-cone" style={{ left: `${(row.cone + .5) * 100 / 3}%` }} />
          </div>)}
          <img className="mobile-ride-bike" alt="" src={BIKE_IMAGE_PATH} style={{ left: `${(lane + .5) * 100 / 3}%` }} />
        </div>
        <div className="mobile-ride-lanes" role="group" aria-label={text('Select a lane', '차선 선택')}>
          {LANES.map(index => <button type="button" key={index} disabled={phase !== 'playing'} aria-pressed={lane === index} aria-label={laneLabels[index]} onClick={() => selectLane(index)} />)}
        </div>
        {phase !== 'playing' && <div className="mobile-ride-message">
          {phase === 'ready' && <p>{text('Tap a lane to collect coins. Avoid the cones.', '차선을 눌러 코인을 모으고 주황색 고깔을 피하세요.')}</p>}
          {phase === 'paused' && <strong>{text('Paused', '일시 정지')}</strong>}
          {phase === 'finished' && <><strong role="status">{text(`Ride over · ${ride.score} coins`, `라이딩 종료 · 코인 ${ride.score}개`)}</strong><p>{ride.lives ? text('You rode for 30 seconds.', '30초를 완주했어요.') : text('You ran out of chances.', '기회를 모두 사용했어요.')}</p></>}
          <button type="button" className="mobile-ride-primary" onClick={phase === 'paused' ? () => setPhase('playing') : start}>
            {phase === 'ready' ? text('Start ride', '라이딩 시작') : phase === 'paused' ? text('Resume', '계속하기') : text('Play again', '다시 하기')}
          </button>
        </div>}
      </div>
      <div className="mobile-ride-controls">
        <button type="button" disabled={phase !== 'playing'} aria-label={text('Move left', '왼쪽으로 이동')} onClick={() => steer(-1)}>←</button>
        <button type="button" disabled={phase !== 'playing'} onClick={() => setPhase('paused')}>{text('Pause', '일시 정지')}</button>
        <button type="button" disabled={phase !== 'playing'} aria-label={text('Move right', '오른쪽으로 이동')} onClick={() => steer(1)}>→</button>
      </div>
    </div>
  </main>
}
