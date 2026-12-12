import { useEffect, useState } from 'react'
import { initialSiteLocale } from '../../services/siteLocale'
import { MobileRideGame } from '../MobileRideGame'
import { CoinTapGame, DistanceGame, ReactionGame, SequenceGame } from './ArcadeGames'
import { PairsGame, QuizGame, SlideGame, SumGame, TrailGame } from './PuzzleGames'
import { gameText, MOBILE_GAMES, readMobileGame, type MobileGameId } from './gameCatalog'
import './MiniGameHub.css'

const GAMES = {
  'coin-tap': CoinTapGame,
  pairs: PairsGame,
  sequence: SequenceGame,
  reaction: ReactionGame,
  distance: DistanceGame,
  trail: TrailGame,
  slide: SlideGame,
  quiz: QuizGame,
  sum: SumGame,
}

export function MiniGameHub({ onReturn, darkMode }: { onReturn: () => void; darkMode: boolean }) {
  const [selected, setSelected] = useState(readMobileGame)
  const [locale] = useState(initialSiteLocale)
  const text = gameText(locale)
  const selectedGame = MOBILE_GAMES.find(game => game.id === selected)
  const Game = selected && selected !== 'han-river' ? GAMES[selected] : null

  useEffect(() => {
    const restoreSelection = () => setSelected(readMobileGame())
    window.addEventListener('popstate', restoreSelection)
    return () => window.removeEventListener('popstate', restoreSelection)
  }, [])

  const openGame = (id: MobileGameId) => {
    const url = new URL(window.location.href)
    url.searchParams.set('game', id)
    window.history.pushState(null, '', url)
    setSelected(id)
    window.scrollTo(0, 0)
  }
  const showLibrary = () => {
    const url = new URL(window.location.href)
    url.searchParams.delete('game')
    window.history.replaceState(null, '', url)
    setSelected(null)
    window.scrollTo(0, 0)
  }

  if (selected === 'han-river') return <MobileRideGame onReturn={showLibrary} darkMode={darkMode} />

  const title = selectedGame ? text(selectedGame.title[0], selectedGame.title[1]) : text('Mobile games', '모바일 게임')
  return <main className={`mini-games${selectedGame ? ' mini-games--playing' : ''}${darkMode ? ' mini-games--dark' : ''}`}>
    <div className="mini-games-shell">
      <header className="mini-games-header">
        <div><h1>{title}</h1><p>{selectedGame ? text(selectedGame.description[0], selectedGame.description[1]) : text('Pick a game to play.', '10가지 게임 중 하나를 골라 보세요.')}</p></div>
        <button type="button" className="mini-button" onClick={selected ? showLibrary : onReturn}>
          {selected ? text('Game list', '게임 목록') : text('Back to map', '지도로')}
        </button>
      </header>
      {selectedGame && Game
        ? <section className="mini-game-panel" aria-label={title}><Game key={selected} text={text} /></section>
        : <ul className="mini-games-grid" aria-label={text('Choose a game', '게임 선택')}>
          {MOBILE_GAMES.map(game => <li key={game.id}>
            <button type="button" className={`mini-game-card mini-game-card--${game.tone}`} data-game={game.id} onClick={() => openGame(game.id)}>
              <span className="mini-game-card-icon" aria-hidden="true">{game.icon}</span>
              <strong>{text(game.title[0], game.title[1])}</strong>
              <small>{text(game.description[0], game.description[1])}</small>
            </button>
          </li>)}
        </ul>}
    </div>
  </main>
}
