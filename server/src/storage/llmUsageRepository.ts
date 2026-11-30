import type { DatabaseSync } from 'node:sqlite'
import { readIntegerColumn } from './rowReading.js'
import { runInTransaction } from './transaction.js'

export interface CallReservation {
  /** 상한 안이라 이번 호출을 해도 되는지 */
  reserved: boolean
  /** 이번 예약까지 포함한 오늘 호출 수 */
  usedCount: number
}

/** 공급자별 하루 LLM 호출 수. 날짜는 UTC 기준 YYYY-MM-DD */
export class LlmUsageRepository {
  readonly #database: DatabaseSync

  constructor(database: DatabaseSync) {
    this.#database = database
  }

  /**
   * 상한보다 적게 호출했을 때만 호출 수를 1 늘린다.
   * 확인과 증가를 한 문장으로 해서, 동시에 두 작업이 돌아도 상한을 넘지 않는다.
   */
  reserveCall(usageDate: string, provider: string, dailyLimit: number): CallReservation {
    return runInTransaction(this.#database, () => {
      this.#database
        .prepare('INSERT OR IGNORE INTO llm_daily_usage (usage_date, provider, call_count) VALUES (?, ?, 0)')
        .run(usageDate, provider)
      const { changes } = this.#database
        .prepare(`
          UPDATE llm_daily_usage SET call_count = call_count + 1
          WHERE usage_date = ? AND provider = ? AND call_count < ?
        `)
        .run(usageDate, provider, dailyLimit)
      return { reserved: Number(changes) === 1, usedCount: this.countCalls(usageDate, provider) }
    })
  }

  countCalls(usageDate: string, provider: string): number {
    const row = this.#database
      .prepare('SELECT call_count FROM llm_daily_usage WHERE usage_date = ? AND provider = ?')
      .get(usageDate, provider)
    return row === undefined ? 0 : readIntegerColumn(row, 'call_count')
  }
}
