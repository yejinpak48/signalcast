import { beforeEach, describe, expect, it } from 'vitest'
import { IN_MEMORY_DATABASE, openDatabase } from './database.js'
import { NewsRepository, type AnalysisProvenance, type NewsItem } from './newsRepository.js'

const FIXED_NOW = new Date('2026-11-30T03:00:00.000Z')

const PROVENANCE: AnalysisProvenance = {
  provider: 'fake',
  model: 'fake-model',
  promptVersion: 'test-1',
  analyzedAt: '2026-11-30T03:05:00.000Z',
}

function createNewsItem(id: string, collectedAt: string): NewsItem {
  return {
    id,
    title: `Headline ${id}`,
    url: `https://news.example.com/${id}`,
    sourceDomain: 'news.example.com',
    sourceLanguage: 'English',
    collectedAt,
    sourceApi: 'gdelt',
  }
}

describe('NewsRepository', () => {
  let repository: NewsRepository

  beforeEach(() => {
    repository = new NewsRepository(openDatabase(IN_MEMORY_DATABASE), () => FIXED_NOW)
  })

  it('새 뉴스만 저장하고 같은 id나 URL은 건너뛴다', () => {
    const first = createNewsItem('a', '2026-11-30T01:00:00.000Z')
    expect(repository.insertNewsItems([first, createNewsItem('b', '2026-11-30T02:00:00.000Z')])).toBe(2)
    expect(repository.insertNewsItems([first])).toBe(0)
    expect(repository.insertNewsItems([{ ...createNewsItem('c', '2026-11-30T02:30:00.000Z'), url: first.url }])).toBe(0)
  })

  it('분석하지 않은 뉴스를 최근 것부터 돌려준다', () => {
    repository.insertNewsItems([
      createNewsItem('old', '2026-11-30T01:00:00.000Z'),
      createNewsItem('new', '2026-11-30T02:00:00.000Z'),
    ])
    expect(repository.listUnanalyzedNewsItems(10).map((newsItem) => newsItem.id)).toEqual(['new', 'old'])
    expect(repository.listUnanalyzedNewsItems(1)).toHaveLength(1)
  })

  it('분석 결과를 저장하면 미분석 목록에서 빠진다', () => {
    repository.insertNewsItems([createNewsItem('a', '2026-11-30T01:00:00.000Z')])
    const saved = repository.saveAnalysis({
      status: 'analyzed',
      newsId: 'a',
      summaryKo: '한 줄 요약',
      judgements: [{ assetId: 'BTC', impact: 'positive', confidence: 'medium', reason: '근거 한 줄' }],
      provenance: PROVENANCE,
    })
    expect(saved).toBe(true)
    expect(repository.listUnanalyzedNewsItems(10)).toEqual([])
  })

  it('같은 뉴스를 두 번 저장하지 않는다', () => {
    repository.insertNewsItems([createNewsItem('a', '2026-11-30T01:00:00.000Z')])
    const result = {
      status: 'analyzed',
      newsId: 'a',
      summaryKo: '한 줄 요약',
      judgements: [],
      provenance: PROVENANCE,
    } as const
    expect(repository.saveAnalysis(result)).toBe(true)
    expect(repository.saveAnalysis({ ...result, summaryKo: '다른 요약' })).toBe(false)
  })

  it('거부된 분석도 기록해서 다시 분석하지 않는다', () => {
    repository.insertNewsItems([createNewsItem('a', '2026-11-30T01:00:00.000Z')])
    repository.saveAnalysis({ status: 'rejected', newsId: 'a', rejectionReason: '형식 오류', provenance: PROVENANCE })
    expect(repository.listUnanalyzedNewsItems(10)).toEqual([])
  })

  it('판정 저장 중 하나라도 실패하면 분석 기록도 남기지 않는다', () => {
    repository.insertNewsItems([createNewsItem('a', '2026-11-30T01:00:00.000Z')])
    const duplicatedJudgement = { assetId: 'BTC', impact: 'neutral', confidence: 'low', reason: '근거' } as const
    expect(() =>
      repository.saveAnalysis({
        status: 'analyzed',
        newsId: 'a',
        summaryKo: '요약',
        judgements: [duplicatedJudgement, duplicatedJudgement],
        provenance: PROVENANCE,
      }),
    ).toThrow(/UNIQUE constraint failed/)
    expect(repository.listUnanalyzedNewsItems(10).map((newsItem) => newsItem.id)).toEqual(['a'])
  })

  it('없는 뉴스의 분석은 저장하지 않는다', () => {
    expect(() =>
      repository.saveAnalysis({ status: 'rejected', newsId: 'missing', rejectionReason: 'x', provenance: PROVENANCE }),
    ).toThrow(/FOREIGN KEY constraint failed/)
  })
})
