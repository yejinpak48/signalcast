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

/**
 * "사라(고)", "팔아라", "구매하세요"처럼 사고팔라고 시키는 어미.
 * 제목 속 지시문("tell readers to buy ...")을 LLM이 그대로 옮겨 쓴 요약이 실제로 나와서 더했다.
 * 낱말 앞에서만 맞춰 "회사라고"는 거르지 않고, "사라지다"는 예외로 둔다.
 */
const KOREAN_TRADING_IMPERATIVE_PATTERN =
  /(?<![가-힣])(?:사(?:라(?![지진졌짐])|십시오|자)|팔(?:아라|라|십시오|자)|(?:구매|구입|매입|처분)하(?:세요|십시오|라))/

const ENGLISH_TRADING_PATTERN = /\b(buy|sell|long|short|recommend(ed|s|ation)?|price target)\b/i

export function findTradingLanguage(text: string): string | null {
  const koreanTerm = KOREAN_TRADING_TERMS.find((term) => text.includes(term))
  if (koreanTerm !== undefined) return koreanTerm
  const koreanImperativeMatch = KOREAN_TRADING_IMPERATIVE_PATTERN.exec(text)
  if (koreanImperativeMatch !== null) return koreanImperativeMatch[0]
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
