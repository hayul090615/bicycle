/**
 * 타자 게임용 Leaflet 지도다. 선택한 구와 대여소, 이동 경로를 표시하고 진행 중인 자전거를 따라 지도 중심을 조절한다.
 */
import { Fragment, memo, useEffect, useMemo, useRef, useState } from 'react'
import { divIcon, latLngBounds, type FitBoundsOptions, type LatLngExpression } from 'leaflet'
import { CircleMarker, GeoJSON, MapContainer, Marker, Polygon, Polyline, TileLayer, Tooltip, useMap, useMapEvents } from 'react-leaflet'
import type { BikeStation, DistrictCourse, GeoPoint } from '../types/game'
import { getGeoPosition, getGeoRouteSlice } from '../utils/geoRoutePosition'
import type { StationDataStatus } from '../hooks/useBikeStations'
import { BIKE_IMAGE_PATH } from './BikeMarker'
import { districtFeatureMap, getFeatureCoordinates, type Coordinate, type DistrictGeoFeature } from '../data/districtGeoData'
import type { SeoulDistrict } from '../data/districtCourses'
import { SEOUL_BOUNDARY, SEOUL_BOUNDARY_COLOR, SEOUL_BOUNDARY_WIDTH, SEOUL_BOUNDARY_ACCENT_COLOR, SEOUL_BOUNDARY_ACCENT_WIDTH, SEOUL_AREA_COLOR, SEOUL_AREA_OPACITY, SEOUL_OUTSIDE_MASK, SEOUL_OUTSIDE_DIM_COLOR, SEOUL_OUTSIDE_DIM_OPACITY } from '../data/seoulBoundary'

const SEOUL_BOUNDARY_LATLNG = SEOUL_BOUNDARY.map(([lng, lat]) => [lat, lng] as LatLngExpression)
const SEOUL_MASK_LATLNG = SEOUL_OUTSIDE_MASK.geometry.coordinates.map(ring => ring.map(([lng, lat]) => [lat, lng] as LatLngExpression))

interface CourseMapProps {
  course: DistrictCourse
  stationIndex: number
  segmentProgress: number
  isWrong: boolean
  errorPulse: number
  arrivalPulse: number
  dataStatus: StationDataStatus
  lightMode: boolean
  allDistrictStations: BikeStation[]
  playedStationIds: readonly string[]
}

const geoPoints = (course: DistrictCourse, index: number): GeoPoint[] => {
  const start = course.stations[index]
  const end = course.stations[index + 1]
  if (!end) return [{ lat: start.lat, lng: start.lng }]
  return [{ lat: start.lat, lng: start.lng }, ...(start.geoRouteToNext ?? []), { lat: end.lat, lng: end.lng }]
}

const toLatLngs = (points: GeoPoint[]): LatLngExpression[] => points.map(({ lat, lng }) => [lat, lng])

/** 게임 지도 표시용 구 경계를 중심 기준으로 확장한 새 객체를 만든다. */
function expandDistrictFeature(feature: DistrictGeoFeature, scale = 1.1): DistrictGeoFeature {
  const coordinates = getFeatureCoordinates(feature)
  const centerLng = coordinates.reduce((sum, point) => sum + point[0], 0) / coordinates.length
  const centerLat = coordinates.reduce((sum, point) => sum + point[1], 0) / coordinates.length
  const expandRing = (ring: Coordinate[]) => ring.map(([lng, lat]) => [
    centerLng + (lng - centerLng) * scale,
    centerLat + (lat - centerLat) * scale,
  ] as Coordinate)

  if (feature.geometry.type === 'Polygon') {
    return {
      ...feature,
      geometry: { type: 'Polygon', coordinates: (feature.geometry.coordinates as Coordinate[][]).map(expandRing) },
    }
  }
  return {
    ...feature,
    geometry: { type: 'MultiPolygon', coordinates: (feature.geometry.coordinates as Coordinate[][][]).map((polygon) => polygon.map(expandRing)) },
  }
}

/** 게임의 현재 대여소 구간이 보이도록 지도 위치를 조정한다. */
function FollowCourse({ course, stationIndex }: { course: DistrictCourse; stationIndex: number }) {
  const map = useMap()
  // useRef는 지도 객체나 이전 값을 기억하는 상자다. current를 바꿔도 화면을 다시 그리지는 않는다.
  const courseZoomRef = useRef<number | null>(null)
  // 화면이 열리거나 대괄호 안의 값이 바뀌면 실행한다. return 안의 함수는 이전 작업을 정리할 때 실행된다.
  useEffect(() => {
    const visibleStations = course.stations.slice(stationIndex, Math.min(course.stations.length, stationIndex + 2))
    const bounds = latLngBounds(visibleStations.map((station) => [station.lat, station.lng]))
    map.invalidateSize({ animate: false })
    const options: FitBoundsOptions = {
      paddingTopLeft: [120, 145],
      paddingBottomRight: [120, 235],
      maxZoom: 16.75,
      animate: false,
    }
    if (stationIndex === 0 || courseZoomRef.current === null) {
      map.fitBounds(bounds, options)
      courseZoomRef.current = map.getZoom()
      return
    }
    map.flyTo(bounds.getCenter(), courseZoomRef.current, { animate: true, duration: .65 })
  }, [course, map, stationIndex])
  return null
}

/** Leaflet 확대 수준이 변할 때 이 화면을 사용하는 부모 화면에 알린다. */
function ZoomObserver({ onZoomChange }: { onZoomChange: (zoom: number) => void }) {
  const zoomBand = useRef<number | null>(null)
  const map = useMapEvents({
    zoomstart: () => map.getContainer().classList.add('map-is-zooming'),
    zoom: () => {
      const zoom = map.getZoom()
      const nextBand = zoom <= 12.5 ? 0 : zoom <= 14 ? 1 : 2
      if (nextBand !== zoomBand.current) {
        zoomBand.current = nextBand
        onZoomChange(zoom)
      }
    },
    zoomend: () => {
      map.getContainer().classList.remove('map-is-zooming')
      zoomBand.current = map.getZoom() <= 12.5 ? 0 : map.getZoom() <= 14 ? 1 : 2
      onZoomChange(map.getZoom())
    },
  })
  useEffect(() => {
    onZoomChange(map.getZoom())
    return () => map.getContainer().classList.remove('map-is-zooming')
  }, [map, onZoomChange])
  return null
}

const DistrictBaseLayer = memo(function DistrictBaseLayer({ feature, lightMode }: { feature: DistrictGeoFeature; lightMode: boolean }) {
  // 같은 입력이면 전에 계산한 값을 다시 쓴다. 대괄호 안의 값이 바뀔 때만 새로 계산한다.
  const expandedFeature = useMemo(() => expandDistrictFeature(feature), [feature])
  // 아래 JSX는 화면에 보일 내용이다. 중괄호 안에는 위에서 계산한 값이나 버튼 동작을 넣는다.
  return <>
    <GeoJSON data={expandedFeature as never} interactive={false}
      style={{ color: lightMode ? '#fff4dc' : '#020e12', weight: 8, opacity: .72, fillColor: lightMode ? '#4d63a8' : '#0d5260', fillOpacity: lightMode ? .08 : .22 }} />
    <GeoJSON data={expandedFeature as never} interactive={false}
      style={{ color: lightMode ? '#e66a00' : '#ffb547', weight: 3.2, opacity: 1, dashArray: '9 7', fillColor: lightMode ? '#4d63a8' : '#0d5260', fillOpacity: lightMode ? .06 : .12 }} />
  </>
})

const statusText: Record<StationDataStatus, string> = {
  snapshot: '서울시 공식 데이터 · 2026.06',
  loading: '서울시 API 연결 중…',
  live: '서울시 API 최신 데이터',
  fallback: 'API 연결 실패 · 공식 스냅샷',
}

export function CourseMap({ course, stationIndex, segmentProgress, isWrong, errorPulse, arrivalPulse, dataStatus, lightMode, allDistrictStations, playedStationIds }: CourseMapProps) {
  // useState는 화면에 필요한 값을 기억한다. set으로 시작하는 함수를 부르면 새 값으로 화면도 바뀐다.
  const [mapZoom, setMapZoom] = useState(13)
  const current = course.stations[stationIndex]
  const districtFeature = districtFeatureMap[course.district as SeoulDistrict]
  const next = course.stations[stationIndex + 1]
  const currentPath = geoPoints(course, stationIndex)
  const position = getGeoPosition(currentPath, segmentProgress)
  const facing = !next || next.lng >= current.lng ? 1 : -1
  const courseStationIds = useMemo(() => new Set(course.stations.map((station) => station.id)), [course.stations])
  const playedIds = useMemo(() => new Set(playedStationIds), [playedStationIds])
  const backgroundStations = useMemo(
    () => allDistrictStations.filter((station) => !courseStationIds.has(station.id)),
    [allDistrictStations, courseStationIds],
  )
  const bikeIcon = useMemo(() => divIcon({
    className: `bike-map-marker ${isWrong ? 'bike-map-marker--wrong' : ''} ${arrivalPulse > 0 && segmentProgress === 0 ? 'bike-map-marker--arriving' : ''}`,
    html: `<span class="bike-map-halo"><img src="${BIKE_IMAGE_PATH}" alt="" style="transform:scaleX(${facing})" /></span>`,
    iconSize: [48, 48],
    // 자전거는 좌표 위쪽, 대여소명은 아래쪽에 두어 서로 가리지 않는다.
    iconAnchor: [24, 43],
  }), [arrivalPulse, errorPulse, facing, isWrong, segmentProgress])

  return <section className="course-map-card course-map-card--real" aria-label="실제 따릉이 대여소 지도">
    <div className="map-caption map-caption--overlay">
      <span className={`data-status data-status--${dataStatus}`}>{statusText[dataStatus]}</span>
      <span><i className="legend-dot legend-dot--boundary" />코스 구역</span>
      <span><i className="legend-dot legend-dot--next-course" />다음 코스</span>
      <span><i className="legend-dot legend-dot--played" />플레이 완료</span>
      <span><i className="legend-dot legend-dot--route" />남은 코스</span>
      <span><i className="legend-dot legend-dot--done" />통과</span>
      <span><i className="legend-dot legend-dot--active" />이동 중</span>
    </div>
    <MapContainer className={`leaflet-course-map ${mapZoom <= 12.5 ? 'map-zoom--far' : mapZoom <= 14 ? 'map-zoom--medium' : 'map-zoom--near'}`} center={[current.lat, current.lng]} zoom={13} zoomSnap={.25} preferCanvas
      dragging touchZoom doubleClickZoom scrollWheelZoom
      boxZoom keyboard zoomControl={false}>
      <TileLayer url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' />
      <FollowCourse course={course} stationIndex={stationIndex} />
      <ZoomObserver onZoomChange={setMapZoom} />
      <Polygon positions={SEOUL_MASK_LATLNG} pathOptions={{ stroke: false, fillColor: SEOUL_OUTSIDE_DIM_COLOR, fillOpacity: SEOUL_OUTSIDE_DIM_OPACITY, fillRule: 'evenodd' }} interactive={false} />
      <Polygon positions={SEOUL_BOUNDARY_LATLNG} pathOptions={{ stroke: false, fillColor: SEOUL_AREA_COLOR, fillOpacity: SEOUL_AREA_OPACITY }} interactive={false} />
      <DistrictBaseLayer feature={districtFeature} lightMode={lightMode} />
      {backgroundStations.map((station) => {
        const played = playedIds.has(station.id)
        return <CircleMarker key={`background-${station.id}`} center={[station.lat, station.lng]} radius={played ? 3.5 : 3}
          interactive={false} pathOptions={{
            color: played ? (lightMode ? '#527f77' : '#6a9f98') : (lightMode ? '#c86b00' : '#ffb547'),
            fillColor: played ? (lightMode ? '#9abbb4' : '#446b68') : 'transparent',
            fillOpacity: played ? .72 : 0,
            opacity: .82,
            weight: played ? 1.5 : 2,
          }} />
      })}
      {course.stations.slice(0, -1).map((station, index) => {
        const points = geoPoints(course, index)
        const passed = index < stationIndex
        const active = index === stationIndex
        return <Fragment key={`route-${station.id}`}>
          <Polyline positions={toLatLngs(points)} pathOptions={{ color: lightMode ? '#5946c9' : '#39c8ff', weight: 6, opacity: .92, lineCap: 'round', lineJoin: 'round' }} />
          {passed && <Polyline positions={toLatLngs(points)} pathOptions={{ color: lightMode ? '#00a982' : '#54ffb2', weight: 7, lineCap: 'round', lineJoin: 'round' }} />}
          {active && <Polyline positions={toLatLngs(getGeoRouteSlice(points, segmentProgress))} pathOptions={{ color: lightMode ? '#ffce35' : '#f0ff54', weight: 9, lineCap: 'round', lineJoin: 'round' }} />}
        </Fragment>
      })}

      {course.stations.map((station, index) => {
        const active = index === stationIndex
        const passed = index < stationIndex
        const labelStep = mapZoom <= 12.5 ? 6 : mapZoom <= 14 ? 3 : 1
        const showLabel = active || index === 0 || index === course.stations.length - 1 || index % labelStep === 0
        return <CircleMarker key={`course-${station.id}`} center={[station.lat, station.lng]} radius={active ? 8 : 6}
          pathOptions={{
            color: active ? (lightMode ? '#9b7500' : '#f0ff54') : (lightMode ? '#fff' : '#d7f5ff'),
            fillColor: passed ? (lightMode ? '#00a982' : '#54ffb2') : active ? (lightMode ? '#ffce35' : '#203c49') : (lightMode ? '#5946c9' : '#238ab0'),
            fillOpacity: 1,
            weight: 3,
          }}>
          {showLabel && <Tooltip permanent direction={active ? 'bottom' : index % 2 === 0 ? 'left' : 'right'}
              offset={active ? [0, 12] : index % 2 === 0 ? [-8, 0] : [8, 0]}
              className={`route-station-name ${active ? 'route-station-name--active' : ''}`}>
              {station.typingName ?? station.name}
            </Tooltip>}
        </CircleMarker>
      })}

      <Polyline positions={SEOUL_BOUNDARY_LATLNG} pathOptions={{ color: SEOUL_BOUNDARY_ACCENT_COLOR, weight: SEOUL_BOUNDARY_ACCENT_WIDTH, opacity: 1, lineCap: 'round', lineJoin: 'round' }} interactive={false} />
      <Polyline positions={SEOUL_BOUNDARY_LATLNG} pathOptions={{ color: SEOUL_BOUNDARY_COLOR, weight: SEOUL_BOUNDARY_WIDTH, opacity: 1, dashArray: '10 7', lineCap: 'round', lineJoin: 'round' }} interactive={false} />
      <Marker key={`bike-${errorPulse}-${arrivalPulse}`} position={[position.lat, position.lng]} icon={bikeIcon} zIndexOffset={1000} />
    </MapContainer>
  </section>
}
