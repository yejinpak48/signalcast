import { describe, expect, it } from 'vitest'
import { ConfigError, loadConfig } from './config.js'

const ENABLED_ANALYSIS_ENVIRONMENT = {
  NEWS_ANALYSIS_ENABLED: 'true',
  CLOUDFLARE_ACCOUNT_ID: 'test-account',
  CLOUDFLARE_API_TOKEN: 'test-token-value',
}

describe('loadConfig: 포트와 DB 경로', () => {
  it('PORT가 없으면 기본 포트를 쓴다', () => {
    expect(loadConfig({}).port).toBe(8787)
  })

  it('PORT 값을 숫자로 읽는다', () => {
    expect(loadConfig({ PORT: '3000' }).port).toBe(3000)
  })

  it('잘못된 PORT 값이면 설정 오류를 던진다', () => {
    expect(() => loadConfig({ PORT: 'abc' })).toThrow(ConfigError)
    expect(() => loadConfig({ PORT: '70000' })).toThrow(ConfigError)
  })

  it('DB 경로가 없으면 server/data 아래 기본 파일을 쓴다', () => {
    expect(loadConfig({}).databaseFilePath).toBe('data/signalcast.sqlite')
    expect(loadConfig({ DATABASE_FILE_PATH: ' /tmp/test.sqlite ' }).databaseFilePath).toBe('/tmp/test.sqlite')
  })
})

describe('loadConfig: 뉴스 분석', () => {
  it('아무 값이 없으면 분석은 꺼져 있고 토큰도 요구하지 않는다', () => {
    const { newsAnalysis } = loadConfig({})
    expect(newsAnalysis).toEqual({
      enabled: false,
      collectionIntervalMinutes: 30,
      llmProvider: 'cloudflare-workers-ai',
      llmDailyCallLimit: 100,
      cloudflareWorkersAi: null,
    })
  })

  it('켜면 Cloudflare 계정 ID와 토큰을 읽고 기본 모델을 쓴다', () => {
    expect(loadConfig(ENABLED_ANALYSIS_ENVIRONMENT).newsAnalysis.cloudflareWorkersAi).toEqual({
      accountId: 'test-account',
      apiToken: 'test-token-value',
      model: '@cf/google/gemma-4-26b-a4b-it',
    })
  })

  it('켰는데 토큰이 없으면 설정 오류를 던진다', () => {
    expect(() => loadConfig({ NEWS_ANALYSIS_ENABLED: 'true', CLOUDFLARE_ACCOUNT_ID: 'test-account' })).toThrow(
      /CLOUDFLARE_API_TOKEN/,
    )
    expect(() => loadConfig({ NEWS_ANALYSIS_ENABLED: 'true', CLOUDFLARE_API_TOKEN: 'x' })).toThrow(
      /CLOUDFLARE_ACCOUNT_ID/,
    )
  })

  it('설정 오류 메시지에 토큰 값을 넣지 않는다', () => {
    const loadWithInvalidLimit = () => loadConfig({ ...ENABLED_ANALYSIS_ENVIRONMENT, LLM_DAILY_CALL_LIMIT: '0' })
    expect(loadWithInvalidLimit).toThrow(ConfigError)
    expect(loadWithInvalidLimit).not.toThrow(/test-token-value/)
  })

  it('플래그는 true/false만 받는다', () => {
    expect(loadConfig({ NEWS_ANALYSIS_ENABLED: 'false' }).newsAnalysis.enabled).toBe(false)
    expect(() => loadConfig({ NEWS_ANALYSIS_ENABLED: 'yes' })).toThrow(ConfigError)
  })

  it('하루 호출 상한은 1~1000 정수다', () => {
    expect(loadConfig({ LLM_DAILY_CALL_LIMIT: '20' }).newsAnalysis.llmDailyCallLimit).toBe(20)
    expect(() => loadConfig({ LLM_DAILY_CALL_LIMIT: '0' })).toThrow(ConfigError)
    expect(() => loadConfig({ LLM_DAILY_CALL_LIMIT: '1001' })).toThrow(ConfigError)
    expect(() => loadConfig({ LLM_DAILY_CALL_LIMIT: '1.5' })).toThrow(ConfigError)
  })

  it('수집 주기는 15분보다 짧게 둘 수 없다', () => {
    expect(() => loadConfig({ NEWS_COLLECTION_INTERVAL_MINUTES: '5' })).toThrow(ConfigError)
    expect(loadConfig({ NEWS_COLLECTION_INTERVAL_MINUTES: '60' }).newsAnalysis.collectionIntervalMinutes).toBe(60)
  })

  it('알 수 없는 LLM 공급자는 거부한다', () => {
    expect(() => loadConfig({ LLM_PROVIDER: 'some-paid-provider' })).toThrow(ConfigError)
  })
})
