import { defineConfig } from 'vitest/config'

/**
 * @signalcast/shared를 빌드하지 않고 TS 소스로 바로 읽기 위한 export 조건.
 * 나머지는 Vite의 기본 서버 조건(defaultServerConditions)과 같다.
 * 서버는 vite를 직접 의존하지 않으므로 값을 옮겨 적는다.
 */
const SERVER_RESOLVE_CONDITIONS = ['signalcast-source', 'module', 'node', 'development|production']

export default defineConfig({
  resolve: {
    conditions: SERVER_RESOLVE_CONDITIONS,
  },
  ssr: {
    resolve: {
      conditions: SERVER_RESOLVE_CONDITIONS,
    },
  },
  test: {
    environment: 'node',
  },
})
