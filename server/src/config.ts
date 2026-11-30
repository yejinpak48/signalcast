/**
 * 서버 설정. 시작할 때 환경변수를 한 번 읽고 검증한다.
 * 값이 잘못되면 바로 종료해서, 잘못된 설정으로 서버가 떠 있는 일이 없게 한다.
 *
 * - 기능 플래그는 모두 기본값이 꺼짐이다.
 * - 비밀 값(API 토큰)은 오류 메시지와 로그에 값 자체를 절대 넣지 않는다.
 */

export const LLM_PROVIDER_NAMES = ['cloudflare-workers-ai'] as const
export type LlmProviderName = (typeof LLM_PROVIDER_NAMES)[number]

export interface CloudflareWorkersAiConfig {
  accountId: string
  apiToken: string
  model: string
}

export interface NewsAnalysisConfig {
  /** 뉴스 수집·분석 주기 작업을 켤지. 기본 꺼짐 */
  enabled: boolean
  /** 수집 주기(분). GDELT에 같은 질의를 짧은 주기로 반복하지 않도록 하한을 둔다 */
  collectionIntervalMinutes: number
  llmProvider: LlmProviderName
  /** 하루(UTC 기준) LLM 호출 상한. 닿으면 그날은 더 호출하지 않는다 */
  llmDailyCallLimit: number
  /** 분석이 꺼져 있으면 null. 켜져 있으면 계정 ID와 토큰이 반드시 있다 */
  cloudflareWorkersAi: CloudflareWorkersAiConfig | null
}

export interface ServerConfig {
  port: number
  /** SQLite 파일 경로 (server/ 기준 상대 경로 또는 절대 경로) */
  databaseFilePath: string
  newsAnalysis: NewsAnalysisConfig
}

const DEFAULT_PORT = 8787
const DEFAULT_DATABASE_FILE_PATH = 'data/signalcast.sqlite'
const DEFAULT_COLLECTION_INTERVAL_MINUTES = 30
const MINIMUM_COLLECTION_INTERVAL_MINUTES = 15
const DEFAULT_LLM_DAILY_CALL_LIMIT = 100
/** 오타로 상한이 지나치게 커지는 것을 막는 값. 무료 한도 안에서 쓰는 전제다 */
const MAXIMUM_LLM_DAILY_CALL_LIMIT = 1000
/**
 * 무료 한도(하루 10,000 뉴런) 안에서 상한 100회를 다 써도 남도록 토큰당 뉴런이 적은 모델을 고른다.
 * (2026-11 기준 입력 9,091 / 출력 27,273 뉴런 per M 토큰. 제목 10개 호출 한 번에 약 40뉴런)
 */
export const DEFAULT_CLOUDFLARE_WORKERS_AI_MODEL = '@cf/google/gemma-4-26b-a4b-it'

export class ConfigError extends Error {
  override name = 'ConfigError'
}

function isBlank(rawValue: string | undefined): rawValue is undefined | '' {
  return rawValue === undefined || rawValue.trim() === ''
}

function readIntegerInRange(
  name: string,
  rawValue: string | undefined,
  { defaultValue, minimum, maximum }: { defaultValue: number; minimum: number; maximum: number },
): number {
  if (isBlank(rawValue)) return defaultValue
  const value = Number(rawValue)
  if (!Number.isInteger(value) || value < minimum || value > maximum) {
    throw new ConfigError(`${name} 값은 ${minimum}~${maximum} 사이의 정수여야 합니다: "${rawValue}"`)
  }
  return value
}

function readBoolean(name: string, rawValue: string | undefined): boolean {
  if (isBlank(rawValue)) return false
  const normalizedValue = rawValue.trim().toLowerCase()
  if (normalizedValue === 'true') return true
  if (normalizedValue === 'false') return false
  throw new ConfigError(`${name} 값은 true 또는 false여야 합니다: "${rawValue}"`)
}

function readLlmProvider(rawValue: string | undefined): LlmProviderName {
  if (isBlank(rawValue)) return 'cloudflare-workers-ai'
  const providerName = LLM_PROVIDER_NAMES.find((name) => name === rawValue.trim())
  if (providerName === undefined) {
    throw new ConfigError(
      `LLM_PROVIDER 값이 올바르지 않습니다: "${rawValue}" (가능한 값: ${LLM_PROVIDER_NAMES.join(', ')})`,
    )
  }
  return providerName
}

/** 비밀 값은 메시지에 값을 넣지 않고 이름만 알린다 */
function readRequiredSecret(name: string, rawValue: string | undefined): string {
  if (isBlank(rawValue)) {
    throw new ConfigError(`NEWS_ANALYSIS_ENABLED=true이면 ${name} 값이 필요합니다 (server/.env)`)
  }
  return rawValue.trim()
}

function readCloudflareWorkersAiConfig(environment: NodeJS.ProcessEnv): CloudflareWorkersAiConfig {
  const model = environment['CLOUDFLARE_WORKERS_AI_MODEL']
  return {
    accountId: readRequiredSecret('CLOUDFLARE_ACCOUNT_ID', environment['CLOUDFLARE_ACCOUNT_ID']),
    apiToken: readRequiredSecret('CLOUDFLARE_API_TOKEN', environment['CLOUDFLARE_API_TOKEN']),
    model: isBlank(model) ? DEFAULT_CLOUDFLARE_WORKERS_AI_MODEL : model.trim(),
  }
}

function readNewsAnalysisConfig(environment: NodeJS.ProcessEnv): NewsAnalysisConfig {
  const enabled = readBoolean('NEWS_ANALYSIS_ENABLED', environment['NEWS_ANALYSIS_ENABLED'])
  const llmProvider = readLlmProvider(environment['LLM_PROVIDER'])
  return {
    enabled,
    collectionIntervalMinutes: readIntegerInRange(
      'NEWS_COLLECTION_INTERVAL_MINUTES',
      environment['NEWS_COLLECTION_INTERVAL_MINUTES'],
      {
        defaultValue: DEFAULT_COLLECTION_INTERVAL_MINUTES,
        minimum: MINIMUM_COLLECTION_INTERVAL_MINUTES,
        maximum: 24 * 60,
      },
    ),
    llmProvider,
    llmDailyCallLimit: readIntegerInRange('LLM_DAILY_CALL_LIMIT', environment['LLM_DAILY_CALL_LIMIT'], {
      defaultValue: DEFAULT_LLM_DAILY_CALL_LIMIT,
      minimum: 1,
      maximum: MAXIMUM_LLM_DAILY_CALL_LIMIT,
    }),
    cloudflareWorkersAi:
      enabled && llmProvider === 'cloudflare-workers-ai' ? readCloudflareWorkersAiConfig(environment) : null,
  }
}

export function loadConfig(environment: NodeJS.ProcessEnv = process.env): ServerConfig {
  const databaseFilePath = environment['DATABASE_FILE_PATH']
  return {
    port: readIntegerInRange('PORT', environment['PORT'], { defaultValue: DEFAULT_PORT, minimum: 1, maximum: 65_535 }),
    databaseFilePath: isBlank(databaseFilePath) ? DEFAULT_DATABASE_FILE_PATH : databaseFilePath.trim(),
    newsAnalysis: readNewsAnalysisConfig(environment),
  }
}
