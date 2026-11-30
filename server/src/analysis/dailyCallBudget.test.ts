import { beforeEach, describe, expect, it, vi } from 'vitest'
import { IN_MEMORY_DATABASE, openDatabase } from '../storage/database.js'
import { LlmUsageRepository } from '../storage/llmUsageRepository.js'
import { DailyCallBudget } from './dailyCallBudget.js'

describe('DailyCallBudget', () => {
  let usageRepository: LlmUsageRepository
  let currentTime: Date
  let log: ReturnType<typeof vi.fn<(message: string) => void>>

  function createBudget(dailyLimit: number, provider = 'test-provider') {
    return new DailyCallBudget({ usageRepository, provider, dailyLimit, now: () => currentTime, log })
  }

  beforeEach(() => {
    usageRepository = new LlmUsageRepository(openDatabase(IN_MEMORY_DATABASE))
    currentTime = new Date('2026-11-30T10:00:00.000Z')
    log = vi.fn<(message: string) => void>()
  })

  it('상한까지만 호출을 허락한다', () => {
    const budget = createBudget(3)
    expect([1, 2, 3, 4, 5].map(() => budget.tryReserveCall())).toEqual([true, true, true, false, false])
    expect(budget.remainingCallsToday()).toBe(0)
    expect(usageRepository.countCalls('2026-11-30', 'test-provider')).toBe(3)
  })

  it('상한에 닿으면 하루에 한 번만 로그를 남긴다', () => {
    const budget = createBudget(1)
    budget.tryReserveCall()
    budget.tryReserveCall()
    budget.tryReserveCall()
    expect(log).toHaveBeenCalledTimes(1)
    expect(log.mock.calls[0]?.[0]).toContain('1/1회에 닿아 오늘은 더 호출하지 않습니다')
  })

  it('UTC 날짜가 바뀌면 다시 호출할 수 있다', () => {
    const budget = createBudget(1)
    expect(budget.tryReserveCall()).toBe(true)
    expect(budget.tryReserveCall()).toBe(false)

    currentTime = new Date('2026-12-01T00:00:00.000Z')
    expect(budget.remainingCallsToday()).toBe(1)
    expect(budget.tryReserveCall()).toBe(true)
  })

  it('한국 시간으로는 날짜가 바뀌어도 UTC 날짜가 같으면 같은 날로 센다', () => {
    const budget = createBudget(1)
    currentTime = new Date('2026-11-30T14:59:00.000Z') // KST 23:59
    expect(budget.tryReserveCall()).toBe(true)
    currentTime = new Date('2026-11-30T15:01:00.000Z') // KST 다음 날 00:01
    expect(budget.tryReserveCall()).toBe(false)
  })

  it('같은 DB를 쓰는 다른 작업이 있어도 합쳐서 상한을 지킨다', () => {
    const firstBudget = createBudget(2)
    const secondBudget = createBudget(2)
    expect([firstBudget.tryReserveCall(), secondBudget.tryReserveCall(), firstBudget.tryReserveCall()]).toEqual([
      true,
      true,
      false,
    ])
  })

  it('공급자마다 따로 센다', () => {
    expect(createBudget(1, 'provider-a').tryReserveCall()).toBe(true)
    expect(createBudget(1, 'provider-b').tryReserveCall()).toBe(true)
  })
})
