import { getAllDisputeSlugs } from '@/lib/dispute-guides'
import { getPublishedStates, stateSlug } from '@/lib/state-guides'
import { SITE_URL } from '@/lib/site'

/**
 * Public IndexNow verification key for DisputeNinja (help.lowkeyaitech.com).
 * Served at https://<host>/<INDEXNOW_KEY>.txt (IndexNow requires this file to be public).
 */
export const INDEXNOW_KEY = '4a9c2e8f1b7d40329e6a5c1d8f3b2e74'
export const INDEXNOW_ENDPOINT = 'https://api.indexnow.org/IndexNow'
export const MAX_URLS_PER_BATCH = 10000

export interface SitemapRouteEntry {
  path: string
  changeFrequency: 'daily' | 'weekly' | 'monthly' | 'yearly'
  priority: number
}

export interface IndexNowResult {
  success: boolean
  status: number
  submitted: number
  message: string
}

/**
 * Returns every public indexable route on DisputeNinja so sitemap.xml and
 * the IndexNow cron always stay in sync.
 */
export function getDisputeNinjaRoutes(): SitemapRouteEntry[] {
  const slugs = getAllDisputeSlugs()
  const states = getPublishedStates()

  return [
    { path: '', changeFrequency: 'daily', priority: 1.0 },
    { path: '/bill-checker', changeFrequency: 'monthly', priority: 0.7 },
    ...(states.length > 0
      ? [{ path: '/debt-rights', changeFrequency: 'monthly' as const, priority: 0.8 }]
      : []),
    { path: '/terms', changeFrequency: 'yearly', priority: 0.3 },
    ...slugs.map((slug) => ({
      path: `/dispute/${slug}`,
      changeFrequency: 'weekly' as const,
      priority: 0.8,
    })),
    ...states.map((s) => ({
      path: `/debt-rights/${stateSlug(s.state)}`,
      changeFrequency: 'monthly' as const,
      priority: 0.7,
    })),
  ]
}

export function getCanonicalHost(siteUrl = SITE_URL): string {
  try {
    return new URL(siteUrl).host
  } catch {
    return 'help.lowkeyaitech.com'
  }
}

/**
 * Normalizes relative paths or absolute URLs and pins strictly to the canonical host
 * so the endpoint cannot be abused to ping third-party domains.
 */
export function normalizeIndexNowUrls(urls: unknown[], host = getCanonicalHost()): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  const expectedHost = host.toLowerCase()

  for (const raw of urls) {
    if (typeof raw !== 'string') continue
    const trimmed = raw.trim()
    if (!trimmed) continue

    let normalized: string
    if (trimmed.startsWith('/')) {
      normalized = `https://${host}${trimmed}`
    } else {
      try {
        const parsed = new URL(trimmed)
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') continue
        if (parsed.host.toLowerCase() !== expectedHost) continue
        normalized = `https://${host}${parsed.pathname}${parsed.search}`
      } catch {
        continue
      }
    }

    if (!seen.has(normalized)) {
      seen.add(normalized)
      out.push(normalized)
    }
  }

  return out
}

export async function submitToIndexNow(
  urls: unknown[],
  host = getCanonicalHost(),
  fetchImpl: typeof fetch = fetch
): Promise<IndexNowResult> {
  const formattedUrls = normalizeIndexNowUrls(urls, host).slice(0, MAX_URLS_PER_BATCH)

  if (formattedUrls.length === 0) {
    return {
      success: false,
      status: 400,
      submitted: 0,
      message: 'No valid URLs for this host were provided.',
    }
  }

  const payload = {
    host,
    key: INDEXNOW_KEY,
    keyLocation: `https://${host}/${INDEXNOW_KEY}.txt`,
    urlList: formattedUrls,
  }

  try {
    const response = await fetchImpl(INDEXNOW_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
      },
      body: JSON.stringify(payload),
    })

    const success = response.status >= 200 && response.status < 300
    return {
      success,
      status: response.status,
      submitted: success ? formattedUrls.length : 0,
      message: success
        ? `Submitted ${formattedUrls.length} URL(s) to IndexNow for ${host}.`
        : `IndexNow returned HTTP ${response.status}.`,
    }
  } catch (error) {
    return {
      success: false,
      status: 500,
      submitted: 0,
      message: error instanceof Error ? error.message : 'Network error calling IndexNow.',
    }
  }
}
