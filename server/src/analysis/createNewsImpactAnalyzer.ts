import { ConfigError, type NewsAnalysisConfig } from '../config.js'
import type { NewsImpactAnalyzer } from './newsImpactAnalyzer.js'
import { CloudflareWorkersAiNewsImpactAnalyzer } from './providers/cloudflareWorkersAiNewsImpactAnalyzer.js'

/**
 * 설정(LLM_PROVIDER)에 맞는 공급자 어댑터를 만든다.
 * 공급자를 더할 때는 어댑터 파일을 만들고 여기에 한 갈래만 더한다.
 * 가짜(테스트용) 어댑터는 여기서 만들 수 없다.
 */
export function createNewsImpactAnalyzer(
  config: NewsAnalysisConfig,
  fetchFunction: typeof fetch = fetch,
): NewsImpactAnalyzer {
  switch (config.llmProvider) {
    case 'cloudflare-workers-ai': {
      if (config.cloudflareWorkersAi === null) {
        throw new ConfigError('Cloudflare Workers AI 설정이 없습니다. NEWS_ANALYSIS_ENABLED=true인지 확인하세요')
      }
      return new CloudflareWorkersAiNewsImpactAnalyzer({ ...config.cloudflareWorkersAi, fetch: fetchFunction })
    }
  }
}
