import type { RouteAmenity } from '../services/routeConditions'
import type { SiteLocale } from '../services/siteLocale'

const convenienceBrands = [
  { pattern: /^(?:gs\s*25|지에스\s*(?:25|이십오)?)/i, ko: 'GS25', en: 'GS25' },
  { pattern: /^(?:cu(?=$|[^a-z])|씨유)/i, ko: 'CU', en: 'CU' },
  { pattern: /^(?:세븐\s*일레븐|7[\s-]*eleven)/i, ko: '세븐일레븐', en: '7-Eleven' },
  { pattern: /^(?:이마트\s*24|e\s*mart\s*24)/i, ko: '이마트24', en: 'emart24' },
  { pattern: /^(?:미니\s*스톱|mini\s*stop)/i, ko: '미니스톱', en: 'Ministop' },
]

export function convenienceStoreBrand(name: string | undefined, locale: SiteLocale) {
  const brand = name && convenienceBrands.find(({ pattern }) => pattern.test(name.trim()))
  return brand ? (locale === 'ko' ? brand.ko : brand.en) : undefined
}

export function amenityMarkerLabel(amenity: RouteAmenity, fallback: string, locale: SiteLocale) {
  if (amenity.kind !== 'convenience') return fallback
  return convenienceStoreBrand(amenity.name, locale) ?? (amenity.name?.trim() || fallback)
}

export function amenityMarkerContent(icon: string, label: string) {
  const content = document.createElement('span')
  content.className = 'tour-amenity-content'
  const glyph = document.createElement('span')
  glyph.setAttribute('aria-hidden', 'true')
  glyph.textContent = icon
  const name = document.createElement('b')
  name.textContent = label
  content.append(glyph, name)
  return content
}
