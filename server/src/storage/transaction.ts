import type { DatabaseSync } from 'node:sqlite'

/** 여러 문장을 하나의 트랜잭션으로 묶는다. 실패하면 모두 되돌린다. */
export function runInTransaction<Result>(database: DatabaseSync, work: () => Result): Result {
  database.exec('BEGIN')
  try {
    const result = work()
    database.exec('COMMIT')
    return result
  } catch (error) {
    database.exec('ROLLBACK')
    throw error
  }
}
