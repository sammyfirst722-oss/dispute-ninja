import { NextRequest, NextResponse } from 'next/server'
import {
  getCanonicalHost,
  getDisputeNinjaRoutes,
  submitToIndexNow,
} from '@/lib/indexnow'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  if (process.env.CRON_SECRET) {
    const authHeader = req.headers.get('authorization')
    if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
  }

  try {
    const host = getCanonicalHost()
    const urls = getDisputeNinjaRoutes().map((entry) => entry.path || '/')
    const result = await submitToIndexNow(urls, host)

    return NextResponse.json(
      {
        success: result.success,
        host,
        submittedUrls: result.submitted,
        totalQueued: urls.length,
        message: result.message,
        status: result.status,
        timestamp: new Date().toISOString(),
      },
      { status: result.success ? 200 : result.status }
    )
  } catch (error) {
    console.error('[DisputeNinja IndexNow Cron Error]:', error)
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown cron error',
      },
      { status: 500 }
    )
  }
}
