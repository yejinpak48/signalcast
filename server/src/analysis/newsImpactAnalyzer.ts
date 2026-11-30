import type { ImpactPrompt } from './impactPrompt.js'

/**
 * LLM 공급자 인터페이스. 공급자를 바꿀 때는 이 인터페이스를 구현하는 어댑터 파일 하나만 더한다.
 *
 * 어댑터가 하는 일은 프롬프트를 보내고 응답 텍스트를 받는 것뿐이다.
 * 프롬프트 작성, 응답 검증, 하루 호출 상한, 저장은 공급자와 상관없이 공통 코드가 맡는다.
 */
export interface NewsImpactAnalyzer {
  /** 판정과 함께 저장하는 공급자 이름 (예: cloudflare-workers-ai) */
  readonly providerName: string
  /** 판정과 함께 저장하는 모델 이름 */
  readonly modelName: string
  /** 응답 텍스트를 돌려준다. 실패하면 LlmProviderError를 던진다 */
  requestImpactJudgements(prompt: ImpactPrompt): Promise<string>
}

export type LlmProviderErrorKind =
  /** 공급자의 무료 한도를 다 썼다. 그날은 더 호출하지 않는다 */
  | 'quota-exceeded'
  /** 잠깐 몰려서 거절됐다. 다음 주기에 다시 시도한다 */
  | 'rate-limited'
  /** 토큰이 없거나 권한이 없다. 설정을 고치기 전까지 계속 실패한다 */
  | 'unauthorized'
  /** 네트워크 오류, 시간 초과, 그 밖의 응답 오류 */
  | 'request-failed'

/** 공급자 호출 실패. 메시지에 토큰 같은 비밀 값을 넣지 않는다 */
export class LlmProviderError extends Error {
  override name = 'LlmProviderError'
  readonly kind: LlmProviderErrorKind

  constructor(kind: LlmProviderErrorKind, message: string) {
    super(message)
    this.kind = kind
  }
}
