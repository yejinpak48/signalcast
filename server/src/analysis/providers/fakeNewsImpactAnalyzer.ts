import type { ImpactPrompt } from '../impactPrompt.js'
import type { NewsImpactAnalyzer } from '../newsImpactAnalyzer.js'

/**
 * 테스트용 가짜 공급자. 네트워크를 쓰지 않고, 정해 둔 응답을 돌려준다.
 * 설정(LLM_PROVIDER)으로는 고를 수 없다. 가짜 판정이 공개 DB에 들어가지 않게 하기 위해서다.
 */
export type FakeResponder = (prompt: ImpactPrompt, callIndex: number) => string | Error

/** 사용자 메시지에서 이번 요청의 제목 키를 읽는다 */
export function readHeadlineKeys(prompt: ImpactPrompt): string[] {
  const payload = JSON.parse(prompt.userPrompt) as { headlines: { headlineKey: string }[] }
  return payload.headlines.map((headline) => headline.headlineKey)
}

/** 기본 응답: 모든 제목을 관련 코인 없음(빈 판정)으로 돌려준다 */
const respondWithNoJudgements: FakeResponder = (prompt) =>
  JSON.stringify({
    results: readHeadlineKeys(prompt).map((headlineKey) => ({
      headlineKey,
      summaryKo: '테스트용 요약',
      judgements: [],
    })),
  })

export class FakeNewsImpactAnalyzer implements NewsImpactAnalyzer {
  readonly providerName = 'fake'
  readonly modelName = 'fake-model'
  readonly receivedPrompts: ImpactPrompt[] = []
  readonly #respond: FakeResponder

  constructor(respond: FakeResponder = respondWithNoJudgements) {
    this.#respond = respond
  }

  async requestImpactJudgements(prompt: ImpactPrompt): Promise<string> {
    const callIndex = this.receivedPrompts.length
    this.receivedPrompts.push(prompt)
    const response = this.#respond(prompt, callIndex)
    if (response instanceof Error) throw response
    return response
  }
}
