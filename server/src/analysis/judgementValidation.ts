import { isImpactConfidence, isNewsImpact, isTrackedAssetId } from '@signalcast/shared'
import type { AssetJudgement } from '../storage/newsRepository.js'
import { MAXIMUM_SENTENCE_LENGTH } from './impactPrompt.js'
import { findTradingLanguage } from './tradingLanguage.js'

/**
 * LLM 응답 검증. 어떤 공급자를 쓰든 같은 규칙으로 검사한다.
 * 검증을 통과한 것만 저장하고, 나머지는 이유와 함께 거부한다.
 */

export type HeadlineOutcome =
  | { headlineKey: string; outcome: 'analyzed'; summaryKo: string; judgements: AssetJudgement[] }
  | { headlineKey: string; outcome: 'rejected'; rejectionReason: string }

export type ImpactResponseValidation =
  | { status: 'valid'; outcomes: HeadlineOutcome[] }
  /** 응답 전체를 읽을 수 없다 (JSON 아님, results 없음) */
  | { status: 'invalid'; reason: string }

/** 공백을 정리하고, 빈 문장·긴 문장·매매 표현이 있는 문장이면 거부 이유를 돌려준다 */
function checkPublicSentence(fieldName: string, value: unknown): { sentence: string } | { problem: string } {
  if (typeof value !== 'string') return { problem: `${fieldName}이(가) 문자열이 아님` }
  const sentence = value.replace(/\s+/g, ' ').trim()
  if (sentence === '') return { problem: `${fieldName}이(가) 비어 있음` }
  if (sentence.length > MAXIMUM_SENTENCE_LENGTH * 2) return { problem: `${fieldName}이(가) 너무 김` }
  const tradingTerm = findTradingLanguage(sentence)
  if (tradingTerm !== null) return { problem: `${fieldName}에 매매 표현 "${tradingTerm}" 포함` }
  return { sentence }
}

/**
 * 모델 응답 텍스트에서 JSON 객체를 꺼낸다.
 * 생각 과정 태그(<think>…</think>)나 코드 블록 표시가 앞뒤에 붙는 경우를 견딘다.
 */
export function extractJsonObject(responseText: string): unknown {
  const withoutThinking = responseText.replace(/<think>[\s\S]*?<\/think>/gi, '')
  const firstBrace = withoutThinking.indexOf('{')
  const lastBrace = withoutThinking.lastIndexOf('}')
  if (firstBrace === -1 || lastBrace <= firstBrace) throw new SyntaxError('응답에 JSON 객체가 없습니다')
  return JSON.parse(withoutThinking.slice(firstBrace, lastBrace + 1))
}

function validateJudgements(rawJudgements: unknown): { judgements: AssetJudgement[] } | { problem: string } {
  if (!Array.isArray(rawJudgements)) return { problem: 'judgements가 배열이 아님' }
  const judgements: AssetJudgement[] = []
  for (const rawJudgement of rawJudgements) {
    if (typeof rawJudgement !== 'object' || rawJudgement === null) return { problem: '판정 형식 오류' }
    const record = rawJudgement as Record<string, unknown>
    const assetId = record['asset']
    // 목록에 없는 코인 판정은 조용히 버린다 (저장할 대상이 아님)
    if (!isTrackedAssetId(assetId)) continue
    if (judgements.some((judgement) => judgement.assetId === assetId)) return { problem: `${assetId} 판정 중복` }

    const impact = record['impact']
    const confidence = record['confidence']
    if (!isNewsImpact(impact)) return { problem: `${assetId} 영향 값 오류` }
    if (!isImpactConfidence(confidence)) return { problem: `${assetId} 확신도 값 오류` }
    const reasonCheck = checkPublicSentence('reason', record['reason'])
    if ('problem' in reasonCheck) return { problem: `${assetId} ${reasonCheck.problem}` }

    judgements.push({ assetId, impact, confidence, reason: reasonCheck.sentence })
  }
  return { judgements }
}

function validateHeadlineResult(headlineKey: string, rawResult: Record<string, unknown>): HeadlineOutcome {
  const summaryCheck = checkPublicSentence('summaryKo', rawResult['summaryKo'])
  if ('problem' in summaryCheck) return { headlineKey, outcome: 'rejected', rejectionReason: summaryCheck.problem }
  const judgementCheck = validateJudgements(rawResult['judgements'])
  if ('problem' in judgementCheck) return { headlineKey, outcome: 'rejected', rejectionReason: judgementCheck.problem }
  return { headlineKey, outcome: 'analyzed', summaryKo: summaryCheck.sentence, judgements: judgementCheck.judgements }
}

/**
 * 응답을 검증해 요청한 제목마다 결과를 하나씩 돌려준다.
 * 응답에 빠진 제목이나 같은 키가 두 번 나온 제목은 거부로 처리해서, 다시 분석하느라 호출을 쓰지 않게 한다.
 */
export function validateImpactResponse(
  responseText: string,
  requestedHeadlineKeys: readonly string[],
): ImpactResponseValidation {
  let responseBody: unknown
  try {
    responseBody = extractJsonObject(responseText)
  } catch (error) {
    return { status: 'invalid', reason: error instanceof Error ? error.message : String(error) }
  }
  const results = (responseBody as Record<string, unknown> | null)?.['results']
  if (!Array.isArray(results)) return { status: 'invalid', reason: 'results 배열이 없습니다' }

  const resultsByKey = new Map<string, Record<string, unknown>>()
  const duplicatedKeys = new Set<string>()
  for (const result of results) {
    if (typeof result !== 'object' || result === null) continue
    const headlineKey = (result as Record<string, unknown>)['headlineKey']
    if (typeof headlineKey !== 'string' || !requestedHeadlineKeys.includes(headlineKey)) continue
    if (resultsByKey.has(headlineKey)) duplicatedKeys.add(headlineKey)
    resultsByKey.set(headlineKey, result as Record<string, unknown>)
  }

  const outcomes = requestedHeadlineKeys.map((headlineKey): HeadlineOutcome => {
    if (duplicatedKeys.has(headlineKey)) {
      return { headlineKey, outcome: 'rejected', rejectionReason: '같은 제목에 결과가 두 번 옴' }
    }
    const result = resultsByKey.get(headlineKey)
    if (result === undefined) return { headlineKey, outcome: 'rejected', rejectionReason: '응답에 결과가 없음' }
    return validateHeadlineResult(headlineKey, result)
  })
  return { status: 'valid', outcomes }
}
