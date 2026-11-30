import { describe, expect, it } from 'vitest'
import { findTradingLanguage } from './tradingLanguage.js'

describe('findTradingLanguage', () => {
  it('한국어 매매 지시·권유 표현을 찾는다', () => {
    expect(findTradingLanguage('지금은 매수 시점으로 보인다')).toBe('매수')
    expect(findTradingLanguage('롱 포지션이 유리하다')).toBe('롱')
    expect(findTradingLanguage('수익 보장 상품')).toBe('수익 보장')
    expect(findTradingLanguage('전문가 추천 코인')).toBe('추천')
  })

  it('영어 매매 표현을 단어 단위로 찾는다', () => {
    expect(findTradingLanguage('Analysts say buy the dip')).toBe('buy')
    expect(findTradingLanguage('SHORT sellers retreat')).toBe('SHORT')
    expect(findTradingLanguage('a recommended pick')).toBe('recommended')
    expect(findTradingLanguage('Businesses adopt stablecoins')).toBeNull()
  })

  it('중립적인 영향 설명은 통과한다', () => {
    expect(findTradingLanguage('ETF 자금 유입이 상승 요인으로 작용')).toBeNull()
    expect(findTradingLanguage('네트워크 장애로 하락 요인')).toBeNull()
  })
})
