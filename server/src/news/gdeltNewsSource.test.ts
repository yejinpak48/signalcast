import { describe, expect, it, vi } from 'vitest'
import { GdeltNewsSource, MINIMUM_GDELT_REQUEST_INTERVAL_MILLISECONDS } from './gdeltNewsSource.js'

const SAMPLE_BODY = JSON.stringify({
  articles: [
    {
      url: 'https://news.example.com/bitcoin',
      title: 'Bitcoin rises',
      seendate: '20261130T031500Z',
      domain: 'news.example.com',
      language: 'English',
    },
  ],
})

function createSource(response: Response | Error, now: () => number = () => 0) {
  const fetchFunction = vi.fn<typeof fetch>(async () => {
    if (response instanceof Error) throw response
    return response.clone()
  })
  return { source: new GdeltNewsSource({ fetch: fetchFunction, now, timespanMinutes: 60 }), fetchFunction }
}

describe('GdeltNewsSource', () => {
  it('정상 응답이면 뉴스 목록을 돌려준다', async () => {
    const { source, fetchFunction } = createSource(new Response(SAMPLE_BODY, { status: 200 }))
    const result = await source.collectRecentNewsItems()
    expect(result).toMatchObject({ status: 'collected', skippedCount: 0 })
    expect(result.status === 'collected' && result.newsItems[0]?.title).toBe('Bitcoin rises')

    const [requestUrl, requestInit] = fetchFunction.mock.calls[0] ?? []
    expect(String(requestUrl)).toContain('api.gdeltproject.org')
    expect(new Headers(requestInit?.headers).get('User-Agent')).toBe('Signalcast/0.1 (news headline collector)')
  })

  it('429면 요청 간격 제한으로 알린다', async () => {
    const { source } = createSource(new Response('Please limit requests to one every 5 seconds', { status: 429 }))
    expect(await source.collectRecentNewsItems()).toEqual({ status: 'rate-limited' })
  })

  it('JSON이 아닌 안내 문구가 오면 실패로 알린다', async () => {
    const { source } = createSource(new Response('Your query was too short', { status: 200 }))
    expect(await source.collectRecentNewsItems()).toMatchObject({ status: 'failed', reason: /JSON이 아닙니다/ })
  })

  it('네트워크 오류나 다른 응답 코드도 실패로 알린다', async () => {
    expect(await createSource(new Error('offline')).source.collectRecentNewsItems()).toMatchObject({
      status: 'failed',
      reason: /offline/,
    })
    expect(
      await createSource(new Response('', { status: 503 })).source.collectRecentNewsItems(),
    ).toMatchObject({ status: 'failed', reason: /503/ })
  })

  it('직전 요청 뒤 충분히 기다리지 않았으면 요청을 보내지 않는다', async () => {
    let currentTime = 1_000_000
    const { source, fetchFunction } = createSource(new Response(SAMPLE_BODY), () => currentTime)

    await source.collectRecentNewsItems()
    currentTime += MINIMUM_GDELT_REQUEST_INTERVAL_MILLISECONDS - 1
    expect(await source.collectRecentNewsItems()).toEqual({ status: 'skipped-too-soon' })
    currentTime += 1
    expect((await source.collectRecentNewsItems()).status).toBe('collected')
    expect(fetchFunction).toHaveBeenCalledTimes(2)
  })
})
