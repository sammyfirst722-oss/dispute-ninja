import { describe, it, expect, vi, afterEach } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { NextRequest } from 'next/server'
import sitemap from '@/app/sitemap'
import {
  INDEXNOW_KEY,
  getCanonicalHost,
  getDisputeNinjaRoutes,
  normalizeIndexNowUrls,
  submitToIndexNow,
} from '@/lib/indexnow'
import { GET as getCronIndexNow } from '@/app/api/cron/indexnow/route'
import { POST as postIndexNow } from '@/app/api/indexnow/route'

const ROOT = path.resolve(__dirname, '..')

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('DisputeNinja IndexNow helper & sitemap', () => {
  it('ships the matching public/<key>.txt verification file', () => {
    const keyFile = path.join(ROOT, 'public', `${INDEXNOW_KEY}.txt`)
    expect(fs.existsSync(keyFile)).toBe(true)
    expect(fs.readFileSync(keyFile, 'utf8')).toBe(INDEXNOW_KEY)
  })

  it('keeps getDisputeNinjaRoutes and sitemap.xml in exact sync', () => {
    const routes = getDisputeNinjaRoutes()
    const entries = sitemap()
    expect(routes.length).toBeGreaterThanOrEqual(70)
    expect(entries.length).toBe(routes.length)
    expect(entries[0].url).toBe('https://help.lowkeyaitech.com')
    expect(entries.some((e) => e.url === 'https://help.lowkeyaitech.com/debt-rights')).toBe(true)
  })

  it('normalizes relative paths, deduplicates, and rejects third-party hosts', () => {
    const host = getCanonicalHost()
    expect(host).toBe('help.lowkeyaitech.com')

    const urls = normalizeIndexNowUrls(
      [
        '/',
        '/debt-rights',
        'https://help.lowkeyaitech.com/debt-rights',
        'https://evil.example.com/phish',
        'javascript:alert(1)',
        '',
        null,
      ],
      host
    )

    expect(urls).toEqual([
      'https://help.lowkeyaitech.com/',
      'https://help.lowkeyaitech.com/debt-rights',
    ])
  })

  it('posts expected IndexNow payload and reports success', async () => {
    const mockFetch = vi.fn().mockResolvedValue(new Response(null, { status: 200 }))
    const res = await submitToIndexNow(
      ['/', '/debt-rights'],
      'help.lowkeyaitech.com',
      mockFetch as unknown as typeof fetch
    )

    expect(res.success).toBe(true)
    expect(res.submitted).toBe(2)
    expect(mockFetch).toHaveBeenCalledTimes(1)
    const [, init] = mockFetch.mock.calls[0]
    const body = JSON.parse(init.body as string)
    expect(body).toEqual({
      host: 'help.lowkeyaitech.com',
      key: INDEXNOW_KEY,
      keyLocation: `https://help.lowkeyaitech.com/${INDEXNOW_KEY}.txt`,
      urlList: [
        'https://help.lowkeyaitech.com/',
        'https://help.lowkeyaitech.com/debt-rights',
      ],
    })
  })
})

describe('DisputeNinja IndexNow API routes', () => {
  it('enforces CRON_SECRET on GET /api/cron/indexnow when configured', async () => {
    vi.stubEnv('CRON_SECRET', 'super-secret-cron-token')
    const unauthReq = new NextRequest('https://help.lowkeyaitech.com/api/cron/indexnow')
    const unauthRes = await getCronIndexNow(unauthReq)
    expect(unauthRes.status).toBe(401)
  })

  it('submits all DisputeNinja routes from GET /api/cron/indexnow', async () => {
    vi.stubEnv('CRON_SECRET', 'super-secret-cron-token')
    const mockFetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(null, { status: 202 })
    )

    const req = new NextRequest('https://help.lowkeyaitech.com/api/cron/indexnow', {
      headers: { authorization: 'Bearer super-secret-cron-token' },
    })
    const res = await getCronIndexNow(req)
    const json = await res.json()

    expect(res.status).toBe(200)
    expect(json.success).toBe(true)
    expect(json.host).toBe('help.lowkeyaitech.com')
    expect(json.submittedUrls).toBe(getDisputeNinjaRoutes().length)
    expect(mockFetch).toHaveBeenCalledTimes(1)
  })

  it('rejects unauthorized POST /api/indexnow when CRON_SECRET is set and accepts valid payload otherwise', async () => {
    vi.stubEnv('CRON_SECRET', 'super-secret-cron-token')
    const unauthReq = new NextRequest('https://help.lowkeyaitech.com/api/indexnow', {
      method: 'POST',
      body: JSON.stringify({ urls: ['/'] }),
    })
    expect((await postIndexNow(unauthReq)).status).toBe(401)

    vi.stubEnv('CRON_SECRET', '')
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 200 }))
    const okReq = new NextRequest('https://help.lowkeyaitech.com/api/indexnow', {
      method: 'POST',
      headers: { 'x-forwarded-for': '203.0.113.42' },
      body: JSON.stringify({ urls: ['/terms', 'https://evil.example.com/nope'] }),
    })
    const okRes = await postIndexNow(okReq)
    const json = await okRes.json()
    expect(okRes.status).toBe(200)
    expect(json.submitted).toBe(1)
  })
})
