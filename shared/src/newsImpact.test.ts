import { describe, expect, it } from 'vitest'
import { isImpactConfidence, isNewsImpact } from './newsImpact.js'

describe('isNewsImpact', () => {
  it('긍정·부정·중립 세 값만 참이다', () => {
    expect(['positive', 'negative', 'neutral'].every(isNewsImpact)).toBe(true)
    expect(isNewsImpact('bullish')).toBe(false)
    expect(isNewsImpact('Positive')).toBe(false)
    expect(isNewsImpact(null)).toBe(false)
  })
})

describe('isImpactConfidence', () => {
  it('low·medium·high 세 값만 참이다', () => {
    expect(['low', 'medium', 'high'].every(isImpactConfidence)).toBe(true)
    expect(isImpactConfidence(0.8)).toBe(false)
    expect(isImpactConfidence('very high')).toBe(false)
  })
})
