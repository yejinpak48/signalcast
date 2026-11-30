import { describe, expect, it, vi } from 'vitest'
import { loadConfig } from '../../config.js'
import { createNewsImpactAnalyzer } from '../createNewsImpactAnalyzer.js'
import { buildImpactPrompt, IMPACT_RESPONSE_JSON_SCHEMA } from '../impactPrompt.js'
import { LlmProviderError } from '../newsImpactAnalyzer.js'
import { CloudflareWorkersAiNewsImpactAnalyzer, extractResponseText } from './cloudflareWorkersAiNewsImpactAnalyzer.js'

const TEST_ACCOUNT_ID = 'test-account-id'
const TEST_API_TOKEN = 'test-token-value'
const TEST_MODEL = '@cf/google/gemma-4-26b-a4b-it'
const MODEL_OUTPUT = '{"results":[]}'

const prompt = buildImpactPrompt([{ headlineKey: 'h1', title: 'Bitcoin ETF sees record inflows', sourceDomain: 'example.com' }])

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

function createAnalyzer(fetchFunction: typeof fetch) {
  return new CloudflareWorkersAiNewsImpactAnalyzer({
    accountId: TEST_ACCOUNT_ID,
    apiToken: TEST_API_TOKEN,
    model: TEST_MODEL,
    fetch: fetchFunction,
  })
}

async function captureProviderError(promise: Promise<unknown>): Promise<LlmProviderError> {
  const error: unknown = await promise.catch((caught: unknown) => caught)
  expect(error).toBeInstanceOf(LlmProviderError)
  return error as LlmProviderError
}

describe('CloudflareWorkersAiNewsImpactAnalyzer', () => {
  it('계정·모델 경로로 시스템·사용자 메시지와 JSON 형식을 보내고, 토큰은 Authorization 헤더에만 넣는다', async () => {
    const fetchFunction = vi.fn<typeof fetch>(async () =>
      jsonResponse({ success: true, errors: [], result: { choices: [{ message: { content: MODEL_OUTPUT } }] } }),
    )

    await createAnalyzer(fetchFunction).requestImpactJudgements(prompt)

    const [requestUrl, requestInit] = fetchFunction.mock.calls[0] ?? []
    expect(requestUrl).toBe(`https://api.cloudflare.com/client/v4/accounts/${TEST_ACCOUNT_ID}/ai/run/${TEST_MODEL}`)
    expect(requestInit?.method).toBe('POST')
    expect(requestInit?.headers).toEqual({
      Authorization: `Bearer ${TEST_API_TOKEN}`,
      'Content-Type': 'application/json',
    })
    const requestBody = JSON.parse(String(requestInit?.body)) as Record<string, unknown>
    expect(requestBody).toMatchObject({
      messages: [
        { role: 'system', content: prompt.systemPrompt },
        { role: 'user', content: prompt.userPrompt },
      ],
      response_format: {
        type: 'json_schema',
        json_schema: { name: 'news_impact_judgements', schema: IMPACT_RESPONSE_JSON_SCHEMA, strict: true },
      },
      chat_template_kwargs: { enable_thinking: false },
    })
    expect(String(requestInit?.body)).not.toContain(TEST_API_TOKEN)
  })

  it('OpenAI 형식 응답에서 모델 출력 텍스트를 꺼낸다', async () => {
    const analyzer = createAnalyzer(async () =>
      jsonResponse({ success: true, result: { choices: [{ message: { content: MODEL_OUTPUT } }] } }),
    )
    await expect(analyzer.requestImpactJudgements(prompt)).resolves.toBe(MODEL_OUTPUT)
  })

  it('response 필드 형식 응답(Llama 계열)도 읽는다', () => {
    expect(extractResponseText({ response: MODEL_OUTPUT })).toBe(MODEL_OUTPUT)
    expect(extractResponseText({ response: { results: [] } })).toBe(MODEL_OUTPUT)
    expect(extractResponseText({ choices: [] })).toBeNull()
    expect(extractResponseText(null)).toBeNull()
  })

  it('출력 텍스트가 없으면 request-failed로 알린다', async () => {
    const analyzer = createAnalyzer(async () => jsonResponse({ success: true, result: { usage: {} } }))
    const error = await captureProviderError(analyzer.requestImpactJudgements(prompt))
    expect(error.kind).toBe('request-failed')
  })

  it('무료 일일 한도 초과는 quota-exceeded로 나눈다', async () => {
    const analyzer = createAnalyzer(async () =>
      jsonResponse(
        {
          success: false,
          errors: [{ code: 3036, message: 'Account limited: you have used up your daily free allocation of 10,000 neurons' }],
        },
        429,
      ),
    )
    const error = await captureProviderError(analyzer.requestImpactJudgements(prompt))
    expect(error.kind).toBe('quota-exceeded')
    expect(error.message).toContain('429')
  })

  it('한도가 아닌 429는 rate-limited, 401·403은 unauthorized로 나눈다', async () => {
    const rateLimited = createAnalyzer(async () =>
      jsonResponse({ success: false, errors: [{ code: 3040, message: 'Capacity temporarily exceeded' }] }, 429),
    )
    expect((await captureProviderError(rateLimited.requestImpactJudgements(prompt))).kind).toBe('rate-limited')

    for (const status of [401, 403]) {
      const unauthorized = createAnalyzer(async () =>
        jsonResponse({ success: false, errors: [{ code: 10000, message: 'Authentication error' }] }, status),
      )
      expect((await captureProviderError(unauthorized.requestImpactJudgements(prompt))).kind).toBe('unauthorized')
    }
  })

  it('JSON이 아닌 오류 응답과 네트워크 오류, 시간 초과는 request-failed로 나눈다', async () => {
    const gatewayError = createAnalyzer(async () => new Response('<html>502 Bad Gateway</html>', { status: 502 }))
    const gatewayFailure = await captureProviderError(gatewayError.requestImpactJudgements(prompt))
    expect(gatewayFailure.kind).toBe('request-failed')
    expect(gatewayFailure.message).toContain('502')

    const networkError = createAnalyzer(async () => {
      throw new TypeError('fetch failed')
    })
    expect((await captureProviderError(networkError.requestImpactJudgements(prompt))).kind).toBe('request-failed')

    const timeout = createAnalyzer(async () => {
      throw new DOMException('The operation was aborted due to timeout', 'TimeoutError')
    })
    const timeoutFailure = await captureProviderError(timeout.requestImpactJudgements(prompt))
    expect(timeoutFailure.kind).toBe('request-failed')
    expect(timeoutFailure.message).toContain('시간 초과')
  })

  it('오류 메시지에 토큰과 계정 ID를 남기지 않고, 길이를 줄인다', async () => {
    const analyzer = createAnalyzer(async () =>
      jsonResponse(
        {
          success: false,
          errors: [{ code: 7000, message: `bad request for ${TEST_ACCOUNT_ID} with ${TEST_API_TOKEN} ${'x'.repeat(500)}` }],
        },
        400,
      ),
    )
    const error = await captureProviderError(analyzer.requestImpactJudgements(prompt))
    expect(error.message).not.toContain(TEST_API_TOKEN)
    expect(error.message).not.toContain(TEST_ACCOUNT_ID)
    expect(error.message.length).toBeLessThan(300)
  })

  it('형식이 이상한 모델 이름은 받지 않는다', () => {
    expect(
      () =>
        new CloudflareWorkersAiNewsImpactAnalyzer({
          accountId: TEST_ACCOUNT_ID,
          apiToken: TEST_API_TOKEN,
          model: '../../other-endpoint',
        }),
    ).toThrow(/모델 이름 형식/)
  })
})

describe('createNewsImpactAnalyzer', () => {
  it('설정에 맞춰 Cloudflare 어댑터를 만든다', () => {
    const config = loadConfig({
      NEWS_ANALYSIS_ENABLED: 'true',
      CLOUDFLARE_ACCOUNT_ID: TEST_ACCOUNT_ID,
      CLOUDFLARE_API_TOKEN: TEST_API_TOKEN,
    })
    const analyzer = createNewsImpactAnalyzer(config.newsAnalysis)
    expect(analyzer).toBeInstanceOf(CloudflareWorkersAiNewsImpactAnalyzer)
    expect(analyzer.providerName).toBe('cloudflare-workers-ai')
    expect(analyzer.modelName).toBe(TEST_MODEL)
  })

  it('분석이 꺼져 있어 공급자 설정이 없으면 만들지 않는다', () => {
    expect(() => createNewsImpactAnalyzer(loadConfig({}).newsAnalysis)).toThrow(/Cloudflare Workers AI 설정이 없습니다/)
  })
})
