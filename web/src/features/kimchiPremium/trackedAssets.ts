import { TRACKED_ASSET_DEFINITIONS, type TrackedAssetDefinition } from '@signalcast/shared'
import type { MarketReference } from '../../shared/market/marketStore'
import { removeDuplicateMarkets } from '../../shared/market/marketStore'

export interface TrackedAsset {
  /** 코인 기호 (예: BTC) */
  id: string
  displayName: string
  /** 원화 마켓 (업비트) */
  domesticMarket: MarketReference
  /** USDT 마켓 (바이낸스) */
  foreignMarket: MarketReference
}

function createTrackedAsset({ id, displayName }: TrackedAssetDefinition): TrackedAsset {
  return {
    id,
    displayName,
    domesticMarket: { exchange: 'upbit', symbol: `KRW-${id}` },
    foreignMarket: { exchange: 'binance', symbol: `${id}USDT` },
  }
}

/**
 * 김프를 보여줄 코인 목록. 코인 자체는 @signalcast/shared에서 한 줄로 추가하고,
 * 여기서는 각 코인의 업비트 원화 마켓과 바이낸스 USDT 마켓을 붙인다.
 */
export const TRACKED_ASSETS: readonly TrackedAsset[] = TRACKED_ASSET_DEFINITIONS.map(createTrackedAsset)

/** 테더 김프 계산에 쓰는 업비트 USDT 원화 마켓 */
export const UPBIT_USDT_MARKET: MarketReference = { exchange: 'upbit', symbol: 'KRW-USDT' }

/** 구독해야 할 모든 마켓 (중복 제거) */
export function listRequiredMarkets(assets: readonly TrackedAsset[]): MarketReference[] {
  return removeDuplicateMarkets([
    UPBIT_USDT_MARKET,
    ...assets.flatMap((asset) => [asset.domesticMarket, asset.foreignMarket]),
  ])
}
