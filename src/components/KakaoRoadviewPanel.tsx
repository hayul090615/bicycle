import { siteText } from '../services/tourTranslations'
import type { SiteLocale } from '../services/siteLocale'
/**
 * 선택한 위치의 거리 사진을 가져온다. 휴대폰에서는 전체화면으로 열고, 나침반과 파란 길, 도착 버튼을 연결한다.
 */
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { kakaoRoadviewUrl, loadKakaoMaps, type KakaoMapsApi, type KakaoRoadview, type KakaoRoadviewClient } from '../services/kakaoMaps'
import type { LonLat } from '../services/bikeRoute'
import { RoadviewRouteRibbon } from './RoadviewRouteRibbon'
import { RoadviewCompass } from './RoadviewCompass'
import { RoadviewDestinationControl } from './RoadviewDestinationControl'
import { RoadviewDirections, type RoadviewDirection } from './RoadviewDirections'
import { findRoadviewPanorama } from '../services/roadviewPanoramas'
import type { RouteElevationPoint } from '../services/routeConditions'
import './KakaoRoadviewPanel.css'

export interface KakaoRoadviewPanelProps {
  target: { lat: number; lng: number }
  locale: SiteLocale
  onClose: () => void
  onPositionChange: (position: { lat: number; lng: number }) => void
  routePath: LonLat[] | null
  destination: { lat: number; lng: number } | null
  terrainPath: LonLat[] | null
  elevationProfile: RouteElevationPoint[]
  directions: RoadviewDirection[]
  onDestinationArrival: (explicit?: boolean) => void
}

type RoadviewStatus = 'loading' | 'ready' | 'empty' | 'error'
const MOBILE_ROADVIEW_QUERY = '(max-width: 700px), (hover: none) and (pointer: coarse)'

export function KakaoRoadviewPanel({ target, locale, onClose, onPositionChange, routePath, destination, terrainPath, elevationProfile, directions, onDestinationArrival }: KakaoRoadviewPanelProps) {
  // useRef는 지도 객체나 이전 값을 기억하는 상자다. current를 바꿔도 화면을 다시 그리지는 않는다.
  const anchorRef = useRef<HTMLSpanElement>(null)
  const panelRef = useRef<HTMLElement>(null)
  const hostRef = useRef<HTMLDivElement>(null)
  const roadviewRef = useRef<KakaoRoadview | null>(null)
  const clientRef = useRef<KakaoRoadviewClient | null>(null)
  const apiRef = useRef<KakaoMapsApi | null>(null)
  const confirmedPanoRef = useRef<number | null>(null)
  const requestRef = useRef(0)
  const positionCallbackRef = useRef(onPositionChange)
  // useState는 화면에 필요한 값을 기억한다. set으로 시작하는 함수를 부르면 새 값으로 화면도 바뀐다.
  const [status, setStatus] = useState<RoadviewStatus>('loading')
  const [retry, setRetry] = useState(0)
  const [expanded, setExpanded] = useState(false)
  // 동일한 포털 DOM을 지도와 body 사이에서 옮겨 전체화면 전환 때 SDK를 보존한다.
  const [portalLayer] = useState(() => {
    const layer = document.createElement('div')
    layer.className = 'tour-roadview-layer'
    return layer
  })
  const openerRef = useRef(document.activeElement instanceof HTMLElement ? document.activeElement : null)
  const titleId = useId()
  const viewerId = useId()

  // 화면이 열리거나 대괄호 안의 값이 바뀌면 실행한다. return 안의 함수는 이전 작업을 정리할 때 실행된다.
  useLayoutEffect(() => {
    const stage = anchorRef.current?.closest('.tour-map-stage') ?? anchorRef.current?.parentElement
    if (!stage) return
    const focused = document.activeElement instanceof HTMLElement && portalLayer.contains(document.activeElement)
      ? document.activeElement : null
    portalLayer.classList.toggle('tour-roadview-layer--fullscreen', expanded)
    // Moving this same container preserves React's portal subtree and the SDK panorama.
    const parent = expanded ? document.body : stage
    if (portalLayer.parentElement !== parent) parent.appendChild(portalLayer)
    if (focused?.isConnected) focused.focus({ preventScroll: true })
  }, [expanded, portalLayer])

  useLayoutEffect(() => {
    const screen = anchorRef.current?.closest('.tour-screen')
    if (!screen) return
    const syncTheme = () => portalLayer.classList.toggle('tour-screen--dark', screen.classList.contains('tour-screen--dark'))
    syncTheme()
    const observer = new MutationObserver(syncTheme)
    observer.observe(screen, { attributes: true, attributeFilter: ['class'] })
    return () => observer.disconnect()
  }, [portalLayer])

  useLayoutEffect(() => {
    const media = window.matchMedia(MOBILE_ROADVIEW_QUERY)
    const change = () => roadviewRef.current?.relayout()
    media.addEventListener('change', change)
    return () => media.removeEventListener('change', change)
  }, [])

  useLayoutEffect(() => {
    if (!expanded) return
    const previousOverflow = document.body.style.getPropertyValue('overflow')
    const previousPriority = document.body.style.getPropertyPriority('overflow')
    const background = new Map<HTMLElement, boolean>()
    const lockBackground = () => {
      for (const child of document.body.children) {
        if (!(child instanceof HTMLElement) || child === portalLayer || child.classList.contains('tour-arrival-overlay') || /^(SCRIPT|STYLE|LINK)$/.test(child.tagName)) continue
        if (!background.has(child)) background.set(child, child.inert)
        child.inert = true
      }
    }
    document.body.style.setProperty('overflow', 'hidden')
    lockBackground()
    const observer = new MutationObserver(lockBackground)
    observer.observe(document.body, { childList: true })
    const handleKey = (event: KeyboardEvent) => {
      if (document.querySelector('.tour-arrival-overlay')) return
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        setExpanded(false)
        return
      }
      if (event.key !== 'Tab') return
      const controls = [...portalLayer.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
        .filter(node => node.getClientRects().length && !node.closest('[inert]') && getComputedStyle(node).visibility !== 'hidden')
      const first = controls[0]
      const last = controls[controls.length - 1]
      const active = document.activeElement
      if (!first || !last) {
        event.preventDefault()
        panelRef.current?.focus({ preventScroll: true })
      } else if (!controls.includes(active as HTMLElement) || (event.shiftKey ? active === first : active === last)) {
        event.preventDefault()
        ;(event.shiftKey ? last : first).focus({ preventScroll: true })
      }
    }
    document.addEventListener('keydown', handleKey, true)
    if (!portalLayer.contains(document.activeElement)) {
      portalLayer.querySelector<HTMLButtonElement>('.tour-roadview-panel__controls button')?.focus({ preventScroll: true })
    }
    return () => {
      observer.disconnect()
      document.removeEventListener('keydown', handleKey, true)
      for (const [node, inert] of background) node.inert = inert
      if (previousOverflow) document.body.style.setProperty('overflow', previousOverflow, previousPriority)
      else document.body.style.removeProperty('overflow')
    }
  }, [expanded, portalLayer])

  useLayoutEffect(() => () => {
    portalLayer.remove()
    const opener = openerRef.current
    const candidates = [opener, ...document.querySelectorAll<HTMLElement>('.tour-map-view-dock .tour-roadview-toggle')]
    candidates.find(node => node?.isConnected && node.getClientRects().length && !node.closest('[inert]'))?.focus({ preventScroll: true })
  }, [portalLayer])

  useEffect(() => { positionCallbackRef.current = onPositionChange }, [onPositionChange])

  useEffect(() => {
    let disposed = false
    let expired = false
    let api: KakaoMapsApi | null = null
    let roadview: KakaoRoadview | null = null
    // 도착 버튼으로 요청한 거리 사진 번호다. 이 번호의 사진이 실제로 열린 뒤에만 축하 문구를 띄운다.
    let expectedPano: number | null = null
    let panoramaReady = false
    const request = ++requestRef.current
    const isCurrent = () => !disposed && !expired && requestRef.current === request
    setStatus('loading')

    // The SDK has no panorama error event; allow a retry if lookup or imagery stalls.
    const timeout = window.setTimeout(() => {
      if (!isCurrent()) return
      expired = true
      setStatus('error')
    }, 25000)

    const fail = () => {
      if (!isCurrent()) return
      expired = true
      window.clearTimeout(timeout)
      setStatus('error')
    }

    // 요청한 사진인지 확인한 다음 촬영 좌표만 상위 지도에 전달한다.
    const reportPosition = () => {
      if (!isCurrent() || !roadview || expectedPano === null) return
      try {
        // Ignore the previous panorama while a newly selected one is loading.
        const panoId = roadview.getPanoId()
        if (!panoramaReady && panoId !== expectedPano) return
        const position = roadview.getPosition()
        const lat = position.getLat()
        const lng = position.getLng()
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return
        panoramaReady = true
        confirmedPanoRef.current = panoId
        window.clearTimeout(timeout)
        setStatus('ready')
        positionCallbackRef.current({ lat, lng })
      } catch {
        fail()
      }
    }
    const trackConfirmedPanorama = () => {
      if (!isCurrent() || !roadview || !panoramaReady) return
      confirmedPanoRef.current = roadview.getPanoId()
    }

    void loadKakaoMaps().then(loadedApi => {
      if (!isCurrent() || !hostRef.current) return
      api = loadedApi
      apiRef.current = loadedApi
      if (!roadviewRef.current) {
        roadviewRef.current = new api.Roadview(hostRef.current)
      }
      if (!clientRef.current) clientRef.current = new api.RoadviewClient()
      roadview = roadviewRef.current
      const client = clientRef.current!
      api.event.addListener(roadview, 'init', reportPosition)
      api.event.addListener(roadview, 'position_changed', reportPosition)
      api.event.addListener(roadview, 'panoid_changed', trackConfirmedPanorama)
      roadview.relayout()
      const position = new api.LatLng(target.lat, target.lng)

      const findPanorama = (radius: number) => {
        void findRoadviewPanorama(api!, position, radius).then(panoId => {
          if (!isCurrent() || !roadview) return
          try {
            if (panoId === null) {
              if (radius === 80) {
                findPanorama(200)
                return
              }
              window.clearTimeout(timeout)
              expired = true
              setStatus('empty')
              return
            }
            expectedPano = panoId
            // Selecting another map point may resolve to the already visible image.
            if (confirmedPanoRef.current === panoId && roadview.getPanoId() === panoId) {
              reportPosition()
              return
            }
            roadview.setPanoId(panoId, position)
          } catch {
            fail()
          }
        }).catch(fail)
      }
      findPanorama(80)
    }).catch(fail)

    return () => {
      disposed = true
      window.clearTimeout(timeout)
      if (api && roadview) {
        api.event.removeListener(roadview, 'init', reportPosition)
        api.event.removeListener(roadview, 'position_changed', reportPosition)
        api.event.removeListener(roadview, 'panoid_changed', trackConfirmedPanorama)
      }
    }
  }, [target.lat, target.lng, retry])

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    let frame = 0
    const relayout = () => {
      window.cancelAnimationFrame(frame)
      frame = window.requestAnimationFrame(() => roadviewRef.current?.relayout())
    }
    const observer = new ResizeObserver(relayout)
    observer.observe(host)
    return () => {
      observer.disconnect()
      window.cancelAnimationFrame(frame)
    }
  }, [])

  const expandLabel = expanded ? (siteText(locale, 'Return to map', '지도로 돌아가기')) : (siteText(locale, 'Full screen', '전체 화면으로 보기'))
  const message = status === 'loading'
    ? (siteText(locale, 'Loading street imagery…', '거리 사진을 불러오는 중…'))
    : status === 'empty'
      ? (siteText(locale, 'No street imagery near this location.', '이 위치 주변에 거리 사진이 없습니다.'))
      : (siteText(locale, 'Street imagery could not be loaded.', '거리 사진을 불러오지 못했습니다.'))

  // 아래 JSX는 화면에 보일 내용이다. 중괄호 안에는 위에서 계산한 값이나 버튼 동작을 넣는다.
  return <>
    <span className="tour-roadview-anchor" ref={anchorRef} aria-hidden="true" />
    {createPortal(<section
    id="tour-roadview-panel"
    ref={panelRef}
    className={`tour-roadview-panel${expanded ? ' tour-roadview-panel--expanded' : ''}${status === 'ready' ? ' tour-roadview-panel--ready' : ''}`}
    role={expanded ? 'dialog' : 'region'}
    aria-modal={expanded || undefined}
    aria-labelledby={titleId}
    tabIndex={-1}
    onKeyDown={event => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      if (expanded) setExpanded(false)
      else onClose()
    }}
  >
    <header className="tour-roadview-panel__header">
      <strong id={titleId}>{siteText(locale, 'Street view', '로드뷰')}</strong>
      <div className="tour-roadview-panel__controls">
        {status === 'ready' && destination && apiRef.current && roadviewRef.current && <RoadviewDestinationControl
          api={apiRef.current} roadview={roadviewRef.current} destination={destination} locale={locale}
          onArrival={() => onDestinationArrival(true)} />}
        <button
          type="button"
          aria-label={expandLabel}
          title={expandLabel}
          aria-pressed={expanded}
          aria-controls={viewerId}
          onClick={() => setExpanded(value => !value)}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            {expanded
              ? <path d="M9 3v6H3m12-6v6h6M3 15h6v6m12-6h-6v6" />
              : <path d="M9 3H3v6m12-6h6v6M3 15v6h6m12-6v6h-6" />}
          </svg>
        </button>
        <button type="button" aria-label={siteText(locale, 'Close street view', '거리뷰 닫기')} title={siteText(locale, 'Close', '닫기')} onClick={onClose}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
        </button>
      </div>
    </header>
    <div className="tour-roadview-panel__body" aria-busy={status === 'loading'}>
      <div id={viewerId} className="tour-roadview-panel__host" ref={hostRef} aria-label={siteText(locale, 'Kakao street panorama', '카카오 거리 파노라마')} />
      {status === 'ready' && apiRef.current && roadviewRef.current && <RoadviewCompass api={apiRef.current} roadview={roadviewRef.current} locale={locale} />}
      {status === 'ready' && destination && apiRef.current && roadviewRef.current && <RoadviewDirections
        api={apiRef.current} roadview={roadviewRef.current} path={routePath} instructions={directions} locale={locale} />}
      {status === 'ready' && destination && routePath && apiRef.current && roadviewRef.current && hostRef.current && <RoadviewRouteRibbon api={apiRef.current} roadview={roadviewRef.current} host={hostRef.current} path={routePath} terrainPath={terrainPath} elevationProfile={elevationProfile} destination={destination} locale={locale} onDestinationArrival={onDestinationArrival} />}
      {status === 'ready' && destination && !routePath && <div className="tour-roadview-route-guide" role="status"><span>{siteText(locale, 'The blue line appears when your bicycle route loads.', '자전거 경로를 불러오면 파란 길이 표시돼요.')}</span></div>}
      {status !== 'ready' && <div className="tour-roadview-panel__status" role="status" aria-live="polite">
        {status === 'loading' && <span className="tour-roadview-panel__spinner" aria-hidden="true" />}
        <p>{message}</p>
        {status !== 'loading' && <>
          <small>{siteText(locale, 'Select another road on the map.', '지도에서 다른 도로를 선택해 보세요.')}</small>
          <button type="button" onClick={() => setRetry(value => value + 1)}>{siteText(locale, 'Retry', '다시 시도')}</button>
          <a href={kakaoRoadviewUrl(target)} target="_blank" rel="noopener noreferrer">{siteText(locale, 'Open in Kakao Map', '카카오맵에서 열기')}</a>
        </>}
      </div>}
    </div>
  </section>, portalLayer)}
  </>
}
