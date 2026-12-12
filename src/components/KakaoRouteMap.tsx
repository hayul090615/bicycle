import type { MapZoomRequest } from '../types/map'
import { amenityMarkerContent, amenityMarkerLabel } from './amenityMarker'
import { siteText } from '../services/tourTranslations'
import type { SiteLocale } from '../services/siteLocale'
/**
 * 카카오 지도에 길과 현재 위치, 선택한 주변 장소를 표시한다. 지도를 옮기면 새 중심을 알려 주변 500m 정보를 다시 찾게 한다.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { getTouristStation, type TouristRoute } from '../data/touristRoutes'
import { hasKakaoMapsKey, loadKakaoMaps, type KakaoMap, type KakaoMapsApi, type KakaoOverlay } from '../services/kakaoMaps'
import type { LonLat } from '../services/bikeRoute'
import type { PublicCamera } from '../services/publicCctv'
import type { NearbyBikeStation } from '../services/nearbyBikes'
import type { RouteAmenity, RouteCondition, RouteElevationPoint, RouteRestaurant } from '../services/routeConditions'
import { routeArrivalConnector, routeArrivalMarker } from '../utils/routeArrival'
import { localizeBikeStationName } from '../utils/localizeBikeStationName'
import { coloredRouteSegments } from '../services/routeGradient'
import { createRouteMotion } from '../services/routeMotion'
import { createCyclistMarker } from './cyclistMarker'
import { SEOUL_BIKE_MAP_BOUNDS_LATLNG, SEOUL_BOUNDARY, SEOUL_BOUNDARY_COLOR, SEOUL_BOUNDARY_WIDTH, SEOUL_BOUNDARY_ACCENT_COLOR, SEOUL_BOUNDARY_ACCENT_WIDTH, SEOUL_AREA_COLOR, SEOUL_AREA_OPACITY, SEOUL_OUTSIDE_MASK, SEOUL_OUTSIDE_DIM_COLOR, SEOUL_OUTSIDE_DIM_OPACITY } from '../data/seoulBoundary'

const MAX_KAKAO_MAP_LEVEL = 11

type MapPoint = { lat: number; lng: number }

/** 경도·위도 값이 유효한 좌표 범위인지 확인한다. */
function isValidLonLat(point: LonLat): boolean {
  const [lng, lat] = point
  return Number.isFinite(lat) && Number.isFinite(lng)
    && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180
}

/** 지도에 그릴 경로의 길이와 각 좌표의 유효성을 확인한다. */
function isValidPath(path: LonLat[] | null): path is LonLat[] {
  return Boolean(path && path.length >= 2 && path.every(isValidLonLat))
}

/** 지도 SDK의 중심 좌표를 읽고 유효하지 않으면 null을 반환한다. */
function readMapCenter(map: KakaoMap): MapPoint | null {
  try {
    const center = map.getCenter()
    const lat = center.getLat()
    const lng = center.getLng()
    return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null
  } catch {
    return null
  }
}

/** 선택 CCTV의 안내와 닫기 동작을 가진 팝업 DOM을 만든다. */
function makeCctvPopup(camera: PublicCamera, locale: SiteLocale, close: () => void) {
  const popup = document.createElement('div')
  popup.className = 'tour-cctv-popup tour-cctv-popup--kakao'
  const heading = document.createElement('strong')
  heading.textContent = camera.purpose || (siteText(locale, 'Public CCTV', '공공 CCTV'))
  const closeButton = document.createElement('button')
  closeButton.type = 'button'
  closeButton.className = 'tour-cctv-popup-close'
  closeButton.setAttribute('aria-label', siteText(locale, 'Close', '닫기'))
  closeButton.textContent = '×'
  closeButton.addEventListener('click', event => {
    event.stopPropagation()
    close()
  })
  const name = document.createElement('div')
  name.textContent = camera.name
  const address = document.createElement('div')
  address.textContent = camera.address || (siteText(locale, 'Address not listed', '주소 정보 없음'))
  const metadata = document.createElement('small')
  metadata.textContent = `${siteText(locale, 'Cameras', '카메라')} ${camera.cameras || '—'} · ${camera.resolution || '—'} · ${camera.direction || '—'}`
  const date = document.createElement('small')
  date.textContent = `${siteText(locale, 'Data date', '자료 기준일')} ${camera.updatedAt || '—'}`
  const notice = document.createElement('small')
  notice.textContent = siteText(locale, 'Public installation record; live video is not provided.', '공개된 설치 위치 정보입니다. 실시간 영상 주소는 제공되지 않습니다.')
  popup.append(closeButton, heading, name, address, metadata, date, notice)
  return popup
}

export function KakaoRouteMap({ route, routePath, elevationProfile, activeStopIndexes, originStopIndex, viaStopIndex, accessPath, accessEstimated, walkPath, amenities, showAmenities, bikeStations, showBikeStations, onMapCenterChange, showRiders, routeConditions, restaurants, showCourse, hasDestination, showRestaurants, showRoadInfo, showCctv, cctvCameras, locationFocusRequest, onLocationFocused, zoomRequest, locale, userLocation, selectedStop, kakaoMapType, roadviewEnabled, roadviewPosition, onSelectRoadview, onSelectStop, destinationPicking, customDestination, onPickDestination, onHoverStop, onFoodGuideOpen, fallback }: {
  route: TouristRoute
  routePath: LonLat[] | null
  elevationProfile: RouteElevationPoint[]
  activeStopIndexes: number[]
  originStopIndex: number | null
  viaStopIndex: number | null
  accessPath: LonLat[] | null
  accessEstimated: boolean
  walkPath: LonLat[] | null
  amenities: RouteAmenity[]
  showAmenities: boolean
  bikeStations: NearbyBikeStation[]
  showBikeStations: boolean
  onMapCenterChange: (center: MapPoint) => void
  showRiders: boolean
  routeConditions: RouteCondition[]
  restaurants: RouteRestaurant[]
  showCourse: boolean
  hasDestination: boolean
  showRestaurants: boolean
  showRoadInfo: boolean
  showCctv: boolean
  cctvCameras: PublicCamera[]
  locationFocusRequest: number
  onLocationFocused: () => void
  zoomRequest: MapZoomRequest | null
  locale: SiteLocale
  userLocation: { lat: number; lng: number; heading?: number; accuracy?: number } | null
  selectedStop: number | null
  kakaoMapType: 'roadmap' | 'skyview'
  roadviewEnabled: boolean
  roadviewPosition: MapPoint | null
  onSelectRoadview: (point: MapPoint) => void
  onSelectStop: (index: number) => void
  destinationPicking: boolean
  customDestination: { lat: number; lng: number } | null
  onPickDestination: (point: { lat: number; lng: number }) => void
  onHoverStop: (index: number | null) => void
  onFoodGuideOpen: (point: LonLat, anchor?: Element, previewOnly?: boolean) => void
  fallback: ReactNode
}) {
  // useRef는 지도 객체나 이전 값을 기억하는 상자다. current를 바꿔도 화면을 다시 그리지는 않는다.
  const host = useRef<HTMLDivElement>(null)
  const mapRef = useRef<KakaoMap | null>(null)
  const apiRef = useRef<KakaoMapsApi | null>(null)
  const routeOverlaysRef = useRef<KakaoOverlay[]>([])
  const accessOverlaysRef = useRef<KakaoOverlay[]>([])
  const walkOverlaysRef = useRef<KakaoOverlay[]>([])
  const conditionOverlaysRef = useRef<KakaoOverlay[]>([])
  const restaurantOverlaysRef = useRef<KakaoOverlay[]>([])
  const cctvOverlaysRef = useRef<KakaoOverlay[]>([])
  const sceneryOverlaysRef = useRef<KakaoOverlay[]>([])
  const userOverlayRef = useRef<KakaoOverlay | null>(null)
  const cityMaskOverlayRef = useRef<KakaoOverlay | null>(null)
  const cityAreaOverlayRef = useRef<KakaoOverlay | null>(null)
  const cityBoundaryAccentOverlayRef = useRef<KakaoOverlay | null>(null)
  const cityBoundaryOverlayRef = useRef<KakaoOverlay | null>(null)
  const destinationOverlayRef = useRef<KakaoOverlay | null>(null)
  const arrivalOverlayRef = useRef<KakaoOverlay | null>(null)
  const arrivalConnectorOverlaysRef = useRef<KakaoOverlay[]>([])
  const roadviewOverlayRef = useRef<KakaoOverlay | null>(null)
  const roadviewSelectionRef = useRef({ enabled: roadviewEnabled, position: roadviewPosition, onSelect: onSelectRoadview })
  roadviewSelectionRef.current = { enabled: roadviewEnabled, position: roadviewPosition, onSelect: onSelectRoadview }
  const activePopupRef = useRef<KakaoOverlay | null>(null)
  const activePopupIdRef = useRef<string | null>(null)
  const lastLocationFocusRequestRef = useRef(0)
  const latestUserLocation = useRef(userLocation)
  latestUserLocation.current = userLocation
  const initialViewSetRef = useRef(false)
  const mapMovedByUser = useRef(false)
  // useState는 화면에 필요한 값을 기억한다. set으로 시작하는 함수를 부르면 새 값으로 화면도 바뀐다.
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  // 같은 입력이면 전에 계산한 값을 다시 쓴다. 대괄호 안의 값이 바뀔 때만 새로 계산한다.
  const points = useMemo(() => route.stops.map(stop => {
    const station = getTouristStation(stop.stationId)
    return { lat: station.lat, lng: station.lng }
  }), [route])
  const safeRoutePath = useMemo(() => isValidPath(routePath) ? routePath : null, [routePath])
  const safeAccessPath = useMemo(() => isValidPath(accessPath) ? accessPath : null, [accessPath])
  const safeWalkPath = useMemo(() => isValidPath(walkPath) ? walkPath : null, [walkPath])
  const linePoints = useMemo(() => safeRoutePath?.map(([lng, lat]) => ({ lat, lng })) ?? points, [safeRoutePath, points])

  // 화면이 열리거나 대괄호 안의 값이 바뀌면 실행한다. return 안의 함수는 이전 작업을 정리할 때 실행된다.
  useEffect(() => {
    let disposed = false
    let timeout = 0
    let mapCreated = false
    let removeMapListeners: (() => void) | undefined
    setStatus('loading')
    void loadKakaoMaps().then(api => {
      if (disposed || !host.current) return
      window.clearTimeout(timeout)
      const location = latestUserLocation.current
      const center = location ?? points[0]
      const map = new api.Map(host.current, {
        center: new api.LatLng(center.lat, center.lng),
        level: location ? 4 : 7,
        mapTypeId: api.MapTypeId.ROADMAP,
        draggable: true,
        scrollwheel: true,
      })
      apiRef.current = api
      mapRef.current = map
      mapCreated = true
      map.setMaxLevel(MAX_KAKAO_MAP_LEVEL)
      cityMaskOverlayRef.current = new api.Polygon({
        map,
        path: SEOUL_OUTSIDE_MASK.geometry.coordinates.map(ring => ring.map(([lng, lat]) => new api.LatLng(lat, lng))),
        strokeWeight: 0,
        strokeColor: SEOUL_OUTSIDE_DIM_COLOR,
        strokeOpacity: 0,
        fillColor: SEOUL_OUTSIDE_DIM_COLOR,
        fillOpacity: SEOUL_OUTSIDE_DIM_OPACITY,
      })
      cityAreaOverlayRef.current = new api.Polygon({
        map,
        path: [SEOUL_BOUNDARY.map(([lng, lat]) => new api.LatLng(lat, lng))],
        strokeWeight: 0,
        strokeColor: SEOUL_AREA_COLOR,
        strokeOpacity: 0,
        fillColor: SEOUL_AREA_COLOR,
        fillOpacity: SEOUL_AREA_OPACITY,
      })
      cityBoundaryAccentOverlayRef.current = new api.Polyline({
        map,
        path: SEOUL_BOUNDARY.map(([lng, lat]) => new api.LatLng(lat, lng)),
        strokeWeight: SEOUL_BOUNDARY_ACCENT_WIDTH,
        strokeColor: SEOUL_BOUNDARY_ACCENT_COLOR,
        strokeOpacity: 1,
        strokeStyle: 'solid',
      })
      cityBoundaryOverlayRef.current = new api.Polyline({
        map,
        path: SEOUL_BOUNDARY.map(([lng, lat]) => new api.LatLng(lat, lng)),
        strokeWeight: SEOUL_BOUNDARY_WIDTH,
        strokeColor: SEOUL_BOUNDARY_COLOR,
        strokeOpacity: 1,
        strokeStyle: 'shortdash',
      })
      let correctingCenter = false
      const constrainCenter = () => {
        if (correctingCenter) return
        const center = readMapCenter(map)
        if (!center) return
        const { lat: centerLat, lng: centerLng } = center
        const location = latestUserLocation.current
        if (location && (location.lat < 37.28 || location.lat > 37.84 || location.lng < 126.62 || location.lng > 127.34)) return
        const lat = Math.max(37.28, Math.min(37.84, centerLat))
        const lng = Math.max(126.62, Math.min(127.34, centerLng))
        if (Math.abs(lat - centerLat) > 1e-6 || Math.abs(lng - centerLng) > 1e-6) {
          correctingCenter = true
          map.setCenter(new api.LatLng(lat, lng))
          window.setTimeout(() => { correctingCenter = false }, 0)
        }
      }
      const markMapMoved = () => { mapMovedByUser.current = true }
      const onTouch = (event: TouchEvent) => { if (event.touches.length > 1) markMapMoved() }
      const mapHost = host.current
      api.event.addListener(map, 'idle', constrainCenter)
      api.event.addListener(map, 'dragstart', markMapMoved)
      mapHost.addEventListener('touchstart', onTouch, { passive: true })
      mapHost.addEventListener('wheel', markMapMoved, { passive: true })
      removeMapListeners = () => {
        api.event.removeListener(map, 'idle', constrainCenter)
        api.event.removeListener(map, 'dragstart', markMapMoved)
        mapHost.removeEventListener('touchstart', onTouch)
        mapHost.removeEventListener('wheel', markMapMoved)
      }
      window.requestAnimationFrame(() => map.relayout())
      setStatus('ready')
    }).catch(error => {
      window.clearTimeout(timeout)
      if (!disposed) {
        console.error('[KakaoRouteMap] Map initialization failed', error)
        setStatus(mapCreated ? 'ready' : 'error')
      }
    })
    timeout = window.setTimeout(() => {
      if (!mapRef.current && !disposed) setStatus('error')
    }, 22000)
    const resizeObserver = host.current ? new ResizeObserver(() => {
      const map = mapRef.current
      const api = apiRef.current
      if (!map) return
      map.relayout()
      const roadview = roadviewSelectionRef.current
      if (api && roadview.enabled && roadview.position) {
        map.setCenter(new api.LatLng(roadview.position.lat, roadview.position.lng))
      }
    }) : null
    if (host.current && resizeObserver) resizeObserver.observe(host.current)
    return () => {
      disposed = true
      window.clearTimeout(timeout)
      removeMapListeners?.()
      resizeObserver?.disconnect()
      routeOverlaysRef.current.forEach(overlay => overlay.setMap(null))
      arrivalConnectorOverlaysRef.current.forEach(overlay => overlay.setMap(null))
      accessOverlaysRef.current.forEach(overlay => overlay.setMap(null))
      conditionOverlaysRef.current.forEach(overlay => overlay.setMap(null))
      restaurantOverlaysRef.current.forEach(overlay => overlay.setMap(null))
      cctvOverlaysRef.current.forEach(overlay => overlay.setMap(null))
      sceneryOverlaysRef.current.forEach(overlay => overlay.setMap(null))
      userOverlayRef.current?.setMap(null)
      cityMaskOverlayRef.current?.setMap(null)
      cityAreaOverlayRef.current?.setMap(null)
      cityBoundaryAccentOverlayRef.current?.setMap(null)
      cityBoundaryOverlayRef.current?.setMap(null)
      destinationOverlayRef.current?.setMap(null)
      arrivalOverlayRef.current?.setMap(null)
      roadviewOverlayRef.current?.setMap(null)
      activePopupRef.current?.setMap(null)
      mapRef.current = null
      apiRef.current = null
      routeOverlaysRef.current = []
      arrivalConnectorOverlaysRef.current = []
      accessOverlaysRef.current = []
      conditionOverlaysRef.current = []
      restaurantOverlaysRef.current = []
      cctvOverlaysRef.current = []
      sceneryOverlaysRef.current = []
      userOverlayRef.current = null
      cityMaskOverlayRef.current = null
      cityAreaOverlayRef.current = null
      cityBoundaryAccentOverlayRef.current = null
      cityBoundaryOverlayRef.current = null
      destinationOverlayRef.current = null
      arrivalOverlayRef.current = null
      roadviewOverlayRef.current = null
      activePopupRef.current = null
      activePopupIdRef.current = null
      mapRef.current = null
      apiRef.current = null
    }
  }, [])

  useEffect(() => {
    const map = mapRef.current
    const api = apiRef.current
    if (!map || !api || status !== 'ready') return
    const reportCenter = () => {
      const center = readMapCenter(map)
      if (center) onMapCenterChange(center)
    }
    reportCenter()
    api.event.addListener(map, 'idle', reportCenter)
    return () => api.event.removeListener(map, 'idle', reportCenter)
  }, [onMapCenterChange, status])

  useEffect(() => {
    const map = mapRef.current
    const api = apiRef.current
    if (!map || !api || status !== 'ready') return
    routeOverlaysRef.current.forEach(overlay => overlay.setMap(null))
    routeOverlaysRef.current = []
    activePopupRef.current?.setMap(null)
    activePopupRef.current = null
    activePopupIdRef.current = null

    const path = linePoints.map(point => new api.LatLng(point.lat, point.lng))
    const casing = new api.Polyline({ map: showCourse ? map : null, path, strokeWeight: 9, strokeColor: '#294c3a', strokeOpacity: .98, strokeStyle: 'solid' })
    routeOverlaysRef.current.push(casing)
    for (const segment of coloredRouteSegments(safeRoutePath ?? [], elevationProfile)) {
      routeOverlaysRef.current.push(new api.Polyline({ map: showCourse ? map : null, path: segment.path.map(([lng, lat]) => new api.LatLng(lat, lng)), strokeWeight: 5, strokeColor: segment.color, strokeOpacity: 1, strokeStyle: 'solid' }))
    }
    routeOverlaysRef.current.push(new api.Polyline({ map: showCourse ? map : null, path, strokeWeight: 2.5, strokeColor: '#294c3a', strokeOpacity: .92, strokeStyle: 'shortdash' }))
    activeStopIndexes.forEach(index => {
      const stop = route.stops[index]
      const label = siteText(locale, stop.place, stop.placeKo)
      const button = document.createElement('button')
      button.type = 'button'
      button.className = `tour-3d-stop-marker kakao-stop-marker${selectedStop === index ? ' is-selected' : ''}${viaStopIndex === index ? ' is-via' : ''}${originStopIndex === index ? ' is-origin' : ''}`
      button.setAttribute('aria-label', `${index + 1}. ${label}`)
      button.title = label
      const number = document.createElement('b')
      number.textContent = String(index + 1)
      const name = document.createElement('span')
      name.textContent = label
      button.append(number, name)
      button.addEventListener('click', event => {
        event.stopPropagation()
        const roadview = roadviewSelectionRef.current
        if (roadview.enabled) roadview.onSelect(points[index])
        else onSelectStop(index)
      })
      button.addEventListener('mouseenter', () => onHoverStop(index))
      button.addEventListener('mouseleave', () => onHoverStop(null))
      button.addEventListener('focus', () => onHoverStop(index))
      button.addEventListener('blur', () => onHoverStop(null))
      routeOverlaysRef.current.push(new api.CustomOverlay({
        map,
        position: new api.LatLng(points[index].lat, points[index].lng),
        content: button,
        clickable: true,
        xAnchor: .5,
        yAnchor: 1,
        zIndex: selectedStop === index ? 10 : 5,
      }))
    })
  }, [activeStopIndexes, elevationProfile, linePoints, locale, onHoverStop, onSelectStop, originStopIndex, points, route, safeRoutePath, selectedStop, showCourse, status, viaStopIndex])

  useEffect(() => { mapMovedByUser.current = false }, [customDestination?.lat, customDestination?.lng, hasDestination, route.id, selectedStop])

  useEffect(() => {
    const map = mapRef.current
    const api = apiRef.current
    if (!map || !api || status !== 'ready' || roadviewSelectionRef.current.enabled || mapMovedByUser.current) return
    if (!hasDestination && selectedStop === null) {
      if (!initialViewSetRef.current && !latestUserLocation.current) {
        const [[south, west], [north, east]] = SEOUL_BIKE_MAP_BOUNDS_LATLNG
        const seoulBounds = new api.LatLngBounds()
        seoulBounds.extend(new api.LatLng(south, west))
        seoulBounds.extend(new api.LatLng(north, east))
        const mobileBottomPadding = window.matchMedia('(max-width: 700px)').matches ? 132 : 56
        map.setBounds(seoulBounds, 56, 56, mobileBottomPadding, 56)
        window.requestAnimationFrame(() => map.relayout())
      }
      initialViewSetRef.current = true
      return
    }
    if (hasDestination && safeRoutePath && safeRoutePath.length > 1) {
      const framed = [
        ...linePoints,
        ...(safeAccessPath ?? []).map(([lng, lat]) => ({ lat, lng })),
        ...(safeWalkPath ?? []).map(([lng, lat]) => ({ lat, lng })),
      ]
      const bounds = new api.LatLngBounds()
      framed.forEach(point => bounds.extend(new api.LatLng(point.lat, point.lng)))
      const bottomPadding = window.matchMedia('(max-width: 700px)').matches ? 280 : 72
      map.setBounds(bounds, 76, 56, bottomPadding, 56)
      window.requestAnimationFrame(() => map.relayout())
      return
    }
    if (customDestination) {
      map.setLevel(3, { animate: false })
      map.setCenter(new api.LatLng(customDestination.lat, customDestination.lng))
      window.requestAnimationFrame(() => map.relayout())
    } else if (selectedStop !== null && points[selectedStop]) {
      map.setLevel(3, { animate: false })
      map.setCenter(new api.LatLng(points[selectedStop].lat, points[selectedStop].lng))
      window.requestAnimationFrame(() => map.relayout())
    } else if (safeAccessPath) {
      const framed = selectedStop === null ? [...linePoints, ...safeAccessPath.map(([lng, lat]) => ({ lng, lat })), ...(safeWalkPath ?? []).map(([lng, lat]) => ({ lng, lat }))] : safeAccessPath.map(([lng, lat]) => ({ lng, lat }))
      const south = Math.min(...framed.map(point => point.lat)), north = Math.max(...framed.map(point => point.lat))
      const west = Math.min(...framed.map(point => point.lng)), east = Math.max(...framed.map(point => point.lng))
      const spanKm = Math.max((north - south) * 111, (east - west) * 88)
      map.setLevel(spanKm > 25 ? 9 : spanKm > 16 ? 8 : spanKm > 10 ? 7 : spanKm > 5 ? 6 : 5, { animate: false })
      map.setCenter(new api.LatLng((south + north) / 2, (west + east) / 2))
    } else {
      const south = Math.min(...linePoints.map(point => point.lat))
      const north = Math.max(...linePoints.map(point => point.lat))
      const west = Math.min(...linePoints.map(point => point.lng))
      const east = Math.max(...linePoints.map(point => point.lng))
      const spanKm = Math.max((north - south) * 111, (east - west) * 88)
      const level = spanKm > 25 ? 9 : spanKm > 16 ? 8 : spanKm > 10 ? 7 : spanKm > 5 ? 6 : 5
      map.setLevel(level, { animate: false })
      map.setCenter(new api.LatLng((south + north) / 2, (west + east) / 2))
    }
  }, [customDestination, hasDestination, linePoints, points, safeAccessPath, safeRoutePath, safeWalkPath, selectedStop, status])

  useEffect(() => {
    const map = mapRef.current
    const api = apiRef.current
    if (!map || !api || status !== 'ready' || (!destinationPicking && !roadviewEnabled)) return
    const onMapClick = (event?: { latLng?: { getLat(): number; getLng(): number } }) => {
      const position = event?.latLng
      if (!position) return
      const point = { lat: position.getLat(), lng: position.getLng() }
      if (roadviewEnabled) onSelectRoadview(point)
      else onPickDestination(point)
    }
    api.event.addListener(map, 'click', onMapClick)
    map.setCursor('crosshair')
    host.current?.classList.add(roadviewEnabled ? 'is-picking-roadview' : 'is-picking-destination')
    return () => {
      api.event.removeListener(map, 'click', onMapClick)
      map.setCursor('default')
      host.current?.classList.remove('is-picking-destination')
      host.current?.classList.remove('is-picking-roadview')
    }
  }, [destinationPicking, onPickDestination, onSelectRoadview, roadviewEnabled, status])

  useEffect(() => {
    const map = mapRef.current
    const api = apiRef.current
    if (!map || !api || status !== 'ready' || !roadviewEnabled) return
    activePopupRef.current?.setMap(null)
    activePopupRef.current = null
    activePopupIdRef.current = null
    map.addOverlayMapTypeId(api.MapTypeId.ROADVIEW)
    const position = roadviewSelectionRef.current.position
    if (position) map.setCenter(new api.LatLng(position.lat, position.lng))
    if (map.getLevel() > 4) map.setLevel(4, { animate: false })
    return () => map.removeOverlayMapTypeId(api.MapTypeId.ROADVIEW)
  }, [roadviewEnabled, status])

  useEffect(() => {
    const map = mapRef.current
    const api = apiRef.current
    if (!map || !api || status !== 'ready') return
    roadviewOverlayRef.current?.setMap(null)
    roadviewOverlayRef.current = null
    if (!roadviewEnabled || !roadviewPosition) return
    const position = new api.LatLng(roadviewPosition.lat, roadviewPosition.lng)
    const marker = document.createElement('span')
    marker.className = 'tour-roadview-map-pin'
    marker.textContent = '📷'
    marker.setAttribute('role', 'img')
    marker.setAttribute('aria-label', siteText(locale, 'Roadview camera location', '로드뷰 촬영 위치'))
    roadviewOverlayRef.current = new api.CustomOverlay({ map, position, content: marker, clickable: true, xAnchor: .5, yAnchor: 1, zIndex: 40 })
    map.setCenter(position)
    return () => {
      roadviewOverlayRef.current?.setMap(null)
      roadviewOverlayRef.current = null
    }
  }, [locale, roadviewEnabled, roadviewPosition, status])

  useEffect(() => {
    const map = mapRef.current
    const api = apiRef.current
    if (!map || !api || status !== 'ready') return
    destinationOverlayRef.current?.setMap(null)
    arrivalOverlayRef.current?.setMap(null)
    destinationOverlayRef.current = null
    arrivalOverlayRef.current = null
    const destinationPoint = customDestination ?? (selectedStop !== null ? points[selectedStop] : null)
    if (destinationPoint) {
      const marker = document.createElement('div')
      marker.className = 'tour-journey-pin tour-journey-pin--destination'
      const pinLabel = document.createElement('span')
      pinLabel.textContent = siteText(locale, 'End', '도착')
      marker.append(pinLabel)
      destinationOverlayRef.current = new api.CustomOverlay({
        map,
        position: new api.LatLng(destinationPoint.lat, destinationPoint.lng),
        content: marker,
        xAnchor: .5,
        yAnchor: 1,
        zIndex: 20,
      })
    }
    const arrivalTarget = destinationPoint ? [destinationPoint.lng, destinationPoint.lat] as LonLat : null
    const arrival = hasDestination ? routeArrivalMarker(safeRoutePath, arrivalTarget) : null
    const arrivalConnector = hasDestination ? routeArrivalConnector(safeRoutePath, arrivalTarget) : null
    if (arrivalConnector) {
      const path = arrivalConnector.map(([lng, lat]) => new api.LatLng(lat, lng))
      arrivalConnectorOverlaysRef.current.push(new api.Polyline({
        map,
        path,
        strokeWeight: 7,
        strokeColor: '#ffffff',
        strokeOpacity: 1,
        strokeStyle: 'shortdash',
      }))
      arrivalConnectorOverlaysRef.current.push(new api.Polyline({
        map,
        path,
        strokeWeight: 3,
        strokeColor: '#e33d3d',
        strokeOpacity: 1,
        strokeStyle: 'shortdash',
      }))
    }
    if (arrival) {
      const arrow = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
      arrow.setAttribute('class', 'tour-route-end-arrow')
      arrow.setAttribute('viewBox', '0 0 20 20')
      arrow.setAttribute('aria-hidden', 'true')
      arrow.style.setProperty('--route-bearing', `${arrival.bearing}deg`)
      const arrowHead = document.createElementNS('http://www.w3.org/2000/svg', 'path')
      arrowHead.setAttribute('d', 'M10 1 L19 19 L10 14.5 L1 19 Z')
      arrow.append(arrowHead)
      const arrowWrapper = document.createElement('span')
      arrowWrapper.className = 'tour-route-end-icon-wrap'
      arrowWrapper.append(arrow)
      arrivalOverlayRef.current = new api.CustomOverlay({
        map,
        position: new api.LatLng(arrival.point[1], arrival.point[0]),
        content: arrowWrapper,
        xAnchor: .5,
        yAnchor: .05,
        zIndex: 21,
      })
    }
    return () => {
      destinationOverlayRef.current?.setMap(null)
      arrivalOverlayRef.current?.setMap(null)
      arrivalConnectorOverlaysRef.current.forEach(overlay => overlay.setMap(null))
      arrivalConnectorOverlaysRef.current = []
      destinationOverlayRef.current = null
      arrivalOverlayRef.current = null
    }
  }, [customDestination, hasDestination, locale, points, safeRoutePath, selectedStop, status])

  useEffect(() => {
    const map = mapRef.current
    if (!map || status !== 'ready') return
    routeOverlaysRef.current.forEach(overlay => overlay.setMap(showCourse ? map : null))
  }, [showCourse, status])

  useEffect(() => {
    const map = mapRef.current
    const api = apiRef.current
    if (!map || !api || status !== 'ready' || (roadviewEnabled && !showCctv) || !locationFocusRequest || locationFocusRequest === lastLocationFocusRequestRef.current || !userLocation) return
    lastLocationFocusRequestRef.current = locationFocusRequest
    map.setLevel(4, { animate: false })
    map.setCenter(new api.LatLng(userLocation.lat, userLocation.lng))
    window.requestAnimationFrame(() => map.relayout())
    onLocationFocused()
  }, [locationFocusRequest, onLocationFocused, roadviewEnabled, showCctv, status, userLocation])

  useEffect(() => {
    const map = mapRef.current
    if (!map || status !== 'ready' || !zoomRequest) return
    mapMovedByUser.current = true
    const level = Math.max(1, Math.min(MAX_KAKAO_MAP_LEVEL, map.getLevel() - zoomRequest.delta))
    map.setLevel(level, { animate: false })
  }, [status, zoomRequest])

  useEffect(() => {
    const map = mapRef.current, api = apiRef.current
    if (!map || !api || status !== 'ready') return
    accessOverlaysRef.current.forEach(overlay => overlay.setMap(null))
    accessOverlaysRef.current = []
    if (!showCourse || safeRoutePath || !safeAccessPath) return
    const path = safeAccessPath.map(([lng, lat]) => new api.LatLng(lat, lng))
    accessOverlaysRef.current.push(new api.Polyline({ map, path, strokeWeight: 9, strokeColor: '#ffffff', strokeOpacity: .98, strokeStyle: 'solid' }))
    accessOverlaysRef.current.push(new api.Polyline({ map, path, strokeWeight: 5, strokeColor: '#ffffff', strokeOpacity: 1, strokeStyle: accessEstimated ? 'shortdash' : 'solid' }))
  }, [accessEstimated, safeAccessPath, safeRoutePath, showCourse, status])

  useEffect(() => {
    const map = mapRef.current
    const api = apiRef.current
    walkOverlaysRef.current.forEach(overlay => overlay.setMap(null))
    walkOverlaysRef.current = []
    if (!map || !api || status !== 'ready' || !showCourse || !safeWalkPath) return
    const path = safeWalkPath.map(([lng, lat]) => new api.LatLng(lat, lng))
    walkOverlaysRef.current.push(new api.Polyline({ map, path, strokeWeight: 8, strokeColor: '#ffffff', strokeOpacity: 1, strokeStyle: 'solid' }))
    walkOverlaysRef.current.push(new api.Polyline({ map, path, strokeWeight: 4, strokeColor: '#e33d3d', strokeOpacity: 1, strokeStyle: 'shortdash' }))
    return () => { walkOverlaysRef.current.forEach(overlay => overlay.setMap(null)); walkOverlaysRef.current = [] }
  }, [safeWalkPath, showCourse, status])

  useEffect(() => {
    const map = mapRef.current
    const api = apiRef.current
    if (!map || !api || status !== 'ready') return
    sceneryOverlaysRef.current.forEach(overlay => overlay.setMap(null))
    sceneryOverlaysRef.current = []
    if (!showCourse) return
    const path = safeRoutePath?.map(([lng, lat]) => ({ lat, lng })) ?? points
    const riderOverlays: Array<{ overlay: KakaoOverlay; phase: number; person: HTMLElement }> = []
    let riderFrame = 0
    if (showRiders) {
      const lonLatPath = path.map(point => [point.lng, point.lat] as LonLat)
      const motion = createRouteMotion(lonLatPath)
      const routeLength = motion?.lengthMeters ?? 0
      const riderCount = Math.max(8, Math.min(14, Math.round(routeLength / 1400)))
      Array.from({ length: riderCount }, (_, index) => {
        const position = motion?.pointAt(index / riderCount).point
        return position ? { lat: position[1], lng: position[0] } : null
      }).filter((point): point is MapPoint => point !== null).forEach((point, index) => {
        const person = createCyclistMarker(index, locale)
        person.style.width = '38px'
        person.style.height = '60px'
        const overlay = new api.CustomOverlay({ map, position: new api.LatLng(point.lat, point.lng), content: person, xAnchor: .5, yAnchor: 1, zIndex: 4 })
        sceneryOverlaysRef.current.push(overlay)
        riderOverlays.push({ overlay, phase: index / riderCount, person })
      })
      if (motion && riderOverlays.length) {
        const startedAt = performance.now()
        let lastUpdate = 0
        const moveRiders = (now: number) => {
          if (now - lastUpdate < 45) { riderFrame = window.requestAnimationFrame(moveRiders); return }
          lastUpdate = now
          const traveled = (now - startedAt) / 1000 * 3.2 / motion.lengthMeters
          riderOverlays.forEach(({ overlay, phase, person }) => {
            const position = motion.pointAt(traveled + phase)
            overlay.setPosition?.(new api.LatLng(position.point[1], position.point[0]))
            person.style.setProperty('--rider-heading', `${position.bearing}deg`)
          })
          riderFrame = window.requestAnimationFrame(moveRiders)
        }
        riderFrame = window.requestAnimationFrame(moveRiders)
      }
    }
    return () => {
      window.cancelAnimationFrame(riderFrame)
      sceneryOverlaysRef.current.forEach(overlay => overlay.setMap(null))
      sceneryOverlaysRef.current = []
    }
  }, [locale, points, safeRoutePath, showCourse, showRiders, status])

  useEffect(() => {
    const map = mapRef.current
    const api = apiRef.current
    if (!map || !api || status !== 'ready') return
    conditionOverlaysRef.current.forEach(overlay => overlay.setMap(null))
    conditionOverlaysRef.current = showRoadInfo ? routeConditions.map(condition => {
      const signal = condition.kind === 'signal'
      const label = signal
        ? siteText(locale, 'Mapped signal · not live', '지도에 기록된 신호등 · 실시간 아님')
        : `${condition.kind === 'uphill' ? (siteText(locale, 'Uphill', '오르막')) : (siteText(locale, 'Downhill', '내리막'))} ${condition.grade}%`
      const marker = document.createElement('div')
      marker.className = `tour-road-event tour-road-event--${condition.kind} kakao-road-event`
      marker.setAttribute('role', 'img')
      marker.setAttribute('aria-label', label)
      marker.title = label
      if (condition.kind !== 'signal') marker.textContent = `${condition.kind === 'uphill' ? '↗' : '↘'} ${condition.grade}%`
      return new api.CustomOverlay({
        map,
        position: new api.LatLng(condition.lat, condition.lng),
        content: marker,
        xAnchor: .5,
        yAnchor: .5,
        zIndex: 6,
      })
    }) : []
    return () => {
      conditionOverlaysRef.current.forEach(overlay => overlay.setMap(null))
      conditionOverlaysRef.current = []
    }
  }, [locale, routeConditions, showRoadInfo, status])

  useEffect(() => {
    const map = mapRef.current
    const api = apiRef.current
    if (!map || !api || status !== 'ready') return
    if (!showBikeStations) return
    const overlays = bikeStations.map(station => {
      const marker = document.createElement('span')
      marker.className = 'tour-live-bike-marker'
      const count = document.createElement('span')
      count.textContent = station.available === null ? '–' : String(station.available)
      const popup = document.createElement('span')
      popup.className = 'tour-live-bike-popup'
      const name = document.createElement('strong')
      name.textContent = localizeBikeStationName(station.name, locale)
      const separator = document.createElement('i')
      separator.textContent = '—'
      const available = document.createElement('small')
      available.className = 'tour-live-bike-count'
      available.textContent = station.available === null
        ? (siteText(locale, 'Live count unavailable', '실시간 잔여 대수 확인 불가'))
        : siteText(locale, `${station.available} bikes available`, `${station.available}대 대여 가능`)
      popup.append(name, separator, available)
      marker.append(count, popup)
      marker.title = `${localizeBikeStationName(station.name, locale)} · ${available.textContent}`
      marker.setAttribute('role', 'button')
      marker.tabIndex = 0
      marker.setAttribute('aria-expanded', 'false')
      marker.setAttribute('aria-label', marker.title)
      const togglePopup = () => {
        const isOpen = marker.classList.toggle('is-open')
        marker.setAttribute('aria-expanded', String(isOpen))
      }
      marker.addEventListener('click', togglePopup)
      marker.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          togglePopup()
        }
      })
      return new api.CustomOverlay({ map, position: new api.LatLng(station.lat, station.lng), content: marker, clickable: true, xAnchor: .5, yAnchor: 1, zIndex: 9 })
    })
    return () => overlays.forEach(overlay => overlay.setMap(null))
  }, [bikeStations, locale, showBikeStations, status])

  useEffect(() => {
    const map = mapRef.current
    const api = apiRef.current
    if (!map || !api || status !== 'ready') return
    if (!showAmenities) return
    const glyphs: Record<RouteAmenity['kind'], string> = { pump: '🔧', water: '💧', toilet: '🚻', convenience: '🏪' , parking: '🚲', repair: '🛠️', visit: '📍'}
    const labels: Record<RouteAmenity['kind'], string> = siteText(locale, { pump: 'Bike pump', water: 'Drinking water', toilet: 'Public toilet', convenience: 'Convenience store' , parking: 'Bicycle parking', repair: 'Bicycle repair', visit: 'Attraction'}, { pump: '공기주입기', water: '음수대', toilet: '공중화장실', convenience: '편의점' , parking: '자전거 주차', repair: '자전거 수리', visit: '관광 명소'})
    const shortLabels: Record<RouteAmenity['kind'], string> = siteText(locale, { pump: 'Air', water: 'Water', toilet: 'WC', convenience: 'Shop' , parking: 'Park', repair: 'Repair', visit: 'Visit'}, { pump: '공기', water: '물', toilet: '화장실', convenience: '편의점' , parking: '주차', repair: '수리', visit: '명소'})
    const overlays = amenities.map(amenity => {
      const marker = document.createElement('button')
      marker.type = 'button'
      marker.className = `tour-amenity-icon tour-amenity-icon--${amenity.kind}`
      marker.append(amenityMarkerContent(glyphs[amenity.kind], amenityMarkerLabel(amenity, shortLabels[amenity.kind], locale)))
      marker.title = amenity.kind === 'convenience' && amenity.name ? amenity.name : `${labels[amenity.kind]}${amenity.name ? ` · ${amenity.name}` : ''}`
      marker.setAttribute('aria-label', marker.title)
      marker.addEventListener('click', event => { event.stopPropagation(); onFoodGuideOpen([amenity.lng, amenity.lat], marker) })
      return new api.CustomOverlay({ map, position: new api.LatLng(amenity.lat, amenity.lng), content: marker, clickable: true, xAnchor: .5, yAnchor: .5, zIndex: 8 })
    })
    return () => overlays.forEach(overlay => overlay.setMap(null))
  }, [amenities, locale, onFoodGuideOpen, showAmenities, status])

  useEffect(() => {
    const map = mapRef.current
    const api = apiRef.current
    if (!map || !api || status !== 'ready') return
    restaurantOverlaysRef.current.forEach(overlay => overlay.setMap(null))
    restaurantOverlaysRef.current = []
    if (!showRestaurants) return
    restaurantOverlaysRef.current = restaurants.map(place => {
      const marker = document.createElement('button')
      marker.type = 'button'
      marker.className = `tour-restaurant-map-marker tour-restaurant-map-marker--${place.kind}`
      marker.textContent = place.kind === 'cafe' ? '☕' : '식'
      const kind = place.kind === 'cafe' ? (siteText(locale, 'Cafe', '카페')) : (siteText(locale, 'Restaurant', '음식점'))
      marker.setAttribute('aria-label', `${place.name} · ${kind}`)
      marker.title = `${place.name} · ${kind}${place.cuisine ? ` · ${place.cuisine}` : ''}`
      marker.addEventListener('click', event => { event.stopPropagation(); onFoodGuideOpen([place.lng, place.lat], marker) })
      marker.addEventListener('mouseenter', () => onFoodGuideOpen([place.lng, place.lat], marker, true))
      marker.addEventListener('focus', () => onFoodGuideOpen([place.lng, place.lat], marker, true))
      return new api.CustomOverlay({ map, position: new api.LatLng(place.lat, place.lng), content: marker, clickable: true, xAnchor: .5, yAnchor: 1, zIndex: 7 })
    })
  }, [locale, onFoodGuideOpen, restaurants, showRestaurants, status])

  useEffect(() => {
    const map = mapRef.current
    const api = apiRef.current
    if (!map || !api || status !== 'ready') return
    const clearOverlays = () => {
      cctvOverlaysRef.current.forEach(overlay => overlay.setMap(null))
      cctvOverlaysRef.current = []
    }
    const renderCameras = () => {
      clearOverlays()
      if (!showCctv) return
      const bounds = map.getBounds()
      const southWest = bounds.getSouthWest(), northEast = bounds.getNorthEast()
      const south = Math.min(southWest.getLat(), northEast.getLat()), north = Math.max(southWest.getLat(), northEast.getLat())
      const west = Math.min(southWest.getLng(), northEast.getLng()), east = Math.max(southWest.getLng(), northEast.getLng())
      const visible = cctvCameras.filter(camera => camera.lat >= south && camera.lat <= north && camera.lng >= west && camera.lng <= east)
      const level = map.getLevel()
      const latCell = Math.max(.00045, Math.sqrt(Math.max(.000001, (north - south) * (east - west) / 420)))
      const lngCell = latCell / Math.max(.45, Math.cos(((south + north) / 2) * Math.PI / 180))
      const groups = new Map<string, PublicCamera[]>()
      visible.forEach(camera => {
        const key = `${Math.floor(camera.lat / latCell)}:${Math.floor(camera.lng / lngCell)}`
        const group = groups.get(key)
        if (group) group.push(camera)
        else groups.set(key, [camera])
      })
      groups.forEach(group => {
        const lat = group.reduce((sum, camera) => sum + camera.lat, 0) / group.length
        const lng = group.reduce((sum, camera) => sum + camera.lng, 0) / group.length
        if (group.length > 1) {
          const button = document.createElement('button')
          button.type = 'button'
          button.className = 'tour-cctv-cluster-marker kakao-cctv-marker'
          button.textContent = group.length.toLocaleString()
          button.setAttribute('aria-label', `${group.length} public CCTV locations`)
          button.title = siteText(locale, `${group.length} CCTV locations · click to zoom`, `CCTV ${group.length}곳 · 눌러서 확대`)
          button.addEventListener('click', () => {
            map.setLevel(Math.max(1, level - 2), { animate: false })
            map.setCenter(new api.LatLng(lat, lng))
          })
          cctvOverlaysRef.current.push(new api.CustomOverlay({ map, position: new api.LatLng(lat, lng), content: button, clickable: true, xAnchor: .5, yAnchor: .5, zIndex: 4 }))
          return
        }
        const camera = group[0]
      const marker = document.createElement('button')
      marker.type = 'button'
      marker.className = 'tour-cctv-map-marker kakao-cctv-marker'
      marker.setAttribute('aria-label', `${camera.purpose || (siteText(locale, 'Public CCTV', '공공 CCTV'))}: ${camera.name}`)
      marker.title = `${camera.purpose || (siteText(locale, 'Public CCTV', '공공 CCTV'))} · ${camera.name}`
      marker.textContent = 'C'
      const position = new api.LatLng(camera.lat, camera.lng)
      marker.addEventListener('click', () => {
        if (activePopupIdRef.current === camera.id) {
          activePopupRef.current?.setMap(null)
          activePopupRef.current = null
          activePopupIdRef.current = null
          return
        }
        activePopupRef.current?.setMap(null)
        activePopupRef.current = null
        activePopupIdRef.current = null
        const overlay = new api.CustomOverlay({
          map,
          position,
          content: makeCctvPopup(camera, locale, () => {
            overlay.setMap(null)
            if (activePopupRef.current === overlay) activePopupRef.current = null
            if (activePopupIdRef.current === camera.id) activePopupIdRef.current = null
          }),
          clickable: true,
          xAnchor: .5,
          yAnchor: 1.12,
          zIndex: 20,
        })
        activePopupRef.current = overlay
        activePopupIdRef.current = camera.id
      })
      cctvOverlaysRef.current.push(new api.CustomOverlay({ map, position, content: marker, clickable: true, xAnchor: .5, yAnchor: 1, zIndex: 4 }))
      })
    }
    activePopupRef.current?.setMap(null)
    activePopupRef.current = null
    activePopupIdRef.current = null
    renderCameras()
    api.event.addListener(map, 'idle', renderCameras)
    return () => {
      api.event.removeListener(map, 'idle', renderCameras)
      clearOverlays()
    }
  }, [cctvCameras, locale, showCctv, status])

  useEffect(() => {
    const map = mapRef.current
    const api = apiRef.current
    if (!map || !api || status !== 'ready') return
    map.setMapTypeId(kakaoMapType === 'skyview' ? api.MapTypeId.SKYVIEW : api.MapTypeId.ROADMAP)
  }, [kakaoMapType, status])

  useEffect(() => {
    const map = mapRef.current
    const api = apiRef.current
    if (!map || !api || status !== 'ready') return
    userOverlayRef.current?.setMap(null)
    userOverlayRef.current = null
    if (!userLocation) return
    const marker = document.createElement('div')
    marker.className = 'tour-journey-pin tour-journey-pin--start'
    const pinLabel = document.createElement('span')
    pinLabel.textContent = siteText(locale, 'My location', '내 위치')
    marker.append(pinLabel)
    marker.setAttribute('role', 'img')
    const locationLabel = siteText(locale, 'You are here', '내 위치')
    marker.setAttribute('aria-label', userLocation.accuracy === undefined ? locationLabel : `${locationLabel} · ±${Math.round(userLocation.accuracy)} m`)
    marker.title = userLocation.accuracy === undefined ? locationLabel : `${locationLabel} · ±${Math.round(userLocation.accuracy)} m`
    userOverlayRef.current = new api.CustomOverlay({
      map,
      position: new api.LatLng(userLocation.lat, userLocation.lng),
      content: marker,
      xAnchor: .5,
      yAnchor: .5,
      zIndex: 12,
    })
  }, [locale, status, userLocation])

  if (status === 'error') return <div className="kakao-route-map kakao-route-map--error">
    <div className="kakao-route-fallback" inert={roadviewEnabled}>{fallback}</div>
  </div>

  return <div className="kakao-route-map">
    {status === 'loading' && <div className="kakao-route-underlay" inert={roadviewEnabled}>{fallback}</div>}
    <div ref={host} className="kakao-route-host" role="region" aria-label={siteText(locale, `${route.title} Kakao map`, `${route.titleKo} 카카오 지도`)}
      style={{ visibility: status === 'loading' ? 'hidden' : 'visible' }} />
    {status === 'loading' && <p className="google-route-loading" role="status">{siteText(locale, 'Loading Kakao map…', '카카오 지도를 불러오는 중…')}</p>}
  </div>
}
