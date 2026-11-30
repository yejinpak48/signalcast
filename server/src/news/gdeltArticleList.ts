import type { NewsItem } from '../storage/newsRepository.js'
import {
  canonicalizeArticleUrl,
  createNewsId,
  normalizeSourceDomain,
  normalizeTitle,
} from './headlineNormalization.js'
import { titleMentionsSearchTerm } from './newsSearchTerms.js'

/**
 * GDELT DOC 2.0 API의 artlist(JSON) 응답 처리.
 * 응답에서 쓰는 필드는 url, title, seendate, domain, language뿐이다.
 * 기사 본문은 GDELT가 주지 않으며, 원문 페이지를 따로 가져오지도 않는다.
 */

export const GDELT_DOC_API_URL = 'https://api.gdeltproject.org/api/v2/doc/doc'

export interface GdeltArticleListRequest {
  searchTerms: readonly string[]
  /** 최근 몇 분 동안 GDELT가 발견한 기사를 찾을지. GDELT 최소값은 15분 */
  timespanMinutes: number
  /** GDELT 최대값은 250 */
  maximumRecords: number
}

export function buildGdeltArticleListUrl({
  searchTerms,
  timespanMinutes,
  maximumRecords,
}: GdeltArticleListRequest): string {
  // OR 묶음은 괄호로 감싸야 한다. 여러 단어로 된 검색어는 따옴표로 묶는다.
  const quotedTerms = searchTerms.map((term) => (term.includes(' ') ? `"${term}"` : term))
  const url = new URL(GDELT_DOC_API_URL)
  url.searchParams.set('query', `(${quotedTerms.join(' OR ')}) sourcelang:english`)
  url.searchParams.set('mode', 'artlist')
  url.searchParams.set('format', 'json')
  url.searchParams.set('sort', 'datedesc')
  url.searchParams.set('timespan', `${Math.max(15, Math.round(timespanMinutes))}min`)
  url.searchParams.set('maxrecords', String(Math.min(250, Math.max(1, Math.round(maximumRecords)))))
  return url.toString()
}

/** GDELT seendate (예: 20261130T031500Z)를 ISO 8601로 바꾼다. 형식이 다르면 null */
export function parseGdeltSeenDate(seenDate: string): string | null {
  const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(seenDate.trim())
  if (match === null) return null
  const [, year, month, day, hour, minute, second] = match
  const date = new Date(`${year}-${month}-${day}T${hour}:${minute}:${second}Z`)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

function readStringField(record: Record<string, unknown>, field: string): string | null {
  const value = record[field]
  return typeof value === 'string' ? value : null
}

function toNewsItem(article: unknown): NewsItem | null {
  if (typeof article !== 'object' || article === null) return null
  const record = article as Record<string, unknown>

  const rawUrl = readStringField(record, 'url')
  const rawTitle = readStringField(record, 'title')
  const rawSeenDate = readStringField(record, 'seendate')
  const rawDomain = readStringField(record, 'domain')
  if (rawUrl === null || rawTitle === null || rawSeenDate === null || rawDomain === null) return null

  const url = canonicalizeArticleUrl(rawUrl)
  const title = normalizeTitle(rawTitle)
  const collectedAt = parseGdeltSeenDate(rawSeenDate)
  const sourceDomain = normalizeSourceDomain(rawDomain)
  if (url === null || title === null || collectedAt === null || sourceDomain === null) return null

  const language = readStringField(record, 'language')
  return {
    id: createNewsId(url),
    title,
    url,
    sourceDomain,
    sourceLanguage: language === null || language.trim() === '' ? null : language.trim(),
    collectedAt,
    sourceApi: 'gdelt',
  }
}

export interface ParsedGdeltArticleList {
  newsItems: NewsItem[]
  /** 형식이 잘못됐거나, 제목에 검색어가 없거나, 같은 기사가 겹쳐서 버린 항목 수 */
  skippedCount: number
}

/**
 * artlist 응답 JSON을 뉴스 목록으로 바꾼다.
 * 결과가 없으면 GDELT는 articles 없이 빈 객체를 줄 수 있으므로 빈 목록으로 본다.
 * 응답 전체의 형식이 잘못됐으면 오류를 던진다.
 */
export function parseGdeltArticleList(responseBody: unknown): ParsedGdeltArticleList {
  if (typeof responseBody !== 'object' || responseBody === null || Array.isArray(responseBody)) {
    throw new TypeError('GDELT 응답이 JSON 객체가 아닙니다')
  }
  const articles = (responseBody as Record<string, unknown>)['articles']
  if (articles === undefined) return { newsItems: [], skippedCount: 0 }
  if (!Array.isArray(articles)) throw new TypeError('GDELT 응답의 articles가 배열이 아닙니다')

  const newsItemsById = new Map<string, NewsItem>()
  let skippedCount = 0
  for (const article of articles) {
    const newsItem = toNewsItem(article)
    if (newsItem === null || !titleMentionsSearchTerm(newsItem.title) || newsItemsById.has(newsItem.id)) {
      skippedCount += 1
      continue
    }
    newsItemsById.set(newsItem.id, newsItem)
  }
  return { newsItems: [...newsItemsById.values()], skippedCount }
}
