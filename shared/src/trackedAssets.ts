/**
 * 웹과 서버가 함께 쓰는 추적 코인 목록.
 * 한 줄을 더하면 김프 화면(웹)과 뉴스 영향 분석(서버)이 함께 그 코인을 다룬다.
 * 업비트 원화 마켓과 바이낸스 USDT 마켓이 모두 있는 코인만 넣는다.
 */
export interface TrackedAssetDefinition {
  /** 코인 기호 (예: BTC). 거래소 마켓 이름과 뉴스 판정 결과의 키로 쓴다. */
  readonly id: string
  /** 화면에 보이는 한국어 이름 */
  readonly displayName: string
}

export const TRACKED_ASSET_DEFINITIONS = [
  { id: 'BTC', displayName: '비트코인' },
  { id: 'ETH', displayName: '이더리움' },
  { id: 'XRP', displayName: '엑스알피' },
  { id: 'SOL', displayName: '솔라나' },
  { id: 'DOGE', displayName: '도지코인' },
] as const satisfies readonly TrackedAssetDefinition[]

export type TrackedAssetId = (typeof TRACKED_ASSET_DEFINITIONS)[number]['id']

export const TRACKED_ASSET_IDS: readonly TrackedAssetId[] = TRACKED_ASSET_DEFINITIONS.map(
  (definition) => definition.id,
)

export function isTrackedAssetId(value: unknown): value is TrackedAssetId {
  return typeof value === 'string' && (TRACKED_ASSET_IDS as readonly string[]).includes(value)
}
