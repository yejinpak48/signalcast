/**
 * 매매 지시·권유 표현 검사. 공개 화면에 나갈 LLM 문장(요약, 근거)에 이 표현이 있으면 저장하지 않는다.
 * (CLAUDE.md 공개 서비스 원칙: "롱/숏", "매수/매도", "추천", "수익 보장" 금지)
 *
 * 기사에서 흔히 쓰는 "매도세" 같은 말도 함께 걸리지만, 공개 화면 원칙을 우선해 거부 쪽을 택한다.
 * 프롬프트에서 이런 단어를 쓰지 말라고 미리 알려서 거부를 줄인다.
 */
const KOREAN_TRADING_TERMS = [
  '매수',
  '매도',
  '롱',
  '숏',
  '추천',
  '손절',
  '익절',
  '수익 보장',
  '수익보장',
  '사세요',
  '파세요',
  '사야',
  '팔아야',
  '목표가',
] as const

const ENGLISH_TRADING_PATTERN = /\b(buy|sell|long|short|recommend(ed|s|ation)?|price target)\b/i

export function findTradingLanguage(text: string): string | null {
  const koreanTerm = KOREAN_TRADING_TERMS.find((term) => text.includes(term))
  if (koreanTerm !== undefined) return koreanTerm
  const englishMatch = ENGLISH_TRADING_PATTERN.exec(text)
  return englishMatch === null ? null : englishMatch[0]
}

/** 프롬프트에 그대로 넣어 쓰지 말라고 알리는 목록 */
export const TRADING_TERMS_FOR_PROMPT: readonly string[] = [
  ...KOREAN_TRADING_TERMS.filter((term) => term !== '수익보장'),
  'buy',
  'sell',
  'long',
  'short',
  'recommend',
  'price target',
]
