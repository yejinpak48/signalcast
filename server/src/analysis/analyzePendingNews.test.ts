import type { DatabaseSync } from 'node:sqlite'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { IN_MEMORY_DATABASE, openDatabase } from '../storage/database.js'
import { LlmUsageRepository } from '../storage/llmUsageRepository.js'
import { NewsRepository, type NewsItem } from '../storage/newsRepository.js'
import { analyzePendingNews } from './analyzePendingNews.js'
import { DailyCallBudget } from './dailyCallBudget.js'
import { IMPACT_PROMPT_VERSION } from './impactPrompt.js'
import { LlmProviderError } from './newsImpactAnalyzer.js'
import { FakeNewsImpactAnalyzer, readHeadlineKeys, type FakeResponder } from './providers/fakeNewsImpactAnalyzer.js'

const FIXED_NOW = new Date('2026-11-30T10:00:00.000Z')

function createNewsItems(count: number): NewsItem[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `news-${String(index).padStart(3, '0')}`,
    title: `Bitcoin headline ${index}`,
    url: `https://news.example.com/${index}`,
    sourceDomain: 'news.example.com',
    sourceLanguage: 'English',
    // 뒤 번호일수록 최근 기사
    collectedAt: new Date(FIXED_NOW.getTime() - (count - index) * 60_000).toISOString(),
    sourceApi: 'gdelt' as const,
  }))
}

/** 모든 제목에 BTC 긍정 판정을 주는 응답 */
const respondWithBitcoinPositive: FakeResponder = (prompt) =>
  JSON.stringify({
    results: readHeadlineKeys(prompt).map((headlineKey) => ({
      headlineKey,
      summaryKo: '비트코인 관련 소식',
      judgements: [{ asset: 'BTC', impact: 'positive', confidence: 'low', reason: '상승 요인으로 볼 수 있음' }],
    })),
  })

function countRows(database: DatabaseSync, sql: string): number {
  return Number(database.prepare(sql).get()?.['count'])
}

describe('analyzePendingNews', () => {
  let database: DatabaseSync
  let repository: NewsRepository
  let log: ReturnType<typeof vi.fn<(message: string) => void>>

  function createBudget(dailyLimit: number) {
    return new DailyCallBudget({
      usageRepository: new LlmUsageRepository(database),
      provider: 'fake',
      dailyLimit,
      now: () => FIXED_NOW,
      log,
    })
  }

  beforeEach(() => {
    database = openDatabase(IN_MEMORY_DATABASE)
    repository = new NewsRepository(database, () => FIXED_NOW)
    log = vi.fn<(message: string) => void>()
  })

  it('미분석 뉴스를 10건씩 묶어 분석하고 공급자·모델·프롬프트 버전과 함께 저장한다', async () => {
    repository.insertNewsItems(createNewsItems(15))
    const analyzer = new FakeNewsImpactAnalyzer(respondWithBitcoinPositive)

    const summary = await analyzePendingNews({ repository, analyzer, budget: createBudget(100), now: () => FIXED_NOW, log })

    expect(summary).toEqual({ requestCount: 2, analyzedCount: 15, rejectedCount: 0, stopReason: 'no-pending-news' })
    expect(analyzer.receivedPrompts.map(readHeadlineKeys).map((keys) => keys.length)).toEqual([10, 5])
    expect(repository.listUnanalyzedNewsItems(100)).toEqual([])
    expect(
      database.prepare('SELECT provider, model, prompt_version, analyzed_at FROM news_analyses LIMIT 1').get(),
    ).toEqual({
      provider: 'fake',
      model: 'fake-model',
      prompt_version: IMPACT_PROMPT_VERSION,
      analyzed_at: FIXED_NOW.toISOString(),
    })
    expect(countRows(database, 'SELECT COUNT(*) AS count FROM asset_judgements')).toBe(15)
  })

  it('한 번 분석한 뉴스는 다음 주기에 다시 보내지 않는다', async () => {
    repository.insertNewsItems(createNewsItems(3))
    const analyzer = new FakeNewsImpactAnalyzer()
    const budget = createBudget(100)
    await analyzePendingNews({ repository, analyzer, budget, log })
    const secondSummary = await analyzePendingNews({ repository, analyzer, budget, log })

    expect(analyzer.receivedPrompts).toHaveLength(1)
    expect(secondSummary).toMatchObject({ requestCount: 0, stopReason: 'no-pending-news' })
  })

  it('하루 상한에 닿으면 호출하지 않고 남은 뉴스는 미분석으로 둔다', async () => {
    repository.insertNewsItems(createNewsItems(25))
    const analyzer = new FakeNewsImpactAnalyzer()

    const summary = await analyzePendingNews({ repository, analyzer, budget: createBudget(2), log })

    expect(summary).toMatchObject({ requestCount: 2, analyzedCount: 20, stopReason: 'daily-limit-reached' })
    expect(analyzer.receivedPrompts).toHaveLength(2)
    expect(repository.listUnanalyzedNewsItems(100)).toHaveLength(5)
    expect(log).toHaveBeenCalledWith(expect.stringContaining('[LLM 상한]'))
  })

  it('한 주기에 보내는 요청 수를 제한한다', async () => {
    repository.insertNewsItems(createNewsItems(35))
    const analyzer = new FakeNewsImpactAnalyzer()

    const summary = await analyzePendingNews({
      repository,
      analyzer,
      budget: createBudget(100),
      maximumRequestsPerCycle: 3,
      log,
    })

    expect(summary).toMatchObject({ requestCount: 3, stopReason: 'request-limit-per-cycle' })
    // 주기 제한으로 멈출 때는 하루 상한을 더 쓰지 않는다
    expect(new LlmUsageRepository(database).countCalls('2026-11-30', 'fake')).toBe(3)
  })

  it('공급자 호출이 실패하면 멈추고, 뉴스는 다음 주기에 다시 시도하도록 남긴다', async () => {
    repository.insertNewsItems(createNewsItems(3))
    const analyzer = new FakeNewsImpactAnalyzer(() => new LlmProviderError('quota-exceeded', '무료 한도 초과'))
    const budget = createBudget(100)

    const summary = await analyzePendingNews({ repository, analyzer, budget, log })

    expect(summary).toMatchObject({ requestCount: 1, stopReason: 'provider-error', providerErrorKind: 'quota-exceeded' })
    expect(repository.listUnanalyzedNewsItems(100)).toHaveLength(3)
    // 실패한 호출도 하루 호출 수에 들어간다
    expect(budget.remainingCallsToday()).toBe(99)
  })

  it('응답을 읽을 수 없으면 묶음 전체를 거부로 기록해서 같은 뉴스로 다시 호출하지 않는다', async () => {
    repository.insertNewsItems(createNewsItems(2))
    const analyzer = new FakeNewsImpactAnalyzer(() => '죄송합니다, 답할 수 없습니다')

    const summary = await analyzePendingNews({ repository, analyzer, budget: createBudget(100), log })

    expect(summary).toMatchObject({ requestCount: 1, analyzedCount: 0, rejectedCount: 2, stopReason: 'no-pending-news' })
    expect(repository.listUnanalyzedNewsItems(100)).toEqual([])
    expect(
      database.prepare("SELECT rejection_reason FROM news_analyses WHERE status = 'rejected' LIMIT 1").get(),
    ).toEqual({ rejection_reason: '응답 형식 오류: 응답에 JSON 객체가 없습니다' })
  })

  it('매매 표현이 섞인 판정은 저장하지 않고 거부로 기록한다', async () => {
    repository.insertNewsItems(createNewsItems(1))
    const analyzer = new FakeNewsImpactAnalyzer((prompt) =>
      JSON.stringify({
        results: readHeadlineKeys(prompt).map((headlineKey) => ({
          headlineKey,
          summaryKo: '비트코인 관련 소식',
          judgements: [{ asset: 'BTC', impact: 'positive', confidence: 'high', reason: '지금 매수 추천' }],
        })),
      }),
    )

    const summary = await analyzePendingNews({ repository, analyzer, budget: createBudget(100), log })

    expect(summary).toMatchObject({ analyzedCount: 0, rejectedCount: 1 })
    expect(countRows(database, 'SELECT COUNT(*) AS count FROM asset_judgements')).toBe(0)
  })
})
