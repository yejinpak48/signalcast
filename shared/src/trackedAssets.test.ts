import { describe, expect, it } from 'vitest'
import { isTrackedAssetId, TRACKED_ASSET_IDS } from './trackedAssets.js'

describe('TRACKED_ASSET_IDS', () => {
  it('시작 코인 다섯 개를 순서대로 담는다', () => {
    expect(TRACKED_ASSET_IDS).toEqual(['BTC', 'ETH', 'XRP', 'SOL', 'DOGE'])
  })
})

describe('isTrackedAssetId', () => {
  it('추적 중인 코인 기호만 참이다', () => {
    expect(isTrackedAssetId('BTC')).toBe(true)
    expect(isTrackedAssetId('btc')).toBe(false)
    expect(isTrackedAssetId('ADA')).toBe(false)
    expect(isTrackedAssetId(1)).toBe(false)
    expect(isTrackedAssetId(undefined)).toBe(false)
  })
})
