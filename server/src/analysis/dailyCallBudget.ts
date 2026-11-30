import type { LlmUsageRepository } from '../storage/llmUsageRepository.js'

/**
 * LLM 하루 호출 상한 (CLAUDE.md: 상한에 닿으면 그날은 더 호출하지 않고 로그만 남긴다).
 *
 * - 호출하기 전에 예약한다. 호출이 실패해도 횟수에 들어가므로, 오류가 반복돼도 상한을 넘지 않는다.
 * - 날짜는 UTC 기준이다. Cloudflare 무료 한도도 00:00 UTC에 초기화된다.
 * - 상한에 닿았다는 로그는 하루에 한 번만 남긴다.
 */
export class DailyCallBudget {
  readonly #usageRepository: LlmUsageRepository
  readonly #provider: string
  readonly #dailyLimit: number
  readonly #now: () => Date
  readonly #log: (message: string) => void
  #limitReachedLoggedDate: string | null = null

  constructor(options: {
    usageRepository: LlmUsageRepository
    provider: string
    dailyLimit: number
    now?: () => Date
    log?: (message: string) => void
  }) {
    this.#usageRepository = options.usageRepository
    this.#provider = options.provider
    this.#dailyLimit = options.dailyLimit
    this.#now = options.now ?? (() => new Date())
    this.#log = options.log ?? ((message) => console.warn(message))
  }

  /** 호출해도 되면 true. 상한에 닿았으면 false를 돌려주고 (하루 한 번) 로그를 남긴다 */
  tryReserveCall(): boolean {
    const usageDate = this.#currentUsageDate()
    const { reserved, usedCount } = this.#usageRepository.reserveCall(usageDate, this.#provider, this.#dailyLimit)
    if (!reserved && this.#limitReachedLoggedDate !== usageDate) {
      this.#limitReachedLoggedDate = usageDate
      this.#log(
        `[LLM 상한] ${usageDate} (UTC) ${this.#provider} 호출 ${usedCount}/${this.#dailyLimit}회에 닿아 오늘은 더 호출하지 않습니다`,
      )
    }
    return reserved
  }

  remainingCallsToday(): number {
    const usedCount = this.#usageRepository.countCalls(this.#currentUsageDate(), this.#provider)
    return Math.max(0, this.#dailyLimit - usedCount)
  }

  #currentUsageDate(): string {
    return this.#now().toISOString().slice(0, 10)
  }
}
