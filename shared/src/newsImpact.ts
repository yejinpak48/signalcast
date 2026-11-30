/**
 * 뉴스 영향 판정 값. 웹과 서버가 같은 값을 쓴다.
 * 매매 방향이 아니라 뉴스가 코인에 주는 영향의 성격만 나타낸다 (CLAUDE.md 공개 서비스 원칙).
 */
export const NEWS_IMPACTS = ['positive', 'negative', 'neutral'] as const
export type NewsImpact = (typeof NEWS_IMPACTS)[number]

export const IMPACT_CONFIDENCE_LEVELS = ['low', 'medium', 'high'] as const
export type ImpactConfidence = (typeof IMPACT_CONFIDENCE_LEVELS)[number]

export function isNewsImpact(value: unknown): value is NewsImpact {
  return typeof value === 'string' && (NEWS_IMPACTS as readonly string[]).includes(value)
}

export function isImpactConfidence(value: unknown): value is ImpactConfidence {
  return typeof value === 'string' && (IMPACT_CONFIDENCE_LEVELS as readonly string[]).includes(value)
}
