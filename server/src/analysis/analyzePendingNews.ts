import type { AnalysisProvenance, NewsItem, NewsRepository } from '../storage/newsRepository.js'
import type { DailyCallBudget } from './dailyCallBudget.js'
import { buildImpactPrompt, createHeadlineKey, HEADLINES_PER_REQUEST } from './impactPrompt.js'
import { validateImpactResponse } from './judgementValidation.js'
import { LlmProviderError, type NewsImpactAnalyzer } from './newsImpactAnalyzer.js'

/**
 * 아직 분석하지 않은 뉴스를 묶어서 LLM에 보내고 결과를 저장한다.
 * 서버의 주기 작업에서만 부른다. 방문자 요청 경로에서는 부르지 않는다 (CLAUDE.md LLM 호출 규칙).
 */

/** 한 주기에 보낼 최대 요청 수. 밀린 뉴스가 많아도 한 번에 하루 상한을 다 쓰지 않게 한다 */
export const DEFAULT_MAXIMUM_REQUESTS_PER_CYCLE = 5

export type AnalysisStopReason =
  | 'no-pending-news'
  | 'request-limit-per-cycle'
  | 'daily-limit-reached'
  | 'provider-error'

export interface AnalysisCycleSummary {
  requestCount: number
  analyzedCount: number
  rejectedCount: number
  stopReason: AnalysisStopReason
  /** provider-error로 멈췄을 때의 오류 종류 */
  providerErrorKind?: LlmProviderError['kind']
}

export interface AnalyzePendingNewsOptions {
  repository: NewsRepository
  analyzer: NewsImpactAnalyzer
  budget: DailyCallBudget
  maximumRequestsPerCycle?: number
  now?: () => Date
  log?: (message: string) => void
}

export async function analyzePendingNews({
  repository,
  analyzer,
  budget,
  maximumRequestsPerCycle = DEFAULT_MAXIMUM_REQUESTS_PER_CYCLE,
  now = () => new Date(),
  log = (message) => console.log(message),
}: AnalyzePendingNewsOptions): Promise<AnalysisCycleSummary> {
  const summary: AnalysisCycleSummary = {
    requestCount: 0,
    analyzedCount: 0,
    rejectedCount: 0,
    stopReason: 'no-pending-news',
  }

  while (true) {
    const pendingNewsItems = repository.listUnanalyzedNewsItems(HEADLINES_PER_REQUEST)
    if (pendingNewsItems.length === 0) {
      summary.stopReason = 'no-pending-news'
      break
    }
    if (summary.requestCount >= maximumRequestsPerCycle) {
      summary.stopReason = 'request-limit-per-cycle'
      break
    }
    if (!budget.tryReserveCall()) {
      summary.stopReason = 'daily-limit-reached'
      break
    }

    summary.requestCount += 1
    const newsItemsByKey = new Map<string, NewsItem>(
      pendingNewsItems.map((newsItem, index) => [createHeadlineKey(index), newsItem]),
    )
    const prompt = buildImpactPrompt(
      [...newsItemsByKey].map(([headlineKey, newsItem]) => ({
        headlineKey,
        title: newsItem.title,
        sourceDomain: newsItem.sourceDomain,
      })),
    )

    let responseText: string
    try {
      responseText = await analyzer.requestImpactJudgements(prompt)
    } catch (error) {
      // 뉴스는 미분석으로 남겨 다음 주기에 다시 시도한다. 이번 호출은 이미 상한에 들어갔다.
      const providerError =
        error instanceof LlmProviderError ? error : new LlmProviderError('request-failed', String(error))
      log(`[뉴스 분석] ${analyzer.providerName} 호출 실패 (${providerError.kind}): ${providerError.message}`)
      summary.stopReason = 'provider-error'
      summary.providerErrorKind = providerError.kind
      break
    }

    const provenance: AnalysisProvenance = {
      provider: analyzer.providerName,
      model: analyzer.modelName,
      promptVersion: prompt.promptVersion,
      analyzedAt: now().toISOString(),
    }
    const validation = validateImpactResponse(responseText, [...newsItemsByKey.keys()])

    for (const [headlineKey, newsItem] of newsItemsByKey) {
      const outcome =
        validation.status === 'valid'
          ? validation.outcomes.find((candidate) => candidate.headlineKey === headlineKey)
          : undefined

      if (outcome?.outcome === 'analyzed') {
        repository.saveAnalysis({
          status: 'analyzed',
          newsId: newsItem.id,
          summaryKo: outcome.summaryKo,
          judgements: outcome.judgements,
          provenance,
        })
        summary.analyzedCount += 1
        continue
      }

      // 응답을 읽을 수 없거나 규칙을 어긴 판정은 거부로 기록해서, 같은 뉴스로 호출을 다시 쓰지 않는다
      const rejectionReason =
        validation.status === 'invalid'
          ? `응답 형식 오류: ${validation.reason}`
          : (outcome?.outcome === 'rejected' && outcome.rejectionReason) || '응답에 결과가 없음'
      repository.saveAnalysis({ status: 'rejected', newsId: newsItem.id, rejectionReason, provenance })
      summary.rejectedCount += 1
      log(`[뉴스 분석] 판정 거부 (${rejectionReason}): ${newsItem.title}`)
    }
  }

  return summary
}
