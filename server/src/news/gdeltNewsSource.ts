import type { NewsItem } from '../storage/newsRepository.js'
import { buildGdeltArticleListUrl, parseGdeltArticleList } from './gdeltArticleList.js'
import { NEWS_SEARCH_TERMS } from './newsSearchTerms.js'

/** GDELT 안내: 요청은 5초에 한 번까지. 여유를 두고 지킨다 */
export const MINIMUM_GDELT_REQUEST_INTERVAL_MILLISECONDS = 10_000
const REQUEST_TIMEOUT_MILLISECONDS = 20_000
const MAXIMUM_RECORDS_PER_REQUEST = 100
/** 개인 정보 없이 서비스 이름만 밝힌다 */
const USER_AGENT = 'Signalcast/0.1 (news headline collector)'

export type GdeltCollectionResult =
  | { status: 'collected'; newsItems: NewsItem[]; skippedCount: number }
  /** GDELT가 요청 간격 제한으로 거절했다. 다음 주기에 다시 시도한다 */
  | { status: 'rate-limited' }
  /** 이 서버가 직전 요청 뒤 충분히 기다리지 않아 요청을 보내지 않았다 */
  | { status: 'skipped-too-soon' }
  | { status: 'failed'; reason: string }

export interface GdeltNewsSourceOptions {
  fetch?: typeof fetch
  now?: () => number
  /** 몇 분 범위의 기사를 찾을지. 수집 주기보다 조금 넓게 잡아 빠지는 기사를 줄인다 */
  timespanMinutes: number
}

export class GdeltNewsSource {
  readonly #fetch: typeof fetch
  readonly #now: () => number
  readonly #timespanMinutes: number
  #lastRequestStartedAt: number | null = null

  constructor({ fetch: fetchFunction = fetch, now = Date.now, timespanMinutes }: GdeltNewsSourceOptions) {
    this.#fetch = fetchFunction
    this.#now = now
    this.#timespanMinutes = timespanMinutes
  }

  async collectRecentNewsItems(): Promise<GdeltCollectionResult> {
    const startedAt = this.#now()
    if (
      this.#lastRequestStartedAt !== null &&
      startedAt - this.#lastRequestStartedAt < MINIMUM_GDELT_REQUEST_INTERVAL_MILLISECONDS
    ) {
      return { status: 'skipped-too-soon' }
    }
    this.#lastRequestStartedAt = startedAt

    const requestUrl = buildGdeltArticleListUrl({
      searchTerms: NEWS_SEARCH_TERMS,
      timespanMinutes: this.#timespanMinutes,
      maximumRecords: MAXIMUM_RECORDS_PER_REQUEST,
    })

    let response: Response
    try {
      response = await this.#fetch(requestUrl, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MILLISECONDS),
      })
    } catch (error) {
      return { status: 'failed', reason: `GDELT 요청 실패: ${error instanceof Error ? error.message : String(error)}` }
    }

    if (response.status === 429) return { status: 'rate-limited' }
    if (!response.ok) return { status: 'failed', reason: `GDELT 응답 코드 ${response.status}` }

    // 질의 오류나 제한 안내는 JSON이 아니라 일반 텍스트로 온다
    const responseText = await response.text()
    let responseBody: unknown
    try {
      responseBody = JSON.parse(responseText)
    } catch {
      return { status: 'failed', reason: `GDELT 응답이 JSON이 아닙니다: ${responseText.slice(0, 120)}` }
    }

    try {
      return { status: 'collected', ...parseGdeltArticleList(responseBody) }
    } catch (error) {
      return { status: 'failed', reason: error instanceof Error ? error.message : String(error) }
    }
  }
}
