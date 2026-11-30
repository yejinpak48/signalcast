import { describe, expect, it } from 'vitest'
import gdeltFixture from './fixtures/gdeltArticleList.json' with { type: 'json' }
import { buildGdeltArticleListUrl, parseGdeltArticleList, parseGdeltSeenDate } from './gdeltArticleList.js'
import { titleMentionsSearchTerm } from './newsSearchTerms.js'

describe('buildGdeltArticleListUrl', () => {
  it('검색어를 괄호 안 OR로 묶고 영어 기사만, 최근 순으로 요청한다', () => {
    const url = new URL(
      buildGdeltArticleListUrl({ searchTerms: ['bitcoin', 'ether'], timespanMinutes: 60, maximumRecords: 100 }),
    )
    expect(url.origin + url.pathname).toBe('https://api.gdeltproject.org/api/v2/doc/doc')
    expect(url.searchParams.get('query')).toBe('(bitcoin OR ether) sourcelang:english')
    expect(url.searchParams.get('mode')).toBe('artlist')
    expect(url.searchParams.get('format')).toBe('json')
    expect(url.searchParams.get('sort')).toBe('datedesc')
    expect(url.searchParams.get('timespan')).toBe('60min')
    expect(url.searchParams.get('maxrecords')).toBe('100')
  })

  it('GDELT 허용 범위(최소 15분, 최대 250건)를 넘지 않는다', () => {
    const url = new URL(buildGdeltArticleListUrl({ searchTerms: ['bitcoin'], timespanMinutes: 1, maximumRecords: 999 }))
    expect(url.searchParams.get('timespan')).toBe('15min')
    expect(url.searchParams.get('maxrecords')).toBe('250')
  })
})

describe('parseGdeltSeenDate', () => {
  it('GDELT 시각 형식을 ISO로 바꾸고 다른 형식은 버린다', () => {
    expect(parseGdeltSeenDate('20261130T031500Z')).toBe('2026-11-30T03:15:00.000Z')
    expect(parseGdeltSeenDate('2026-11-30 03:15')).toBeNull()
    expect(parseGdeltSeenDate('20261340T031500Z')).toBeNull()
  })
})

describe('titleMentionsSearchTerm', () => {
  it('제목에 코인 이름이나 일반 암호화폐 단어가 단어로 있을 때만 참이다', () => {
    expect(titleMentionsSearchTerm('Bitcoin rises')).toBe(true)
    expect(titleMentionsSearchTerm('Crypto market wrap')).toBe(true)
    expect(titleMentionsSearchTerm('Central bank holds rates')).toBe(false)
    expect(titleMentionsSearchTerm('Ethernet standard updated')).toBe(false)
  })
})

describe('parseGdeltArticleList', () => {
  it('고정 응답에서 쓸 수 있는 뉴스만 정리해서 돌려준다', () => {
    const { newsItems, skippedCount } = parseGdeltArticleList(gdeltFixture)

    expect(newsItems.map((newsItem) => newsItem.title)).toEqual([
      'Bitcoin ETF flows rise for third week',
      'Solana validators report brief outage',
      'Crypto market wrap: XRP and Dogecoin lead weekly moves',
    ])
    // 같은 기사 링크 1, 제목에 검색어 없음 1, ftp 주소 1, 시각 형식 오류 1
    expect(skippedCount).toBe(4)

    expect(newsItems[0]).toMatchObject({
      url: 'https://www.news.example.com/markets/bitcoin-etf-flows?id=7',
      sourceDomain: 'news.example.com',
      sourceLanguage: 'English',
      collectedAt: '2026-11-30T03:15:00.000Z',
      sourceApi: 'gdelt',
    })
    expect(newsItems[2]?.sourceLanguage).toBeNull()
  })

  it('저장하는 필드에 본문이나 이미지 주소가 없다', () => {
    const [firstNewsItem] = parseGdeltArticleList(gdeltFixture).newsItems
    expect(Object.keys(firstNewsItem ?? {}).sort()).toEqual(
      ['collectedAt', 'id', 'sourceApi', 'sourceDomain', 'sourceLanguage', 'title', 'url'].sort(),
    )
  })

  it('결과가 없는 빈 객체는 빈 목록이다', () => {
    expect(parseGdeltArticleList({})).toEqual({ newsItems: [], skippedCount: 0 })
  })

  it('응답 전체 형식이 잘못되면 오류를 던진다', () => {
    expect(() => parseGdeltArticleList('text')).toThrow(/JSON 객체/)
    expect(() => parseGdeltArticleList({ articles: 'x' })).toThrow(/배열/)
  })
})
