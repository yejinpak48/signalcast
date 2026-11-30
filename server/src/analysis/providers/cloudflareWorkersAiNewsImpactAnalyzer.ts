import { IMPACT_RESPONSE_JSON_SCHEMA, type ImpactPrompt } from '../impactPrompt.js'
import { LlmProviderError, type LlmProviderErrorKind, type NewsImpactAnalyzer } from '../newsImpactAnalyzer.js'

/**
 * Cloudflare Workers AI 어댑터 (REST API).
 * 무료 플랜은 하루 10,000 뉴런이고 넘으면 과금 없이 오류로 멈춘다. 서버의 하루 호출 상한은 공통 코드가 따로 지킨다.
 *
 * 토큰은 Authorization 헤더에만 넣는다. 오류 메시지, 로그, 예외에는 토큰과 요청 주소를 넣지 않는다.
 */

export const CLOUDFLARE_WORKERS_AI_PROVIDER_NAME = 'cloudflare-workers-ai'
const CLOUDFLARE_API_BASE_URL = 'https://api.cloudflare.com/client/v4/accounts'
const DEFAULT_REQUEST_TIMEOUT_MILLISECONDS = 60_000
/** 제목 10개의 한국어 요약·근거가 잘리지 않을 만큼. 출력 토큰이 뉴런을 가장 많이 쓰므로 넉넉하게만 둔다 */
const MAXIMUM_OUTPUT_TOKENS = 3_000
/** 판정은 매번 비슷하게 나오는 편이 낫다 */
const TEMPERATURE = 0.2
const MAXIMUM_ERROR_DETAIL_LENGTH = 200
/** 예: @cf/google/gemma-4-26b-a4b-it. 주소 경로에 그대로 들어가므로 형식을 제한한다 */
const MODEL_NAME_PATTERN = /^@[a-z0-9-]+\/[a-z0-9._-]+\/[a-z0-9._-]+$/i
/** 무료 일일 한도 초과 오류를 알아보는 표시. 문서에 오류 코드가 나와 있지 않아 메시지로도 확인한다 */
const DAILY_ALLOCATION_ERROR_CODE = 3036
const DAILY_ALLOCATION_MESSAGE_PATTERN = /daily free allocation|neurons/i

export interface CloudflareWorkersAiAnalyzerOptions {
  accountId: string
  apiToken: string
  model: string
  fetch?: typeof fetch
  timeoutMilliseconds?: number
}

interface CloudflareApiError {
  code?: unknown
  message?: unknown
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Cloudflare 앞단 오류(게이트웨이 등)는 JSON이 아닌 HTML이나 텍스트로 올 수 있다 */
function parseJsonOrNull(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

function readApiErrors(responseBody: unknown): CloudflareApiError[] {
  if (!isRecord(responseBody) || !Array.isArray(responseBody['errors'])) return []
  return responseBody['errors'].filter(isRecord)
}

/**
 * 요청 본문. OpenAI 호환 입력 형식(Gemma 4, Qwen 3.8 계열)을 따른다.
 * Llama 계열은 response_format 모양이 달라서, 기본 모델을 바꿀 때는 그 모델의 입력 스키마를 먼저 확인한다.
 */
export function buildRequestBody(prompt: ImpactPrompt) {
  return {
    messages: [
      { role: 'system', content: prompt.systemPrompt },
      { role: 'user', content: prompt.userPrompt },
    ],
    max_completion_tokens: MAXIMUM_OUTPUT_TOKENS,
    temperature: TEMPERATURE,
    response_format: {
      type: 'json_schema',
      json_schema: { name: 'news_impact_judgements', schema: IMPACT_RESPONSE_JSON_SCHEMA, strict: true },
    },
    // 추론이 기본으로 켜진 모델은 추론 토큰이 출력 한도와 뉴런을 쓰고 응답이 아주 늦어진다.
    // 제목만 보고 판정하는 일이라 추론 없이 답하게 한다.
    chat_template_kwargs: { enable_thinking: false },
  }
}

/**
 * 모델마다 응답 모양이 다르다.
 * - Llama 계열: { response: string } (JSON 모드에서는 객체가 올 수도 있다)
 * - Gemma 4, Qwen 3.8 계열: OpenAI 형식 { choices: [{ message: { content } }] }
 */
export function extractResponseText(result: unknown): string | null {
  if (!isRecord(result)) return null

  const response = result['response']
  if (typeof response === 'string') return response
  if (isRecord(response)) return JSON.stringify(response)

  const choices = result['choices']
  if (Array.isArray(choices)) {
    const firstChoice: unknown = choices[0]
    if (isRecord(firstChoice) && isRecord(firstChoice['message'])) {
      const content = firstChoice['message']['content']
      if (typeof content === 'string') return content
    }
  }
  return null
}

export class CloudflareWorkersAiNewsImpactAnalyzer implements NewsImpactAnalyzer {
  readonly providerName = CLOUDFLARE_WORKERS_AI_PROVIDER_NAME
  readonly modelName: string
  readonly #accountId: string
  readonly #apiToken: string
  readonly #fetch: typeof fetch
  readonly #timeoutMilliseconds: number

  constructor({
    accountId,
    apiToken,
    model,
    fetch: fetchFunction = fetch,
    timeoutMilliseconds = DEFAULT_REQUEST_TIMEOUT_MILLISECONDS,
  }: CloudflareWorkersAiAnalyzerOptions) {
    if (!MODEL_NAME_PATTERN.test(model)) {
      throw new Error(`Cloudflare Workers AI 모델 이름 형식이 올바르지 않습니다: "${model}"`)
    }
    this.modelName = model
    this.#accountId = accountId
    this.#apiToken = apiToken
    this.#fetch = fetchFunction
    this.#timeoutMilliseconds = timeoutMilliseconds
  }

  async requestImpactJudgements(prompt: ImpactPrompt): Promise<string> {
    const requestUrl = `${CLOUDFLARE_API_BASE_URL}/${encodeURIComponent(this.#accountId)}/ai/run/${this.modelName}`
    const requestBody = buildRequestBody(prompt)

    let response: Response
    try {
      response = await this.#fetch(requestUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.#apiToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(requestBody),
        signal: AbortSignal.timeout(this.#timeoutMilliseconds),
      })
    } catch (error) {
      const isTimeout = error instanceof Error && error.name === 'TimeoutError'
      throw new LlmProviderError(
        'request-failed',
        isTimeout ? `응답 시간 초과 (${this.#timeoutMilliseconds}ms)` : `네트워크 오류: ${this.#describeError(error)}`,
      )
    }

    const responseText = await response.text()
    const responseBody = parseJsonOrNull(responseText)

    if (!response.ok || !isRecord(responseBody) || responseBody['success'] === false) {
      const apiErrors = readApiErrors(responseBody)
      const errorDetail =
        apiErrors.length > 0
          ? apiErrors.map((apiError) => `${String(apiError.code ?? '?')} ${String(apiError.message ?? '')}`).join('; ')
          : responseText
      throw new LlmProviderError(
        this.#classifyFailure(response.status, apiErrors),
        `Cloudflare 응답 ${response.status}: ${this.#sanitize(errorDetail)}`,
      )
    }

    const text = extractResponseText(responseBody['result'])
    if (text === null) {
      throw new LlmProviderError('request-failed', 'Cloudflare 응답에 모델 출력 텍스트가 없습니다')
    }
    return text
  }

  #classifyFailure(status: number, apiErrors: readonly CloudflareApiError[]): LlmProviderErrorKind {
    const exceededDailyAllocation = apiErrors.some(
      (apiError) =>
        apiError.code === DAILY_ALLOCATION_ERROR_CODE ||
        (typeof apiError.message === 'string' && DAILY_ALLOCATION_MESSAGE_PATTERN.test(apiError.message)),
    )
    if (exceededDailyAllocation) return 'quota-exceeded'
    if (status === 401 || status === 403) return 'unauthorized'
    if (status === 429) return 'rate-limited'
    return 'request-failed'
  }

  #describeError(error: unknown): string {
    return this.#sanitize(error instanceof Error ? error.message : String(error))
  }

  /** 혹시 응답이나 오류에 토큰·계정 ID가 섞여 와도 로그에 남지 않게 지우고, 길이를 줄인다 */
  #sanitize(detail: string): string {
    let sanitized = detail
    for (const secretValue of [this.#apiToken, this.#accountId]) {
      if (secretValue !== '') sanitized = sanitized.replaceAll(secretValue, '[가림]')
    }
    sanitized = sanitized.replace(/\s+/g, ' ').trim()
    return sanitized.length > MAXIMUM_ERROR_DETAIL_LENGTH
      ? `${sanitized.slice(0, MAXIMUM_ERROR_DETAIL_LENGTH)}…`
      : sanitized
  }
}
