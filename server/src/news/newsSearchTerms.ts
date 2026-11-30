import { TRACKED_ASSET_DEFINITIONS } from '@signalcast/shared'

/** 특정 코인 이름이 없어도 시장 전체에 관한 뉴스로 보는 단어 */
const GENERAL_CRYPTO_TERMS = ['crypto', 'cryptocurrency', 'cryptocurrencies'] as const

/** GDELT 질의와 제목 필터에 쓰는 검색어 전체 (중복 없음) */
export const NEWS_SEARCH_TERMS: readonly string[] = [
  ...new Set([...TRACKED_ASSET_DEFINITIONS.flatMap((definition) => definition.newsSearchTerms), ...GENERAL_CRYPTO_TERMS]),
]

function escapeForRegularExpression(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

const SEARCH_TERM_PATTERN = new RegExp(
  `\\b(${NEWS_SEARCH_TERMS.map(escapeForRegularExpression).join('|')})\\b`,
  'i',
)

/**
 * LLM은 제목만 보고 판정하므로, 제목에 검색어가 없는 뉴스는 분석해도 판단할 근거가 없다.
 * 이런 뉴스를 미리 걸러서 하루 호출 상한을 아낀다.
 */
export function titleMentionsSearchTerm(title: string): boolean {
  return SEARCH_TERM_PATTERN.test(title)
}
