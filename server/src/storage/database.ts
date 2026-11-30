import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { runMigrations } from './migrations.js'

export const IN_MEMORY_DATABASE = ':memory:'

/**
 * SQLite 파일을 열고 스키마를 최신으로 맞춘다.
 * 파일은 server/data/ 아래에 두며 커밋하지 않는다 (.gitignore).
 */
export function openDatabase(databaseFilePath: string): DatabaseSync {
  if (databaseFilePath !== IN_MEMORY_DATABASE) {
    mkdirSync(dirname(databaseFilePath), { recursive: true })
  }
  const database = new DatabaseSync(databaseFilePath, { enableForeignKeyConstraints: true })
  if (databaseFilePath !== IN_MEMORY_DATABASE) {
    // 주기 작업이 쓰는 동안에도 공개 API가 읽을 수 있게 한다
    database.exec('PRAGMA journal_mode = WAL')
  }
  runMigrations(database)
  return database
}
