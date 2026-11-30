import type { DatabaseSync } from 'node:sqlite'
import type { ImpactConfidence, NewsImpact, TrackedAssetId } from '@signalcast/shared'
import { readNullableStringColumn, readStringColumn } from './rowReading.js'
import { runInTransaction } from './transaction.js'

/** 저장하는 뉴스 한 건. 기사 본문은 없다 */
export interface NewsItem {
  /** 정규화한 원문 URL의 해시 */
  id: string
  title: string
  url: string
  /** 매체 도메인 (예: coindesk.com) */
  sourceDomain: string
  sourceLanguage: string | null
  /** 소스가 기사를 발견한 시각 (ISO 8601). GDELT는 발행 시각이 아니라 수집 시각을 준다 */
  collectedAt: string
  sourceApi: 'gdelt'
}

export interface AssetJudgement {
  assetId: TrackedAssetId
  impact: NewsImpact
  confidence: ImpactConfidence
  /** 근거 한 줄 */
  reason: string
}

/** 판정을 만든 공급자·모델·프롬프트. 3차 검증에서 모델별로 나눠 보기 위해 함께 저장한다 */
export interface AnalysisProvenance {
  provider: string
  model: string
  promptVersion: string
  analyzedAt: string
}

export type NewsAnalysisResult =
  | {
      status: 'analyzed'
      newsId: string
      summaryKo: string
      /** 관련 없는 뉴스면 빈 배열 */
      judgements: readonly AssetJudgement[]
      provenance: AnalysisProvenance
    }
  | {
      /** LLM 응답이 형식이나 표현 규칙을 어겨서 저장하지 않은 경우. 같은 뉴스를 다시 분석하지 않도록 기록만 남긴다 */
      status: 'rejected'
      newsId: string
      rejectionReason: string
      provenance: AnalysisProvenance
    }

function readNewsItem(row: Record<string, unknown>): NewsItem {
  return {
    id: readStringColumn(row, 'id'),
    title: readStringColumn(row, 'title'),
    url: readStringColumn(row, 'url'),
    sourceDomain: readStringColumn(row, 'source_domain'),
    sourceLanguage: readNullableStringColumn(row, 'source_language'),
    collectedAt: readStringColumn(row, 'collected_at'),
    sourceApi: 'gdelt',
  }
}

export class NewsRepository {
  readonly #database: DatabaseSync
  readonly #now: () => Date

  constructor(database: DatabaseSync, now: () => Date = () => new Date()) {
    this.#database = database
    this.#now = now
  }

  /** 새 뉴스만 저장한다. 이미 있는 id나 URL은 건너뛴다. 새로 저장한 건수를 돌려준다 */
  insertNewsItems(newsItems: readonly NewsItem[]): number {
    const insertStatement = this.#database.prepare(`
      INSERT OR IGNORE INTO news_items
        (id, title, url, source_domain, source_language, collected_at, source_api, stored_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `)
    const storedAt = this.#now().toISOString()
    return runInTransaction(this.#database, () => {
      let insertedCount = 0
      for (const newsItem of newsItems) {
        const { changes } = insertStatement.run(
          newsItem.id,
          newsItem.title,
          newsItem.url,
          newsItem.sourceDomain,
          newsItem.sourceLanguage,
          newsItem.collectedAt,
          newsItem.sourceApi,
          storedAt,
        )
        insertedCount += Number(changes)
      }
      return insertedCount
    })
  }

  /** 아직 분석하지 않은 뉴스를 최근 것부터 돌려준다 */
  listUnanalyzedNewsItems(limit: number): NewsItem[] {
    return this.#database
      .prepare(`
        SELECT news_items.* FROM news_items
        LEFT JOIN news_analyses ON news_analyses.news_id = news_items.id
        WHERE news_analyses.news_id IS NULL
        ORDER BY news_items.collected_at DESC
        LIMIT ?
      `)
      .all(limit)
      .map(readNewsItem)
  }

  /**
   * 분석 결과를 저장한다. 이미 분석한 뉴스면 아무것도 바꾸지 않고 false를 돌려준다.
   * (같은 뉴스를 두 번 분석하지 않는다는 규칙을 DB 기본 키로도 지킨다)
   */
  saveAnalysis(result: NewsAnalysisResult): boolean {
    const insertAnalysis = this.#database.prepare(`
      INSERT OR IGNORE INTO news_analyses
        (news_id, status, summary_ko, rejection_reason, provider, model, prompt_version, analyzed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `)
    const insertJudgement = this.#database.prepare(`
      INSERT INTO asset_judgements (news_id, asset_id, impact, confidence, reason)
      VALUES (?, ?, ?, ?, ?)
    `)
    const { provenance } = result

    return runInTransaction(this.#database, () => {
      const { changes } = insertAnalysis.run(
        result.newsId,
        result.status,
        result.status === 'analyzed' ? result.summaryKo : null,
        result.status === 'rejected' ? result.rejectionReason : null,
        provenance.provider,
        provenance.model,
        provenance.promptVersion,
        provenance.analyzedAt,
      )
      if (Number(changes) === 0) return false
      if (result.status === 'analyzed') {
        for (const judgement of result.judgements) {
          insertJudgement.run(result.newsId, judgement.assetId, judgement.impact, judgement.confidence, judgement.reason)
        }
      }
      return true
    })
  }
}
