import { createHash } from 'node:crypto'

/** 같은 기사를 다른 주소로 두 번 저장하지 않도록 지우는 추적용 쿼리 파라미터 */
const TRACKING_QUERY_PARAMETER_PATTERN = /^(utm_\w+|fbclid|gclid|mc_cid|mc_eid|ref|cmpid|ocid)$/i

const MAXIMUM_TITLE_LENGTH = 300

/**
 * 원문 URL을 비교하기 좋은 형태로 정리한다.
 * http(s)가 아니거나 형식이 잘못된 주소는 null을 돌려준다.
 */
export function canonicalizeArticleUrl(rawUrl: string): string | null {
  let url: URL
  try {
    url = new URL(rawUrl.trim())
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null

  url.hash = ''
  url.hostname = url.hostname.toLowerCase()
  for (const parameterName of [...url.searchParams.keys()]) {
    if (TRACKING_QUERY_PARAMETER_PATTERN.test(parameterName)) url.searchParams.delete(parameterName)
  }
  url.searchParams.sort()
  if (url.pathname.length > 1 && url.pathname.endsWith('/')) {
    url.pathname = url.pathname.replace(/\/+$/, '')
  }
  return url.toString()
}

/**
 * 정리한 URL로 뉴스 id를 만든다. 같은 기사는 늘 같은 id가 된다.
 * 원문 링크는 그대로 두고, 비교할 때만 www. 유무를 같게 본다.
 */
export function createNewsId(canonicalUrl: string): string {
  const comparisonUrl = new URL(canonicalUrl)
  comparisonUrl.hostname = comparisonUrl.hostname.replace(/^www\./, '')
  return createHash('sha256').update(comparisonUrl.toString()).digest('hex').slice(0, 32)
}

/** 제목의 공백을 정리한다. 비었거나 지나치게 길면 null */
export function normalizeTitle(rawTitle: string): string | null {
  const title = rawTitle.replace(/\s+/g, ' ').trim()
  if (title === '' || title.length > MAXIMUM_TITLE_LENGTH) return null
  return title
}

/** 매체 도메인에서 앞의 www.를 뗀다 */
export function normalizeSourceDomain(rawDomain: string): string | null {
  const domain = rawDomain.trim().toLowerCase().replace(/^www\./, '')
  return domain === '' ? null : domain
}
