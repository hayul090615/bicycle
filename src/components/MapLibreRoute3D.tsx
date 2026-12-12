import type { MapZoomRequest } from '../types/map'
import { siteText } from '../services/tourTranslations'
import type { SiteLocale } from '../services/siteLocale'
/**
 * 일반·위성·3D 지도에 길과 건물, 그림자를 표시한다. 좌표 자료로 지도 위에 그림을 만들고 지도를 떠날 때 정리한다.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import * as maplibregl from 'maplibre-gl'
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import type { ExpressionSpecification, GeoJSONSource, Map as MapLibreMap, MapGeoJSONFeature, Marker as MapLibreMarker, SkySpecification } from 'maplibre-gl'
import { getTouristStation, type TourSeason, type TouristRoute } from '../data/touristRoutes'
import { castBuildingShadow } from '../utils/buildingShadow'
import { localizeBikeStationName } from '../utils/localizeBikeStationName'
import { createCyclistMarker } from './cyclistMarker'
import { isWithinSeoulMapBounds, SEOUL_BIKE_MAP_BOUNDS_LONLAT, SEOUL_BOUNDARY, SEOUL_BOUNDARY_COLOR, SEOUL_BOUNDARY_WIDTH, SEOUL_BOUNDARY_ACCENT_COLOR, SEOUL_BOUNDARY_ACCENT_WIDTH, SEOUL_AREA, SEOUL_AREA_COLOR, SEOUL_AREA_OPACITY, SEOUL_OUTSIDE_MASK, SEOUL_OUTSIDE_DIM_COLOR, SEOUL_OUTSIDE_DIM_OPACITY } from '../data/seoulBoundary'
import type { LonLat } from '../services/bikeRoute'
import type { PublicCamera } from '../services/publicCctv'
import type { NearbyBikeStation } from '../services/nearbyBikes'
import type { RouteAmenity, RouteCondition, RouteElevationPoint, RouteRestaurant } from '../services/routeConditions'
import { routeGradientStops } from '../services/routeGradient'
import { createRouteMotion } from '../services/routeMotion'
import 'maplibre-gl/dist/maplibre-gl.css'

maplibregl.setWorkerUrl(maplibreWorkerUrl)

const STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty'
const IMAGERY_ATTRIBUTION = 'Imagery © Esri. Sources: Esri, Vantor, Earthstar Geographics, and the GIS User Community.'
const SATELLITE_SURFACES = new Set(['park', 'landuse', 'landcover', 'water', 'aeroway', 'building'])
const EMPTY_SHADOWS: GeoJSON.FeatureCollection<GeoJSON.Polygon> = { type: 'FeatureCollection', features: [] }
const EMPTY_LINE: GeoJSON.FeatureCollection<GeoJSON.LineString> = { type: 'FeatureCollection', features: [] }
const EMPTY_POINT: GeoJSON.FeatureCollection<GeoJSON.Point> = { type: 'FeatureCollection', features: [] }
const SEASON_BUILDING_COLORS: Record<TourSeason, string> = {
  spring: '#c5bbb8', summer: '#b6bab1', autumn: '#c6b6a5', winter: '#bcc7ca',
}
const SEASON_SKIES: Record<TourSeason, SkySpecification> = {
  spring: { 'sky-color': '#9bbbd0', 'horizon-color': '#f0d5d2', 'sky-horizon-blend': 0.72, 'horizon-fog-blend': 0.22, 'atmosphere-blend': 0.5 },
  summer: { 'sky-color': '#78abc5', 'horizon-color': '#f1dfa9', 'sky-horizon-blend': 0.74, 'horizon-fog-blend': 0.2, 'atmosphere-blend': 0.48 },
  autumn: { 'sky-color': '#98acb7', 'horizon-color': '#e8c18f', 'sky-horizon-blend': 0.7, 'horizon-fog-blend': 0.24, 'atmosphere-blend': 0.48 },
  winter: { 'sky-color': '#a7c4d2', 'horizon-color': '#e2eaf0', 'sky-horizon-blend': 0.76, 'horizon-fog-blend': 0.2, 'atmosphere-blend': 0.46 },
}
const SEASON_NIGHT_SKIES: Record<TourSeason, SkySpecification> = {
  spring: { 'sky-color': '#101b36', 'horizon-color': '#76566e', 'sky-horizon-blend': .78, 'horizon-fog-blend': .26, 'atmosphere-blend': .56 },
  summer: { 'sky-color': '#081a32', 'horizon-color': '#3d6975', 'sky-horizon-blend': .8, 'horizon-fog-blend': .22, 'atmosphere-blend': .5 },
  autumn: { 'sky-color': '#17172f', 'horizon-color': '#885e55', 'sky-horizon-blend': .76, 'horizon-fog-blend': .3, 'atmosphere-blend': .58 },
  winter: { 'sky-color': '#07172c', 'horizon-color': '#637e9c', 'sky-horizon-blend': .82, 'horizon-fog-blend': .24, 'atmosphere-blend': .5 },
}
type MapWeather = 'sunny' | 'cloudy' | 'rainy'
/** 계절·날씨·밤 여부에 맞는 MapLibre 하늘 설정을 선택한다. */
function mapSky(season: TourSeason, weather: MapWeather, night: boolean): SkySpecification {
  const seasonal = night ? SEASON_NIGHT_SKIES[season] : SEASON_SKIES[season]
  if (night && weather === 'rainy') return { ...seasonal, 'sky-color': '#101821', 'horizon-color': '#394956', 'horizon-fog-blend': .42, 'atmosphere-blend': .68 }
  if (night && weather === 'cloudy') return { ...seasonal, 'sky-color': '#162235', 'horizon-fog-blend': .38, 'atmosphere-blend': .64 }
  if (weather === 'rainy') return { ...seasonal, 'sky-color': '#728393', 'horizon-color': '#9ca9b2', 'sky-horizon-blend': .84, 'horizon-fog-blend': .34, 'atmosphere-blend': .68 }
  if (weather === 'cloudy') return { ...seasonal, 'sky-color': '#91a0a8', 'horizon-color': '#bdc3bf', 'sky-horizon-blend': .8, 'horizon-fog-blend': .3, 'atmosphere-blend': .56 }
  return seasonal
}

/** 경로의 누적 길이를 기준으로 표시할 지점을 고르게 샘플링한다. */
function samplePath(path: LonLat[], count: number): LonLat[] {
  if (path.length < 2) return []
  const distances = [0]
  for (let index = 1; index < path.length; index++) {
    const [startLng, startLat] = path[index - 1]
    const [endLng, endLat] = path[index]
    distances.push(distances[index - 1] + Math.hypot((endLng - startLng) * 88_000, (endLat - startLat) * 111_000))
  }
  const total = distances[distances.length - 1]
  if (!total) return []
  return Array.from({ length: count }, (_, step) => {
    const target = total * (step + 1) / (count + 1)
    let index = 1
    while (index < distances.length - 1 && distances[index] < target) index++
    const ratio = (target - distances[index - 1]) / Math.max(1, distances[index] - distances[index - 1])
    return [path[index - 1][0] + (path[index][0] - path[index - 1][0]) * ratio,
      path[index - 1][1] + (path[index][1] - path[index - 1][1]) * ratio] as LonLat
  })
}

/** 경로 샘플 좌표마다 이동 방향을 함께 계산한다. */
function samplePathWithBearing(path: LonLat[], count: number): Array<{ point: LonLat; bearing: number }> {
  if (path.length < 2 || count < 1) return []
  const segmentLengths: number[] = []
  let total = 0
  for (let index = 1; index < path.length; index++) {
    const [startLng, startLat] = path[index - 1]
    const [endLng, endLat] = path[index]
    const length = Math.hypot((endLng - startLng) * 88_000, (endLat - startLat) * 111_000)
    segmentLengths.push(length)
    total += length
  }
  if (!total) return []
  return Array.from({ length: count }, (_, step) => {
    let remaining = total * (step + 1) / (count + 1)
    let segment = 0
    while (segment < segmentLengths.length - 1 && remaining > segmentLengths[segment]) {
      remaining -= segmentLengths[segment]
      segment++
    }
    const [startLng, startLat] = path[segment]
    const [endLng, endLat] = path[segment + 1]
    const length = Math.max(1, segmentLengths[segment])
    const ratio = remaining / length
    const point: LonLat = [startLng + (endLng - startLng) * ratio, startLat + (endLat - startLat) * ratio]
    const meanLat = (startLat + endLat) / 2 * Math.PI / 180
    const bearing = (Math.atan2((endLng - startLng) * Math.cos(meanLat), endLat - startLat) * 180 / Math.PI + 360) % 360
    return { point, bearing }
  })
}

/** 경로 방향의 옆쪽으로 미터 간격만큼 이동한 좌표를 만든다. */
function offsetFromRoute([lng, lat]: LonLat, bearing: number, meters: number): LonLat {
  const side = (bearing + 90) * Math.PI / 180
  const latitude = lat + Math.cos(side) * meters / 111_000
  const longitude = lng + Math.sin(side) * meters / (111_000 * Math.cos(lat * Math.PI / 180))
  return [longitude, latitude]
}

/** 목적지 방향을 지도 카메라에서 사용하는 방위로 변환한다. */
function bearingToDestination(start: { lat: number; lng: number }, end: { lat: number; lng: number }): number {
  const latitude1 = start.lat * Math.PI / 180
  const latitude2 = end.lat * Math.PI / 180
  const longitudeDelta = (end.lng - start.lng) * Math.PI / 180
  const y = Math.sin(longitudeDelta) * Math.cos(latitude2)
  const x = Math.cos(latitude1) * Math.sin(latitude2) - Math.sin(latitude1) * Math.cos(latitude2) * Math.cos(longitudeDelta)
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360
}

/** Polygon 또는 MultiPolygon의 링을 같은 배열 형태로 반환한다. */
function getFeatureRings(feature: MapGeoJSONFeature): number[][][] {
  if (feature.geometry.type === 'Polygon') return [feature.geometry.coordinates[0] as number[][]]
  if (feature.geometry.type === 'MultiPolygon') return feature.geometry.coordinates.map(polygon => polygon[0] as number[][])
  return []
}

/** 화면의 건물 도형과 태양 위치를 그림자 GeoJSON으로 변환한다. */
function makeBuildingShadows(features: MapGeoJSONFeature[], sunElevation: number, shadowAzimuth: number): GeoJSON.FeatureCollection<GeoJSON.Polygon> {
  const output: GeoJSON.Feature<GeoJSON.Polygon>[] = []
  const seen = new Set<string>()
  for (const feature of features) {
    const properties = feature.properties ?? {}
    const levels = Number(properties['building:levels'] ?? properties.levels)
    const rawHeight = Number(properties.render_height ?? properties.height ?? (Number.isFinite(levels) ? levels * 3 : 8))
    const height = Number.isFinite(rawHeight) && rawHeight > 0 ? Math.min(rawHeight, 120) : 8
    for (const ring of getFeatureRings(feature)) {
      const footprint = ring as [number, number][]
      const first = footprint[0]
      if (!first || footprint.length < 4) continue
      const key = `${String(feature.id ?? '')}:${first[0].toFixed(5)}:${first[1].toFixed(5)}`
      if (seen.has(key)) continue
      seen.add(key)
      const shadow = castBuildingShadow(footprint, height, sunElevation, shadowAzimuth)
      if (shadow) output.push({ type: 'Feature', properties: { buildingKey: key }, geometry: { type: 'Polygon', coordinates: [shadow] } })
    }
  }
  return { type: 'FeatureCollection', features: output }
}

export function MapLibreRoute3D({ viewMode, route, routePath, elevationProfile, activeStopIndexes, originStopIndex, viaStopIndex, accessPath, accessEstimated, walkPath, pickupStation, amenities, showAmenities, bikeStations, showBikeStations, season, weather, nightSky, routeConditions, restaurants, showCourse, hasDestination, showRestaurants, showRoadInfo, showRiders, cctvCameras, showCctv, showShadows, locationFocusRequest, zoomRequest, rotationRequest, onFoodGuideOpen, onMapCenterChange, locale, userLocation, selectedStop, onSelectStop, destinationPicking, customDestination, onPickDestination, onHoverStop, shadowAzimuth, sunElevation, fallback }: {
  viewMode: 'city' | 'satellite' | 'map'
  route: TouristRoute
  routePath: LonLat[] | null
  elevationProfile: RouteElevationPoint[]
  activeStopIndexes: number[]
  originStopIndex: number | null
  viaStopIndex: number | null
  accessPath: LonLat[] | null
  accessEstimated: boolean
  walkPath: LonLat[] | null
  pickupStation: NearbyBikeStation | null
  amenities: RouteAmenity[]
  showAmenities: boolean
  bikeStations: NearbyBikeStation[]
  showBikeStations: boolean
  season: TourSeason
  weather: MapWeather
  nightSky: boolean
  routeConditions: RouteCondition[]
  restaurants: RouteRestaurant[]
  showCourse: boolean
  hasDestination: boolean
  showRestaurants: boolean
  showRoadInfo: boolean
  showRiders: boolean
  cctvCameras: PublicCamera[]
  showCctv: boolean
  showShadows: boolean
  locationFocusRequest: number
  zoomRequest: MapZoomRequest | null
  rotationRequest: { direction: 'left' | 'right' | 'up' | 'down'; serial: number } | null
  onMapCenterChange: (point: { lat: number; lng: number }) => void
  onFoodGuideOpen: (point: LonLat, anchor?: Element, previewOnly?: boolean) => void
  locale: SiteLocale
  userLocation: { lat: number; lng: number; heading?: number; accuracy?: number } | null
  selectedStop: number | null
  onSelectStop: (index: number) => void
  destinationPicking: boolean
  customDestination: { lat: number; lng: number } | null
  onPickDestination: (point: { lat: number; lng: number }) => void
  onHoverStop: (index: number | null) => void
  shadowAzimuth: number
  sunElevation: number
  fallback: ReactNode
}) {
  // useRef는 지도 객체나 이전 값을 기억하는 상자다. current를 바꿔도 화면을 다시 그리지는 않는다.
  const centerCallbackRef = useRef(onMapCenterChange)
  centerCallbackRef.current = onMapCenterChange
  const host = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapLibreMap | null>(null)
  const markersRef = useRef<MapLibreMarker[]>([])
  const peopleMarkersRef = useRef<MapLibreMarker[]>([])
  const treeMarkersRef = useRef<MapLibreMarker[]>([])
  const conditionMarkersRef = useRef<MapLibreMarker[]>([])
  const restaurantMarkersRef = useRef<MapLibreMarker[]>([])
  const cctvMarkersRef = useRef<MapLibreMarker[]>([])
  const cctvPopupRef = useRef<maplibregl.Popup | null>(null)
  const userMarkerRef = useRef<MapLibreMarker | null>(null)
  const pickupMarkerRef = useRef<MapLibreMarker | null>(null)
  const destinationMarkerRef = useRef<MapLibreMarker | null>(null)
  const lastLocationFocusRequestRef = useRef(0)
  const initialSeoulViewAtRef = useRef<number | null>(null)
  const locationFocusTimerRef = useRef<number | null>(null)
  const locationOutsideMap = userLocation !== null && !isWithinSeoulMapBounds(userLocation.lat, userLocation.lng)
  const latestUserLocation = useRef(userLocation)
  latestUserLocation.current = userLocation
  const shadowAzimuthRef = useRef(shadowAzimuth)
  const sunElevationRef = useRef(sunElevation)
  const nightSkyRef = useRef(nightSky)
  const updateBuildingShadowsRef = useRef<() => void>(() => {})
  // useState는 화면에 필요한 값을 기억한다. set으로 시작하는 함수를 부르면 새 값으로 화면도 바뀐다.
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [satellite, setSatellite] = useState(() => viewMode !== 'map')
  shadowAzimuthRef.current = shadowAzimuth
  sunElevationRef.current = sunElevation
  nightSkyRef.current = nightSky
  const initialCenter = useRef<maplibregl.LngLatLike | null>(null)
  const is3DView = viewMode === 'city'
  const isFlatMap = !is3DView
  const showSatellite = viewMode === 'satellite' || (viewMode === 'city' && satellite)
  // 같은 입력이면 전에 계산한 값을 다시 쓴다. 대괄호 안의 값이 바뀔 때만 새로 계산한다.
  const points = useMemo(() => route.stops.map(stop => {
    const station = getTouristStation(stop.stationId)
    return { lat: station.lat, lng: station.lng }
  }), [route])
  const linePoints = useMemo(() => routePath ?? points.map(point => [point.lng, point.lat] as LonLat), [routePath, points])
  if (initialCenter.current === null) initialCenter.current = [126.978, 37.5665]

  // 화면이 열리거나 대괄호 안의 값이 바뀌면 실행한다. return 안의 함수는 이전 작업을 정리할 때 실행된다.
  useEffect(() => {
    if (!host.current) return
    let disposed = false
    let failed = false
    let timeout = 0
    let shadowUpdateTimeout = 0
    let lastShadowSignature = ''
    const map = new maplibregl.Map({
      container: host.current,
      style: STYLE_URL,
      center: initialCenter.current ?? [points[0].lng, points[0].lat],
      zoom: 11.2,
      minZoom: 8,
      maxBounds: SEOUL_BIKE_MAP_BOUNDS_LONLAT,
      pitch: is3DView ? 68 : 0,
      bearing: is3DView ? -10 : 0,
      maxZoom: 18,
      maxPitch: 85,
      attributionControl: {},
      canvasContextAttributes: { antialias: true },
    })
    mapRef.current = map
    const updateBuildingShadows = () => {
      if (!map.isStyleLoaded() || !map.getLayer('building-3d')) return
      const source = map.getSource('tour-building-shadows') as GeoJSONSource | undefined
      if (!source) return
      const features = is3DView && !nightSkyRef.current && sunElevationRef.current > 0
        ? map.queryRenderedFeatures({ layers: ['building-3d'] })
        : []
      const data = makeBuildingShadows(features, sunElevationRef.current, shadowAzimuthRef.current)
      const shadowFootprints = data.features.map(feature => String(feature.properties?.buildingKey ?? '')).join(';')
      const signature = `${sunElevationRef.current.toFixed(2)}:${shadowAzimuthRef.current.toFixed(1)}:${shadowFootprints}`
      if (signature === lastShadowSignature) return
      lastShadowSignature = signature
      source.setData(data)
    }
    updateBuildingShadowsRef.current = updateBuildingShadows
    map.on('idle', updateBuildingShadows)
    map.on('moveend', updateBuildingShadows)
    // 지도를 옮긴 뒤 새 중심을 전달한다. 주변 500m 장소도 이 위치에서 다시 찾는다.
    const reportCenter = () => {
      if (disposed || failed) return
      const center = map.getCenter()
      centerCallbackRef.current({ lat: center.lat, lng: center.lng })
    }
    map.on('moveend', reportCenter)
    map.on('load', reportCenter)
    map.addControl(new maplibregl.NavigationControl({ showZoom: false, showCompass: false, visualizePitch: is3DView }), 'top-right')
    const fail = () => {
      if (disposed || failed) return
      failed = true
      window.clearTimeout(timeout)
      markersRef.current.forEach(marker => marker.remove())
      markersRef.current = []
      peopleMarkersRef.current.forEach(marker => marker.remove())
      peopleMarkersRef.current = []
      treeMarkersRef.current.forEach(marker => marker.remove())
      treeMarkersRef.current = []
      conditionMarkersRef.current.forEach(marker => marker.remove())
      conditionMarkersRef.current = []
      restaurantMarkersRef.current.forEach(marker => marker.remove())
      restaurantMarkersRef.current = []
      cctvMarkersRef.current.forEach(marker => marker.remove())
      cctvMarkersRef.current = []
      userMarkerRef.current?.remove()
      userMarkerRef.current = null
      pickupMarkerRef.current?.remove()
      pickupMarkerRef.current = null
      map.remove()
      mapRef.current = null
      setStatus('error')
    }
    timeout = window.setTimeout(() => {
      if (!map.isStyleLoaded()) fail()
    }, 25000)
    map.once('load', () => {
      if (disposed || failed) return
      window.clearTimeout(timeout)
      try {
        if (is3DView) map.setSky(mapSky(season, weather, nightSky))
        map.addSource('tour-imagery', {
          type: 'raster',
          tiles: ['https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
          tileSize: 256,
          maxzoom: 18,
          attribution: IMAGERY_ATTRIBUTION,
        })
        map.addLayer({
          id: 'tour-imagery',
          type: 'raster',
          source: 'tour-imagery',
          layout: { visibility: showSatellite ? 'visible' : 'none' },
          paint: { 'raster-opacity': 1, 'raster-fade-duration': 100 },
        }, 'park')
        const layers = map.getStyle().layers
        const labelTextField: ExpressionSpecification = locale !== 'ko'
          ? ['coalesce', ['get', `name:${locale}`], ['get', `name_${locale}`], ['get', 'name:en'], ['get', 'name_en'], ['get', 'name:latin'], ['get', 'name_latin'], ['case', ['==', ['get', 'class'], 'bus'], 'Bus Stop', ['get', 'name']]]
          : ['coalesce', ['get', 'name:ko'], ['get', 'name_ko'], ['get', 'name'], ['get', 'name:en']]
        for (const layer of map.getStyle().layers as Array<{ id: string; type: string; layout?: Record<string, unknown> }>) {
          if (layer.type === 'symbol' && layer.layout?.['text-field'] !== undefined) {
            map.setLayoutProperty(layer.id, 'text-field', labelTextField)
          }
        }
        map.addSource('tour-seoul-outside-mask', { type: 'geojson', data: SEOUL_OUTSIDE_MASK })
        map.addLayer({
          id: 'tour-seoul-outside-mask',
          type: 'fill',
          source: 'tour-seoul-outside-mask',
          paint: { 'fill-color': SEOUL_OUTSIDE_DIM_COLOR, 'fill-opacity': SEOUL_OUTSIDE_DIM_OPACITY, 'fill-antialias': true },
        })
        map.addSource('tour-seoul-area', { type: 'geojson', data: SEOUL_AREA })
        map.addLayer({
          id: 'tour-seoul-area',
          type: 'fill',
          source: 'tour-seoul-area',
          paint: { 'fill-color': SEOUL_AREA_COLOR, 'fill-opacity': SEOUL_AREA_OPACITY, 'fill-antialias': true },
        })
        map.addSource('tour-seoul-boundary', {
          type: 'geojson',
          data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: SEOUL_BOUNDARY } },
        })
        map.addLayer({
          id: 'tour-seoul-boundary-accent',
          type: 'line',
          source: 'tour-seoul-boundary',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': SEOUL_BOUNDARY_ACCENT_COLOR, 'line-width': SEOUL_BOUNDARY_ACCENT_WIDTH, 'line-opacity': 1 },
        })
        map.addLayer({
          id: 'tour-seoul-boundary-line',
          type: 'line',
          source: 'tour-seoul-boundary',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': SEOUL_BOUNDARY_COLOR, 'line-width': SEOUL_BOUNDARY_WIDTH, 'line-opacity': 1, 'line-dasharray': [2.5, 1.75] },
        })
        if (showSatellite) {
          for (const layer of layers) {
            const sourceLayer = 'source-layer' in layer ? layer['source-layer'] : undefined
            if (layer.id === 'background' || layer.id === 'natural_earth' || (layer.type === 'fill' && SATELLITE_SURFACES.has(sourceLayer ?? ''))) {
              map.setLayoutProperty(layer.id, 'visibility', 'none')
            }
          }
        }
        map.addSource('tour-route-line', { type: 'geojson', lineMetrics: true, data: { type: 'FeatureCollection', features: [] } })
        map.addSource('tour-access-line', { type: 'geojson', data: EMPTY_LINE })
        map.addSource('tour-walk-line', { type: 'geojson', data: EMPTY_LINE })
        const buildingLayer = layers.find(layer => layer.id === 'building-3d')?.id
        const routeLayer = {
          id: 'tour-route-line',
          type: 'line' as const,
          source: 'tour-route-line',
          layout: { 'line-cap': 'round' as const, 'line-join': 'round' as const, visibility: 'none' as const },
          paint: {
            'line-color': '#ffffff',
            'line-width': ['interpolate', ['linear'], ['zoom'], 11, 3, 17, 6] as ExpressionSpecification,
            'line-opacity': 1,
          },
        }
        const routeCasing = {
          id: 'tour-route-casing',
          type: 'line' as const,
          source: 'tour-route-line',
          layout: { 'line-cap': 'round' as const, 'line-join': 'round' as const, visibility: 'none' as const },
          paint: {
            'line-color': '#294c3a',
            'line-width': ['interpolate', ['linear'], ['zoom'], 11, 6, 17, 9] as ExpressionSpecification,
            'line-opacity': 0.96,
          },
        }
        if (map.getLayer('building-3d')) map.setLayoutProperty('building-3d', 'visibility', is3DView ? 'visible' : 'none')
        const accessCasing = { id: 'tour-access-casing', type: 'line' as const, source: 'tour-access-line',
          layout: { 'line-cap': 'round' as const, 'line-join': 'round' as const, visibility: 'none' as const },
          paint: { 'line-color': '#fffdf5', 'line-width': 9, 'line-opacity': .98 } }
        const accessLine = { id: 'tour-access-solid', type: 'line' as const, source: 'tour-access-line',
          layout: { 'line-cap': 'round' as const, 'line-join': 'round' as const, visibility: 'none' as const },
          paint: { 'line-color': '#ffffff', 'line-width': 5, 'line-opacity': 1 } }
        const accessDashed = { id: 'tour-access-dashed', type: 'line' as const, source: 'tour-access-line',
          layout: { 'line-cap': 'round' as const, 'line-join': 'round' as const, visibility: 'none' as const },
          paint: { 'line-color': '#ffffff', 'line-width': 5, 'line-opacity': 1, 'line-dasharray': [1.5, 1.2] } }
        const walkLine = { id: 'tour-walk-line', type: 'line' as const, source: 'tour-walk-line',
          layout: { 'line-cap': 'round' as const, 'line-join': 'round' as const, visibility: 'none' as const },
          paint: { 'line-color': '#506b7b', 'line-width': 4, 'line-opacity': 1, 'line-dasharray': [1.2, 1.2] } }
        map.addSource('tour-building-shadows', { type: 'geojson', data: EMPTY_SHADOWS })
        const shadowFill = {
          id: 'tour-building-shadow-fill',
          type: 'fill' as const,
          source: 'tour-building-shadows',
          layout: { visibility: is3DView && showShadows ? 'visible' as const : 'none' as const },
          paint: { 'fill-color': '#24362f', 'fill-opacity': 0.36, 'fill-antialias': true },
        }
        const shadowOutline = {
          id: 'tour-building-shadow-outline',
          type: 'line' as const,
          source: 'tour-building-shadows',
          layout: { visibility: is3DView && showShadows ? 'visible' as const : 'none' as const },
          paint: { 'line-color': '#162820', 'line-width': 1.15, 'line-opacity': 0.78 },
        }
        if (buildingLayer) {
          map.addLayer(shadowFill, buildingLayer)
          map.addLayer(shadowOutline, buildingLayer)
          map.addLayer(routeCasing, buildingLayer)
          map.addLayer(routeLayer, buildingLayer)
          map.addLayer(accessCasing, buildingLayer)
          map.addLayer(accessLine, buildingLayer)
          map.addLayer(accessDashed, buildingLayer)
          map.addLayer(walkLine, buildingLayer)
        } else {
          map.addLayer(shadowFill)
          map.addLayer(shadowOutline)
          map.addLayer(routeCasing)
          map.addLayer(routeLayer)
          map.addLayer(accessCasing)
          map.addLayer(accessLine)
          map.addLayer(accessDashed)
          map.addLayer(walkLine)
        }
        setStatus('ready')
        shadowUpdateTimeout = window.setTimeout(updateBuildingShadows, 350)
      } catch {
        fail()
      }
    })
    map.on('error', event => {
      if (event.error && !map.isStyleLoaded()) fail()
    })
    return () => {
      disposed = true
      window.clearTimeout(timeout)
      window.clearTimeout(shadowUpdateTimeout)
      if (locationFocusTimerRef.current !== null) window.clearTimeout(locationFocusTimerRef.current)
      map.off('idle', updateBuildingShadows)
      map.off('moveend', updateBuildingShadows)
      updateBuildingShadowsRef.current = () => {}
      markersRef.current.forEach(marker => marker.remove())
      markersRef.current = []
      cctvMarkersRef.current.forEach(marker => marker.remove())
      cctvMarkersRef.current = []
      peopleMarkersRef.current.forEach(marker => marker.remove())
      peopleMarkersRef.current = []
      treeMarkersRef.current.forEach(marker => marker.remove())
      treeMarkersRef.current = []
      conditionMarkersRef.current.forEach(marker => marker.remove())
      conditionMarkersRef.current = []
      restaurantMarkersRef.current.forEach(marker => marker.remove())
      restaurantMarkersRef.current = []
      userMarkerRef.current?.remove()
      userMarkerRef.current = null
      pickupMarkerRef.current?.remove()
      pickupMarkerRef.current = null
      if (!failed) map.remove()
      mapRef.current = null
    }
  }, [])

  useEffect(() => { updateBuildingShadowsRef.current() }, [shadowAzimuth, sunElevation, status])

  useEffect(() => {
    const map = mapRef.current
    if (!map || status !== 'ready' || !showBikeStations) return
    const markers = bikeStations.map(station => {
      const element = document.createElement('span')
      element.className = 'tour-live-bike-marker'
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
      element.append(count, popup)
      element.title = `${localizeBikeStationName(station.name, locale)} · ${available.textContent}`
      element.setAttribute('role', 'button')
      element.tabIndex = 0
      element.setAttribute('aria-expanded', 'false')
      element.setAttribute('aria-label', element.title)
      const togglePopup = () => {
        const isOpen = element.classList.toggle('is-open')
        element.setAttribute('aria-expanded', String(isOpen))
      }
      element.addEventListener('click', togglePopup)
      element.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          togglePopup()
        }
      })
      return new maplibregl.Marker({ element, anchor: 'bottom' }).setLngLat([station.lng, station.lat]).addTo(map)
    })
    return () => markers.forEach(marker => marker.remove())
  }, [bikeStations, locale, showBikeStations, status])

  useEffect(() => {
    const map = mapRef.current
    if (!map || status !== 'ready' || !showAmenities) return
    const glyphs: Record<RouteAmenity['kind'], string> = { pump: '🔧', water: '💧', toilet: '🚻', convenience: '🏪' , parking: '🚲', repair: '🛠️', visit: '📍'}
    const labels = siteText(locale, { pump: 'Bike pump', water: 'Water', toilet: 'Toilet', convenience: 'Shop' , parking: 'Bicycle parking', repair: 'Bicycle repair', visit: 'Attraction'}, { pump: '공기주입기', water: '음수대', toilet: '화장실', convenience: '편의점' , parking: '자전거 주차', repair: '자전거 수리', visit: '관광 명소'})
    const shortLabels = siteText(locale, { pump: 'Air', water: 'Water', toilet: 'WC', convenience: 'Shop' , parking: 'Park', repair: 'Repair', visit: 'Visit'}, { pump: '공기', water: '물', toilet: '화장실', convenience: '편의점' , parking: '주차', repair: '수리', visit: '명소'})
    const markers = amenities.map(amenity => {
      const element = document.createElement('button')
      element.type = 'button'
      element.className = `tour-amenity-icon tour-amenity-icon--${amenity.kind}`
      element.innerHTML = `<span>${glyphs[amenity.kind]}</span><b>${shortLabels[amenity.kind]}</b>`
      element.title = `${labels[amenity.kind]}${amenity.name ? ` · ${amenity.name}` : ''}`
      element.setAttribute('aria-label', element.title)
      element.addEventListener('click', event => { event.stopPropagation(); onFoodGuideOpen([amenity.lng, amenity.lat], element) })
      return new maplibregl.Marker({ element, anchor: 'center' }).setLngLat([amenity.lng, amenity.lat]).addTo(map)
    })
    return () => markers.forEach(marker => marker.remove())
  }, [amenities, locale, onFoodGuideOpen, showAmenities, status])

  useEffect(() => {
    const map = mapRef.current
    if (!map || status !== 'ready') return
    const visibility = is3DView && showShadows && !nightSky ? 'visible' : 'none'
    for (const layerId of ['tour-building-shadow-fill', 'tour-building-shadow-outline']) {
      if (map.getLayer(layerId)) map.setLayoutProperty(layerId, 'visibility', visibility)
    }
  }, [is3DView, nightSky, showShadows, status])

  useEffect(() => {
    const map = mapRef.current
    if (!map || status !== 'ready') return
    if (is3DView) map.setSky(mapSky(season, weather, nightSky))
    if (map.getLayer('tour-imagery')) map.setPaintProperty('tour-imagery', 'raster-brightness-max', nightSky && is3DView ? .62 : 1)
  }, [is3DView, nightSky, season, status, weather])

  useEffect(() => {
    const map = mapRef.current
    if (!map || status !== 'ready') return
    if (map.getLayer('building-3d')) {
      map.setPaintProperty('building-3d', 'fill-extrusion-color', SEASON_BUILDING_COLORS[season])
      map.setPaintProperty('building-3d', 'fill-extrusion-opacity', .96)
      map.setPaintProperty('building-3d', 'fill-extrusion-vertical-gradient', true)
    }
  }, [season, status])

  useEffect(() => {
    const map = mapRef.current
    if (!map || status !== 'ready') return
    const source = map.getSource('tour-access-line') as GeoJSONSource | undefined
    source?.setData(accessPath && accessPath.length >= 2
      ? { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: accessPath } }
      : EMPTY_LINE)
    map.setLayoutProperty('tour-access-solid', 'visibility', showCourse && !routePath && accessPath && !accessEstimated ? 'visible' : 'none')
    map.setLayoutProperty('tour-access-dashed', 'visibility', showCourse && !routePath && accessPath && accessEstimated ? 'visible' : 'none')
  }, [accessPath, accessEstimated, routePath, showCourse, status])

  useEffect(() => {
    const map = mapRef.current
    if (!map || status !== 'ready') return
    const source = map.getSource('tour-walk-line') as GeoJSONSource | undefined
    source?.setData(walkPath && walkPath.length >= 2
      ? { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: walkPath } }
      : EMPTY_LINE)
  }, [status, walkPath])

  useEffect(() => {
    const map = mapRef.current
    if (!map || status !== 'ready') return
    peopleMarkersRef.current.forEach(marker => marker.remove())
    treeMarkersRef.current.forEach(marker => marker.remove())
    conditionMarkersRef.current.forEach(marker => marker.remove())
    peopleMarkersRef.current = []
    treeMarkersRef.current = []
    conditionMarkersRef.current = []
    let riderFrame = 0
    const sceneryPath = routePath && routePath.length >= 2 ? routePath : linePoints
    if (sceneryPath.length >= 2) {
      const motion = createRouteMotion(sceneryPath)
      const routeLength = sceneryPath.reduce((total, point, index) => index === 0 ? 0 : total + Math.hypot(
        (point[0] - sceneryPath[index - 1][0]) * 88_000, (point[1] - sceneryPath[index - 1][1]) * 111_000), 0)
      if (showRiders) {
        const riderCount = Math.max(8, Math.min(14, Math.round(routeLength / 1400)))
        peopleMarkersRef.current = samplePath(sceneryPath, riderCount).map(([lng, lat], index) => {
          const element = createCyclistMarker(index, locale)
          return new maplibregl.Marker({ element, anchor: 'bottom' }).setLngLat([lng, lat]).addTo(map)
        })
        if (motion) {
          const startedAt = performance.now()
          let lastUpdate = 0
          const moveRiders = (now: number) => {
            if (now - lastUpdate < 45) { riderFrame = window.requestAnimationFrame(moveRiders); return }
            lastUpdate = now
            const traveled = (now - startedAt) / 1000 * 3.2 / motion.lengthMeters
            peopleMarkersRef.current.forEach((marker, index) => {
              const position = motion.pointAt(traveled + index / riderCount)
              marker.setLngLat(position.point)
              marker.getElement().style.setProperty('--rider-heading', `${position.bearing}deg`)
            })
            riderFrame = window.requestAnimationFrame(moveRiders)
          }
          riderFrame = window.requestAnimationFrame(moveRiders)
        }
      }
    }
    conditionMarkersRef.current = showRoadInfo ? routeConditions.map(condition => {
      const element = document.createElement('div')
      element.className = `tour-road-event tour-road-event--${condition.kind}`
      const label = condition.kind === 'signal'
        ? siteText(locale, 'Mapped traffic signal', '지도에 기록된 교통 신호등')
        : `${condition.kind === 'uphill' ? (siteText(locale, 'Uphill', '오르막')) : (siteText(locale, 'Downhill', '내리막'))} ${condition.grade}%`
      element.setAttribute('role', 'img')
      element.setAttribute('aria-label', label)
      element.title = label
      element.textContent = condition.kind === 'signal' ? '' : `${condition.kind === 'uphill' ? '↗' : '↘'} ${condition.grade}%`
      return new maplibregl.Marker({ element, anchor: 'center' }).setLngLat([condition.lng, condition.lat]).addTo(map)
    }) : []
    let frame = 0
    const updateVisibility = () => {
      window.cancelAnimationFrame(frame)
      frame = window.requestAnimationFrame(() => {
        const zoom = map.getZoom()
        const hasBuildings = is3DView && Boolean(map.getLayer('building-3d'))
        const isBlocked = (marker: MapLibreMarker) => {
          if (!hasBuildings) return false
          const pixel = map.project(marker.getLngLat())
          const { width, height } = map.getContainer().getBoundingClientRect()
          if (pixel.x < 0 || pixel.y < 0 || pixel.x > width || pixel.y > height) return true
          return map.queryRenderedFeatures(pixel, { layers: ['building-3d'] }).length > 0
        }
        peopleMarkersRef.current.forEach(marker => {
          const visible = zoom >= 11.5 && !(zoom >= 16 && isBlocked(marker))
          const scale = Math.max(25, Math.min(46, 30 + (zoom - 14) * 4))
          marker.getElement().style.width = `${scale}px`
          marker.getElement().style.height = `${scale * 1.85}px`
          marker.getElement().style.display = visible ? '' : 'none'
        })
        treeMarkersRef.current.forEach(marker => {
          const visible = zoom >= 11.5
          const scale = Math.max(19, Math.min(36, 22 + (zoom - 14) * 3))
          marker.getElement().style.width = `${scale}px`
          marker.getElement().style.height = `${scale * 1.48}px`
          marker.getElement().style.display = visible ? '' : 'none'
          marker.getElement().classList.toggle('is-close-view', zoom >= 15)
        })
        conditionMarkersRef.current.forEach(marker => {
          marker.getElement().style.display = zoom >= 14.5 && !isBlocked(marker) ? '' : 'none'
        })
        markersRef.current.forEach(marker => {
          marker.getElement().style.display = isBlocked(marker) ? 'none' : ''
        })
      })
    }
    map.on('zoom', updateVisibility)
    map.on('zoomend', updateVisibility)
    map.on('moveend', updateVisibility)
    map.on('move', updateVisibility)
    map.on('idle', updateVisibility)
    updateVisibility()
    return () => {
      window.cancelAnimationFrame(riderFrame)
      window.cancelAnimationFrame(frame)
      map.off('zoom', updateVisibility)
      map.off('zoomend', updateVisibility)
      map.off('moveend', updateVisibility)
      map.off('move', updateVisibility)
      map.off('idle', updateVisibility)
      peopleMarkersRef.current.forEach(marker => marker.remove())
      treeMarkersRef.current.forEach(marker => marker.remove())
      conditionMarkersRef.current.forEach(marker => marker.remove())
      peopleMarkersRef.current = []
      treeMarkersRef.current = []
      conditionMarkersRef.current = []
    }
  }, [is3DView, linePoints, locale, routeConditions, routePath, season, showCourse, showRiders, showRoadInfo, status])

  useEffect(() => {
    const map = mapRef.current
    if (!map || status !== 'ready') return
    const textField: ExpressionSpecification = locale !== 'ko'
      ? ['coalesce', ['get', `name:${locale}`], ['get', `name_${locale}`], ['get', 'name:en'], ['get', 'name_en'], ['get', 'name:latin'], ['get', 'name_latin'], ['case', ['==', ['get', 'class'], 'bus'], 'Bus Stop', ['get', 'name']]]
      : ['coalesce', ['get', 'name:ko'], ['get', 'name_ko'], ['get', 'name'], ['get', 'name:en']]
    for (const layer of map.getStyle().layers as Array<{ id: string; type: string; layout?: Record<string, unknown> }>) {
      if (layer.type === 'symbol' && layer.layout?.['text-field'] !== undefined) {
        map.setLayoutProperty(layer.id, 'text-field', textField)
      }
    }
  }, [locale, status])

  useEffect(() => {
    const map = mapRef.current
    if (!map || status !== 'ready') return
    userMarkerRef.current?.remove()
    userMarkerRef.current = null
    if (!userLocation) return
    const element = document.createElement('div')
    element.className = 'tour-journey-pin tour-journey-pin--start'
    const pinLabel = document.createElement('span')
    pinLabel.textContent = siteText(locale, 'Start', '출발')
    element.append(pinLabel)
    element.setAttribute('role', 'img')
    const locationLabel = siteText(locale, 'You are here', '내 위치')
    element.setAttribute('aria-label', userLocation.accuracy === undefined ? locationLabel : `${locationLabel} · ±${Math.round(userLocation.accuracy)} m`)
    element.title = userLocation.accuracy === undefined ? locationLabel : `${locationLabel} · ±${Math.round(userLocation.accuracy)} m`
    userMarkerRef.current = new maplibregl.Marker({ element, anchor: 'center' })
      .setLngLat([userLocation.lng, userLocation.lat]).addTo(map)
  }, [locale, status, userLocation])

  useEffect(() => {
    const map = mapRef.current
    if (!map || status !== 'ready') return
    pickupMarkerRef.current?.remove()
    pickupMarkerRef.current = null
    if (!pickupStation) return
    const element = document.createElement('div')
    element.className = 'tour-pickup-marker'
    const icon = document.createElement('span')
    icon.textContent = '🚲'
    const count = document.createElement('b')
    count.textContent = pickupStation.available === null ? '—' : String(pickupStation.available)
    element.append(icon, count)
    const label = siteText(locale, `${pickupStation.name} · ${pickupStation.available ?? 'unknown'} bikes available`, `${pickupStation.name} · 대여 가능 ${pickupStation.available ?? '확인 전'}대`)
    element.setAttribute('role', 'img')
    element.setAttribute('aria-label', label)
    element.title = label
    pickupMarkerRef.current = new maplibregl.Marker({ element, anchor: 'bottom' })
      .setLngLat([pickupStation.lng, pickupStation.lat]).addTo(map)
  }, [locale, pickupStation, status])

  useEffect(() => {
    const map = mapRef.current
    if (!map || status !== 'ready') return
    const routeSource = map.getSource('tour-route-line') as GeoJSONSource | undefined
    routeSource?.setData({
      type: 'Feature',
      properties: {},
      geometry: { type: 'LineString', coordinates: linePoints },
    })
    markersRef.current.forEach(marker => marker.remove())
    markersRef.current = []
    if (showCourse) activeStopIndexes.forEach(index => {
      const stop = route.stops[index]
      if (!stop || !points[index]) return
      const label = siteText(locale, stop.place, stop.placeKo)
      const element = document.createElement('button')
      element.type = 'button'
      element.className = `tour-3d-stop-marker${selectedStop === index ? ' is-selected' : ''}${viaStopIndex === index ? ' is-via' : ''}${originStopIndex === index ? ' is-origin' : ''}`
      element.setAttribute('aria-label', `${index + 1}. ${label}`)
      element.title = label
      const number = document.createElement('b')
      number.textContent = String(index + 1)
      const name = document.createElement('span')
      name.textContent = label
      element.append(number, name)
      element.addEventListener('click', () => onSelectStop(index))
      element.addEventListener('mouseenter', () => onHoverStop(index))
      element.addEventListener('focus', () => onHoverStop(index))
      element.addEventListener('blur', () => onHoverStop(null))
      markersRef.current.push(new maplibregl.Marker({ element, anchor: 'bottom' })
        .setLngLat([points[index].lng, points[index].lat])
        .addTo(map))
    })
  }, [activeStopIndexes, linePoints, locale, onHoverStop, onSelectStop, originStopIndex, points, route, selectedStop, showCourse, status, viaStopIndex])

  useEffect(() => {
    const map = mapRef.current
    if (!map || status !== 'ready' || !destinationPicking) return
    const pickDestination = (event: maplibregl.MapMouseEvent) => {
      const target = event.originalEvent.target
      if (target instanceof HTMLElement && target.closest('.maplibregl-ctrl, .tour-3d-stop-marker')) return
      onPickDestination({ lat: event.lngLat.lat, lng: event.lngLat.lng })
    }
    map.getCanvas().style.cursor = 'crosshair'
    map.on('click', pickDestination)
    return () => {
      map.off('click', pickDestination)
      map.getCanvas().style.cursor = ''
    }
  }, [destinationPicking, onPickDestination, status])

  useEffect(() => {
    const map = mapRef.current
    if (!map || status !== 'ready') return
    destinationMarkerRef.current?.remove()
    destinationMarkerRef.current = null
    const destinationPoint = customDestination ?? (selectedStop !== null ? points[selectedStop] : null)
    if (destinationPoint) {
      const element = document.createElement('div')
      element.className = 'tour-journey-pin tour-journey-pin--destination'
      const pinLabel = document.createElement('span')
      pinLabel.textContent = siteText(locale, 'End', '도착')
      element.append(pinLabel)
      destinationMarkerRef.current = new maplibregl.Marker({ element, anchor: 'bottom' })
        .setLngLat([destinationPoint.lng, destinationPoint.lat])
        .addTo(map)
    }
    return () => { destinationMarkerRef.current?.remove(); destinationMarkerRef.current = null }
  }, [customDestination, locale, points, selectedStop, status])

  useEffect(() => {
    const map = mapRef.current
    if (!map || status !== 'ready') return
    const visibility = showCourse ? 'visible' : 'none'
    map.setLayoutProperty('tour-route-casing', 'visibility', visibility)
    map.setLayoutProperty('tour-route-line', 'visibility', visibility)
  }, [showCourse, status])

  useEffect(() => {
    const map = mapRef.current
    if (!map || status !== 'ready') return
    const stops = routeGradientStops(elevationProfile)
    map.setPaintProperty('tour-route-line', 'line-gradient', ['interpolate', ['linear'], ['line-progress'], ...stops.flat()] as ExpressionSpecification)
  }, [elevationProfile, status])

  useEffect(() => {
    const map = mapRef.current
    if (!map || status !== 'ready') return
    markersRef.current.forEach((marker, index) => {
      marker.getElement().classList.toggle('is-selected', selectedStop === index)
    })
    if (!hasDestination && selectedStop === null && initialSeoulViewAtRef.current === null) {
      const [[west, south], [east, north]] = SEOUL_BIKE_MAP_BOUNDS_LONLAT
      const bounds = new maplibregl.LngLatBounds([west, south], [east, north])
      map.setPitch(0)
      map.fitBounds(bounds, { padding: { top: 48, right: 48, bottom: 48, left: 48 }, maxZoom: 9.5, pitch: 0, duration: 0 })
      initialSeoulViewAtRef.current = Date.now()
      return
    }
    if (!hasDestination && selectedStop === null && initialSeoulViewAtRef.current !== null) return
    if (!hasDestination && locationFocusRequest > 0 && selectedStop === null && latestUserLocation.current) return
    if (!hasDestination && locationFocusRequest === 0 && selectedStop === null) return
    if (hasDestination) {
      const bounds = new maplibregl.LngLatBounds()
      ;[...linePoints, ...(accessPath ?? []), ...(walkPath ?? [])].forEach(point => bounds.extend(point))
      map.fitBounds(bounds, { padding: { top: 72, right: 72, bottom: 72, left: 72 }, maxZoom: 15, pitch: isFlatMap ? 0 : 66, duration: 480 })
      return
    }
    if (accessPath && accessPath.length >= 2) {
      const bounds = new maplibregl.LngLatBounds()
      ;(selectedStop === null ? [...linePoints, ...accessPath, ...(walkPath ?? [])] : [...accessPath, ...(walkPath ?? [])]).forEach(point => bounds.extend(point))
      map.fitBounds(bounds, { padding: { top: 72, right: 72, bottom: 72, left: 72 }, maxZoom: 16.2, pitch: isFlatMap ? 0 : 66, duration: 480 })
      return
    }
    if (selectedStop !== null) {
      const point = points[selectedStop]
      map.flyTo({ center: [point.lng, point.lat], zoom: 17.1, pitch: isFlatMap ? 0 : 68, bearing: isFlatMap ? 0 : -12, duration: 1100, essential: false })
      return
    }
    const bounds = new maplibregl.LngLatBounds()
    linePoints.forEach(point => bounds.extend(point))
    map.fitBounds(bounds, { padding: { top: 48, right: 52, bottom: 48, left: 52 }, maxZoom: 15, pitch: isFlatMap ? 0 : 66, bearing: isFlatMap ? 0 : -6, duration: 480 })
  }, [accessPath, hasDestination, isFlatMap, linePoints, locationFocusRequest, points, selectedStop, status, walkPath])

  useEffect(() => {
    if (status !== 'ready') return
    mapRef.current?.setMaxBounds(locationOutsideMap ? null : SEOUL_BIKE_MAP_BOUNDS_LONLAT)
  }, [locationOutsideMap, status])

  useEffect(() => {
    const map = mapRef.current
    if (!map || status !== 'ready' || locationFocusRequest === 0 || locationFocusRequest === lastLocationFocusRequestRef.current || !userLocation) return
    if (locationFocusTimerRef.current !== null) window.clearTimeout(locationFocusTimerRef.current)
    const focusLocation = () => {
      lastLocationFocusRequestRef.current = locationFocusRequest
      const location = latestUserLocation.current ?? userLocation
      const heading = selectedStop === null ? location.heading ?? 0 : bearingToDestination(location, points[selectedStop])
      map.flyTo({ center: [location.lng, location.lat], zoom: 16, pitch: is3DView ? 50 : 0, bearing: is3DView ? heading : 0, duration: 700, essential: false })
      locationFocusTimerRef.current = null
    }
    const overviewAt = initialSeoulViewAtRef.current
    const delay = selectedStop === null && overviewAt !== null ? Math.max(0, 1_000 - (Date.now() - overviewAt)) : 0
    if (delay) locationFocusTimerRef.current = window.setTimeout(focusLocation, delay)
    else focusLocation()
    return () => {
      if (locationFocusTimerRef.current !== null) window.clearTimeout(locationFocusTimerRef.current)
    }
  }, [is3DView, locationFocusRequest, points, selectedStop, status, userLocation])

  useEffect(() => {
    const map = mapRef.current
    if (!map || status !== 'ready' || !zoomRequest) return
    map.stop().zoomTo(map.getZoom() + zoomRequest.delta, { duration: 0 })
  }, [status, zoomRequest])

  useEffect(() => {
    const map = mapRef.current
    if (!map || status !== 'ready') return
    const sourceId = 'tour-cctv-data'
    const clusterLayerId = 'tour-cctv-clusters'
    const countLayerId = 'tour-cctv-count'
    const pointLayerId = 'tour-cctv-points'
    if (!showCctv) {
      cctvPopupRef.current?.remove()
      cctvPopupRef.current = null
      for (const layerId of [clusterLayerId, countLayerId, pointLayerId]) {
        if (map.getLayer(layerId)) map.setLayoutProperty(layerId, 'visibility', 'none')
      }
      return
    }
    const data: GeoJSON.FeatureCollection<GeoJSON.Point> = {
      type: 'FeatureCollection',
      features: cctvCameras.map(camera => ({
        type: 'Feature',
        id: camera.id,
        properties: { ...camera },
        geometry: { type: 'Point', coordinates: [camera.lng, camera.lat] },
      })),
    }
    const source = map.getSource(sourceId) as GeoJSONSource | undefined
    if (source) source.setData(data)
    else {
      map.addSource(sourceId, { type: 'geojson', data, cluster: true, clusterRadius: 48, clusterMaxZoom: 16, maxzoom: 18 })
      map.addLayer({
        id: clusterLayerId,
        type: 'circle',
        source: sourceId,
        filter: ['has', 'point_count'],
        paint: {
          'circle-color': ['step', ['get', 'point_count'], '#7155a6', 20, '#604493', 100, '#4c347e'],
          'circle-radius': ['step', ['get', 'point_count'], 15, 20, 19, 100, 23],
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 2,
          'circle-opacity': .94,
        },
      })
      map.addLayer({
        id: countLayerId,
        type: 'symbol',
        source: sourceId,
        filter: ['has', 'point_count'],
        layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-size': 11, 'text-font': ['Open Sans Bold', 'Arial Unicode MS Bold'] },
        paint: { 'text-color': '#ffffff' },
      })
      map.addLayer({
        id: pointLayerId,
        type: 'circle',
        source: sourceId,
        filter: ['!', ['has', 'point_count']],
        minzoom: 12,
        paint: { 'circle-color': '#7155a6', 'circle-radius': 5, 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5 },
      })
    }
    for (const layerId of [clusterLayerId, countLayerId, pointLayerId]) {
      if (map.getLayer(layerId)) map.setLayoutProperty(layerId, 'visibility', 'visible')
    }
    const openCameraPopup = (event: maplibregl.MapMouseEvent) => {
      const feature = map.queryRenderedFeatures(event.point, { layers: [pointLayerId] })[0]
      if (!feature) return
      const properties = feature.properties ?? {}
      const popupContent = document.createElement('div')
      popupContent.className = 'tour-cctv-popup'
      const heading = document.createElement('strong')
      heading.textContent = String(properties.purpose || (siteText(locale, 'Public CCTV', '공공 CCTV')))
      const name = document.createElement('div')
      name.textContent = String(properties.name || '')
      const address = document.createElement('div')
      address.textContent = String(properties.address || (siteText(locale, 'Address not listed', '주소 정보 없음')))
      const metadata = document.createElement('small')
      metadata.textContent = `${siteText(locale, 'Cameras', '카메라')} ${String(properties.cameras || '—')} · ${String(properties.resolution || '—')} · ${String(properties.direction || '—')}`
      const date = document.createElement('small')
      date.textContent = `${siteText(locale, 'Data date', '자료 기준일')} ${String(properties.updatedAt || '—')}`
      const notice = document.createElement('small')
      notice.textContent = siteText(locale, 'Public installation record; no live video URL is provided.', '공개 설치 위치 정보입니다. 실시간 영상 주소는 제공되지 않습니다.')
      popupContent.append(heading, name, address, metadata, date, notice)
      const coordinates = (feature.geometry as GeoJSON.Point).coordinates as [number, number]
      cctvPopupRef.current?.remove()
      cctvPopupRef.current = new maplibregl.Popup({ closeButton: true, closeOnClick: true, maxWidth: '300px' })
        .setLngLat(coordinates).setDOMContent(popupContent).addTo(map)
    }
    const zoomCluster = (event: maplibregl.MapMouseEvent) => {
      const feature = map.queryRenderedFeatures(event.point, { layers: [clusterLayerId] })[0]
      if (!feature) return
      const coordinates = (feature.geometry as GeoJSON.Point).coordinates as [number, number]
      map.easeTo({ center: coordinates, zoom: Math.min(map.getZoom() + 2.2, 19), duration: 350 })
    }
    const setPointer = () => { map.getCanvas().style.cursor = 'pointer' }
    const clearPointer = () => { map.getCanvas().style.cursor = '' }
    map.on('click', clusterLayerId, zoomCluster)
    map.on('click', pointLayerId, openCameraPopup)
    map.on('mouseenter', clusterLayerId, setPointer)
    map.on('mouseleave', clusterLayerId, clearPointer)
    map.on('mouseenter', pointLayerId, setPointer)
    map.on('mouseleave', pointLayerId, clearPointer)
    return () => {
      map.off('click', clusterLayerId, zoomCluster)
      map.off('click', pointLayerId, openCameraPopup)
      map.off('mouseenter', clusterLayerId, setPointer)
      map.off('mouseleave', clusterLayerId, clearPointer)
      map.off('mouseenter', pointLayerId, setPointer)
      map.off('mouseleave', pointLayerId, clearPointer)
    }
  }, [cctvCameras, locale, showCctv, status])

  useEffect(() => {
    const map = mapRef.current
    if (!map || status !== 'ready') return
    restaurantMarkersRef.current.forEach(marker => marker.remove())
    restaurantMarkersRef.current = []
    if (!showRestaurants) return
    restaurants.forEach(place => {
      const element = document.createElement('button')
      element.type = 'button'
      element.className = `tour-restaurant-map-marker tour-restaurant-map-marker--${place.kind}`
      const kindLabel = place.kind === 'cafe' ? (siteText(locale, 'Cafe', '카페')) : (siteText(locale, 'Restaurant', '음식점'))
      element.setAttribute('aria-label', `${place.name} · ${kindLabel}`)
      element.title = place.name
      element.textContent = place.kind === 'cafe' ? '☕' : '식'
      element.addEventListener('click', event => { event.stopPropagation(); onFoodGuideOpen([place.lng, place.lat], element) })
      element.addEventListener('mouseenter', () => onFoodGuideOpen([place.lng, place.lat], element, true))
      element.addEventListener('focus', () => onFoodGuideOpen([place.lng, place.lat], element, true))
      restaurantMarkersRef.current.push(new maplibregl.Marker({ element, anchor: 'bottom' })
        .setLngLat([place.lng, place.lat])
        .addTo(map))
    })
  }, [locale, onFoodGuideOpen, restaurants, showRestaurants, status])

  useEffect(() => {
    const map = mapRef.current
    if (!map || status !== 'ready' || !rotationRequest) return
    if (rotationRequest.direction === 'up' || rotationRequest.direction === 'down') {
      if (is3DView) {
      const pitch = Math.max(0, Math.min(85, map.getPitch() + (rotationRequest.direction === 'up' ? 15 : -15)))
        map.easeTo({ pitch, duration: 420 })
      } else {
        map.panBy([0, rotationRequest.direction === 'up' ? -120 : 120], { duration: 350 })
      }
      return
    }
    const turn = rotationRequest.direction === 'left' ? -32 : 32
    const bearing = ((map.getBearing() + turn) % 360 + 360) % 360
    map.rotateTo(bearing, { duration: 420 })
  }, [is3DView, rotationRequest, status])

  useEffect(() => {
    const map = mapRef.current
    if (!map || status !== 'ready' || !map.getLayer('tour-imagery')) return
    map.setLayoutProperty('tour-imagery', 'visibility', showSatellite ? 'visible' : 'none')
    map.getStyle().layers.forEach(layer => {
      const sourceLayer = 'source-layer' in layer ? layer['source-layer'] : undefined
      if (layer.id === 'background' || layer.id === 'natural_earth' || (layer.type === 'fill' && SATELLITE_SURFACES.has(sourceLayer ?? ''))) {
        map.setLayoutProperty(layer.id, 'visibility', showSatellite ? 'none' : 'visible')
      }
    })
  }, [showSatellite, status])

  if (status === 'error') return <>
    <p className="tour-earth-notice" role="status">{siteText(locale, 'The 3D map could not load, so the basic route map is shown. Check your connection and try again.', '3D 지도 타일을 불러오지 못해 기본 코스 지도를 표시합니다. 네트워크 상태를 확인한 뒤 다시 시도해 주세요.')}</p>
    <div className="tour-map-error-fallback">{fallback}</div>
  </>

  const mapModeLabel = viewMode === 'city' ? (siteText(locale, '3D aerial map', '위성 3D 지도'))
    : viewMode === 'satellite' ? (siteText(locale, '2D satellite map', '2D 위성 지도'))
      : (siteText(locale, 'Flat map', '평면 지도'))

  return <div className={`tour-maplibre-3d${is3DView ? ` tour-scene-${season}` : ' tour-maplibre-2d'}${viewMode === 'satellite' ? ' tour-maplibre-satellite' : ''}`}>
    {status === 'loading' && <div className="tour-maplibre-fallback">{fallback}</div>}
    <div className="tour-maplibre-host" ref={host} style={{ visibility: status === 'loading' ? 'hidden' : 'visible' }} role="region" aria-label={`${siteText(locale, route.title, route.titleKo)} ${mapModeLabel}`} />
    {is3DView && nightSky && <div className={`tour-sky-stars tour-sky-stars--${season}`} aria-hidden="true"><i /></div>}
    {!isFlatMap && <button className="tour-map-style-toggle" type="button" aria-label={siteText(locale, 'Toggle satellite imagery', '위성 사진 배경 전환')} aria-pressed={satellite} onClick={() => setSatellite(value => !value)}>
      {siteText(locale, 'Satellite', '위성 사진')}
    </button>}
    {status === 'loading' && <p className="google-route-loading" role="status">{siteText(locale, viewMode === 'city' ? 'Loading the 3D city map…' : viewMode === 'satellite' ? 'Loading the 2D satellite map…' : 'Loading the flat map…', viewMode === 'city' ? '도시 3D 지도를 불러오는 중…' : viewMode === 'satellite' ? '2D 위성 지도를 불러오는 중…' : '평면 지도를 불러오는 중…')}</p>}
  </div>
}
