import { describe, expect, it } from 'vitest'
import { canonicalizeArticleUrl, createNewsId, normalizeSourceDomain, normalizeTitle } from './headlineNormalization.js'

describe('canonicalizeArticleUrl', () => {
  it('추적 파라미터, 해시, 끝 슬래시를 지우고 호스트를 소문자로 바꾼다', () => {
    expect(canonicalizeArticleUrl('https://News.Example.com/a/b/?utm_source=x&id=7&fbclid=y#top')).toBe(
      'https://news.example.com/a/b?id=7',
    )
  })

  it('쿼리 파라미터 순서가 달라도 같은 주소가 된다', () => {
    expect(canonicalizeArticleUrl('https://example.com/a?b=2&a=1')).toBe(
      canonicalizeArticleUrl('https://example.com/a?a=1&b=2'),
    )
  })

  it('http(s)가 아니거나 잘못된 주소는 버린다', () => {
    expect(canonicalizeArticleUrl('ftp://example.com/a')).toBeNull()
    expect(canonicalizeArticleUrl('javascript:alert(1)')).toBeNull()
    expect(canonicalizeArticleUrl('not a url')).toBeNull()
  })
})

describe('createNewsId', () => {
  it('같은 주소는 같은 32자리 id가 된다', () => {
    const id = createNewsId('https://example.com/a')
    expect(id).toMatch(/^[0-9a-f]{32}$/)
    expect(createNewsId('https://example.com/a')).toBe(id)
    expect(createNewsId('https://example.com/b')).not.toBe(id)
  })

  it('www. 유무만 다른 주소는 같은 기사로 본다', () => {
    expect(createNewsId('https://www.example.com/a')).toBe(createNewsId('https://example.com/a'))
  })
})

describe('normalizeTitle', () => {
  it('공백을 정리하고 빈 제목이나 지나치게 긴 제목은 버린다', () => {
    expect(normalizeTitle('  Bitcoin \n rises  ')).toBe('Bitcoin rises')
    expect(normalizeTitle('   ')).toBeNull()
    expect(normalizeTitle('a'.repeat(301))).toBeNull()
  })
})

describe('normalizeSourceDomain', () => {
  it('www.를 떼고 소문자로 바꾼다', () => {
    expect(normalizeSourceDomain('WWW.Example.com')).toBe('example.com')
    expect(normalizeSourceDomain(' ')).toBeNull()
  })
})
