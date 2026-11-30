import type { DatabaseSync } from 'node:sqlite'
import { runInTransaction } from './transaction.js'

/**
 * DB 스키마 변경 목록. 한 번 배포한 항목은 고치지 않고, 바꿀 일이 있으면 새 버전을 뒤에 더한다.
 *
 * 저장하는 것은 뉴스 제목, 매체 도메인, 원문 링크, 수집 시각, LLM 판정뿐이다.
 * 기사 본문과 시세는 저장하지 않는다 (CLAUDE.md 약관 규칙).
 */
interface Migration {
  version: number
  description: string
  sql: string
}

export const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    description: '뉴스, 분석 결과, 코인별 판정, LLM 하루 호출 수',
    sql: `
      CREATE TABLE news_items (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        url TEXT NOT NULL UNIQUE,
        source_domain TEXT NOT NULL,
        source_language TEXT,
        collected_at TEXT NOT NULL,
        source_api TEXT NOT NULL,
        stored_at TEXT NOT NULL
      );
      CREATE INDEX news_items_by_collected_at ON news_items (collected_at DESC);

      CREATE TABLE news_analyses (
        news_id TEXT PRIMARY KEY REFERENCES news_items (id) ON DELETE CASCADE,
        status TEXT NOT NULL CHECK (status IN ('analyzed', 'rejected')),
        summary_ko TEXT,
        rejection_reason TEXT,
        provider TEXT NOT NULL,
        model TEXT NOT NULL,
        prompt_version TEXT NOT NULL,
        analyzed_at TEXT NOT NULL,
        CHECK ((status = 'analyzed' AND summary_ko IS NOT NULL) OR (status = 'rejected' AND rejection_reason IS NOT NULL))
      );

      CREATE TABLE asset_judgements (
        news_id TEXT NOT NULL REFERENCES news_analyses (news_id) ON DELETE CASCADE,
        asset_id TEXT NOT NULL,
        impact TEXT NOT NULL CHECK (impact IN ('positive', 'negative', 'neutral')),
        confidence TEXT NOT NULL CHECK (confidence IN ('low', 'medium', 'high')),
        reason TEXT NOT NULL,
        PRIMARY KEY (news_id, asset_id)
      );
      CREATE INDEX asset_judgements_by_asset ON asset_judgements (asset_id);

      CREATE TABLE llm_daily_usage (
        usage_date TEXT NOT NULL,
        provider TEXT NOT NULL,
        call_count INTEGER NOT NULL CHECK (call_count >= 0),
        PRIMARY KEY (usage_date, provider)
      );
    `,
  },
]

export function runMigrations(database: DatabaseSync, now: () => Date = () => new Date()): void {
  database.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      description TEXT NOT NULL,
      applied_at TEXT NOT NULL
    )
  `)
  const appliedVersions = new Set(
    database
      .prepare('SELECT version FROM schema_migrations')
      .all()
      .map((row) => Number(row['version'])),
  )
  const recordMigration = database.prepare(
    'INSERT INTO schema_migrations (version, description, applied_at) VALUES (?, ?, ?)',
  )

  for (const migration of MIGRATIONS) {
    if (appliedVersions.has(migration.version)) continue
    runInTransaction(database, () => {
      database.exec(migration.sql)
      recordMigration.run(migration.version, migration.description, now().toISOString())
    })
  }
}
