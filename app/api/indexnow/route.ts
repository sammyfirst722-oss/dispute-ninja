import { NextRequest, NextResponse } from 'next/server'
import { getCanonicalHost, submitToIndexNow } from '@/lib/indexnow'

export const dynamic = 'force-dynamic'

const RATE_WINDOW_MS = 60_000
const RATE_LIMIT = 10
const ipHits = new Map<string, number[]>()

function getClientIp(req: NextRequest): string {
  const forwarded = req.headers.get('x-forwarded-for')
  if (forwarded) return forwarded.split(',')[0].trim()
  return req.headers.get('x-real-ip') || 'unknown'
}

function checkRateLimit(ip: string, now = Date.now()): boolean {
  const recent = (ipHits.get(ip) ?? []).filter((ts) => now - ts < RATE_WINDOW_MS)
  if (recent.length >= RATE_LIMIT) {
    ipHits.set(ip, recent)
    return false
  }
  recent.push(now)
  ipHits.set(ip, recent)
  return true
}

export async function POST(req: NextRequest) {
  if (process.env.CRON_SECRET) {
    const authHeader = req.headers.get('authorization')
    if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
  }

  const ip = getClientIp(req)
  if (!checkRateLimit(ip)) {
    return NextResponse.json(
      { error: 'Rate limit exceeded. Try again shortly.' },
      { status: 429 }
    )
  }

  try {
    const body = await req.json()
    const urls = Array.isArray(body?.urls) ? body.urls : ['/']
    const host = getCanonicalHost()
    const result = await submitToIndexNow(urls, host)

    return NextResponse.json(result, {
      status: result.success ? 200 : result.status,
    })
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Invalid request payload',
      },
      { status: 400 }
    )
  }
}
