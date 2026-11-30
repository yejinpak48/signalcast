import { describe, expect, it } from 'vitest'
import { extractJsonObject, validateImpactResponse } from './judgementValidation.js'

function responseOf(results: unknown[]): string {
  return JSON.stringify({ results })
}

const VALID_RESULT = {
  headlineKey: 'h1',
  summaryKo: '비트코인 ETF 자금 유입이 3주째 늘었다',
  judgements: [{ asset: 'BTC', impact: 'positive', confidence: 'medium', reason: 'ETF 자금 유입은 상승 요인' }],
}

describe('extractJsonObject', () => {
  it('생각 과정 태그와 코드 블록 표시를 걷어내고 JSON을 읽는다', () => {
    expect(extractJsonObject('<think>{"draft":1}</think>\n```json\n{"results":[]}\n```')).toEqual({ results: [] })
  })

  it('JSON이 없으면 오류를 던진다', () => {
    expect(() => extractJsonObject('죄송합니다')).toThrow(/JSON 객체가 없습니다/)
  })
})

describe('validateImpactResponse', () => {
  it('올바른 판정을 정리해서 돌려준다', () => {
    expect(validateImpactResponse(responseOf([VALID_RESULT]), ['h1'])).toEqual({
      status: 'valid',
      outcomes: [
        {
          headlineKey: 'h1',
          outcome: 'analyzed',
          summaryKo: '비트코인 ETF 자금 유입이 3주째 늘었다',
          judgements: [{ assetId: 'BTC', impact: 'positive', confidence: 'medium', reason: 'ETF 자금 유입은 상승 요인' }],
        },
      ],
    })
  })

  it('관련 코인이 없는 뉴스는 빈 판정으로 저장할 수 있다', () => {
    const result = validateImpactResponse(responseOf([{ ...VALID_RESULT, judgements: [] }]), ['h1'])
    expect(result).toMatchObject({ status: 'valid', outcomes: [{ outcome: 'analyzed', judgements: [] }] })
  })

  it('추적하지 않는 코인 판정은 버리고 나머지는 남긴다', () => {
    const judgements = [
      { asset: 'ADA', impact: 'positive', confidence: 'high', reason: '상승 요인' },
      ...VALID_RESULT.judgements,
    ]
    const result = validateImpactResponse(responseOf([{ ...VALID_RESULT, judgements }]), ['h1'])
    expect(result).toMatchObject({ status: 'valid', outcomes: [{ judgements: [{ assetId: 'BTC' }] }] })
  })

  it('요약이나 근거에 매매 표현이 있으면 그 뉴스 판정 전체를 거부한다', () => {
    const withTradingReason = {
      ...VALID_RESULT,
      judgements: [{ asset: 'BTC', impact: 'positive', confidence: 'high', reason: '지금이 매수 기회' }],
    }
    const withTradingSummary = { ...VALID_RESULT, headlineKey: 'h2', summaryKo: 'Analysts say buy bitcoin' }
    const result = validateImpactResponse(responseOf([withTradingReason, withTradingSummary]), ['h1', 'h2'])
    expect(result).toMatchObject({
      status: 'valid',
      outcomes: [
        { headlineKey: 'h1', outcome: 'rejected', rejectionReason: 'BTC reason에 매매 표현 "매수" 포함' },
        { headlineKey: 'h2', outcome: 'rejected', rejectionReason: 'summaryKo에 매매 표현 "buy" 포함' },
      ],
    })
  })

  it('정해진 값이 아니면 거부한다', () => {
    const wrongImpact = { ...VALID_RESULT, judgements: [{ ...VALID_RESULT.judgements[0], impact: 'bullish' }] }
    const wrongConfidence = {
      ...VALID_RESULT,
      headlineKey: 'h2',
      judgements: [{ ...VALID_RESULT.judgements[0], confidence: 0.9 }],
    }
    const duplicatedAsset = {
      ...VALID_RESULT,
      headlineKey: 'h3',
      judgements: [VALID_RESULT.judgements[0], VALID_RESULT.judgements[0]],
    }
    const emptySummary = { ...VALID_RESULT, headlineKey: 'h4', summaryKo: '  ' }
    const result = validateImpactResponse(
      responseOf([wrongImpact, wrongConfidence, duplicatedAsset, emptySummary]),
      ['h1', 'h2', 'h3', 'h4'],
    )
    expect(result.status === 'valid' && result.outcomes.map((outcome) => outcome.outcome)).toEqual([
      'rejected',
      'rejected',
      'rejected',
      'rejected',
    ])
  })

  it('응답에 빠진 제목과 요청하지 않은 키, 두 번 나온 키를 처리한다', () => {
    const result = validateImpactResponse(
      responseOf([VALID_RESULT, { ...VALID_RESULT, headlineKey: 'h9' }, { ...VALID_RESULT, headlineKey: 'h2' }, { ...VALID_RESULT, headlineKey: 'h2' }]),
      ['h1', 'h2', 'h3'],
    )
    expect(result).toMatchObject({
      status: 'valid',
      outcomes: [
        { headlineKey: 'h1', outcome: 'analyzed' },
        { headlineKey: 'h2', outcome: 'rejected', rejectionReason: '같은 제목에 결과가 두 번 옴' },
        { headlineKey: 'h3', outcome: 'rejected', rejectionReason: '응답에 결과가 없음' },
      ],
    })
  })

  it('응답 전체를 읽을 수 없으면 invalid다', () => {
    expect(validateImpactResponse('not json', ['h1'])).toMatchObject({ status: 'invalid' })
    expect(validateImpactResponse('{"answer":[]}', ['h1'])).toEqual({ status: 'invalid', reason: 'results 배열이 없습니다' })
  })
})
