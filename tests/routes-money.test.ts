// Route-level tests for every route that takes or gives money-related things.
// No live calls: the `stripe` package is replaced by a fake, and fetch (Google) is replaced where needed.
// Added 2026-11-07. Existing tests/payments.test.ts already covers lib/payments.ts directly.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'

const stripeMock = vi.hoisted(() => ({
  create: vi.fn(),
  retrieve: vi.fn(),
}))

vi.mock('stripe', () => ({
  default: class FakeStripe {
    checkout = { sessions: { create: stripeMock.create, retrieve: stripeMock.retrieve } }
  },
}))

import { POST as checkoutPOST } from '@/app/api/checkout/route'
import { POST as letterPOST } from '@/app/api/generate-letter/route'
import { GET as kitGET, POST as kitPOST } from '@/app/api/kit/route'
import { POST as playVerifyPOST } from '@/app/api/play-billing/verify/route'

const SID = 'cs_test_' + 'a'.repeat(24)
const now = () => Math.floor(Date.now() / 1000)
const paid = (over: Record<string, unknown> = {}, meta: Record<string, string> = {}) => ({
  mode: 'payment',
  payment_status: 'paid',
  created: now() - 60,
  metadata: { productType: 'letter', disputeType: 'debt', creditorName: 'Acme Collections', disputedAmount: '250.00', ...meta },
  ...over,
})

function req(url: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}) {
  const hasBody = init.body !== undefined
  return new NextRequest(`http://localhost${url}`, {
    method: init.method || 'POST',
    headers: { 'content-type': 'application/json', ...(init.headers || {}) },
    body: hasBody ? (typeof init.body === 'string' ? init.body : JSON.stringify(init.body)) : undefined,
  })
}

const savedEnv = { ...process.env }
beforeEach(() => {
  stripeMock.create.mockReset()
  stripeMock.retrieve.mockReset()
  process.env.STRIPE_SECRET_KEY = 'unit-test-fake-key'
  delete process.env.PLAY_SERVICE_ACCOUNT_JSON
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  process.env = { ...savedEnv }
  vi.restoreAllMocks()
})

describe('POST /api/checkout', () => {
  it('refuses the retired mail product and unknown products, with no Stripe call', async () => {
    for (const productType of ['mail', 'subscription', 'x']) {
      const res = await checkoutPOST(req('/api/checkout', { body: { productType } }))
      expect(res.status).toBe(400)
    }
    expect(stripeMock.create).not.toHaveBeenCalled()
  })

  it('charges exactly $9.99 for one letter and $19.00 for the kit, one time, in USD', async () => {
    stripeMock.create.mockResolvedValue({ url: 'https://checkout.stripe.test/x' })
    await checkoutPOST(req('/api/checkout', { body: { productType: 'letter', creditorName: 'Acme' } }))
    await checkoutPOST(req('/api/checkout', { body: { productType: 'kit' } }))
    const [letterArgs, kitArgs] = stripeMock.create.mock.calls.map((c) => c[0])
    expect(letterArgs.mode).toBe('payment')
    expect(letterArgs.line_items).toHaveLength(1)
    expect(letterArgs.line_items[0].quantity).toBe(1)
    expect(letterArgs.line_items[0].price_data.currency).toBe('usd')
    expect(letterArgs.line_items[0].price_data.unit_amount).toBe(999)
    expect(kitArgs.line_items[0].price_data.unit_amount).toBe(1900)
    expect(kitArgs.mode).toBe('payment')
  })

  it('a client cannot set its own price', async () => {
    stripeMock.create.mockResolvedValue({ url: 'https://checkout.stripe.test/x' })
    await checkoutPOST(req('/api/checkout', { body: { productType: 'letter', unit_amount: 1, amount: 1, price: 1, unitAmount: 1 } }))
    expect(stripeMock.create.mock.calls[0][0].line_items[0].price_data.unit_amount).toBe(999)
  })

  it('returns the Stripe address and records what is being bought in metadata', async () => {
    stripeMock.create.mockResolvedValue({ url: 'https://checkout.stripe.test/abc' })
    const res = await checkoutPOST(req('/api/checkout', { body: { productType: 'letter', disputeType: 'debt', creditorName: 'Acme', disputedAmount: '99.50' } }))
    expect(await res.json()).toEqual({ checkoutUrl: 'https://checkout.stripe.test/abc' })
    const a = stripeMock.create.mock.calls[0][0]
    expect(a.metadata).toEqual({ disputeType: 'debt', creditorName: 'Acme', disputedAmount: '99.50', productType: 'letter' })
    expect(a.success_url).toContain('{CHECKOUT_SESSION_ID}')
    expect(a.cancel_url.endsWith('/?canceled=true&lang=en')).toBe(true)

    await checkoutPOST(req('/api/checkout', { body: { productType: 'letter', disputeType: 'debt', creditorName: 'Acme', disputedAmount: '99.50', lang: 'es' } }))
    const esArgs = stripeMock.create.mock.calls[1][0]
    expect(esArgs.cancel_url.endsWith('/?canceled=true&lang=es')).toBe(true)
  })

  it('sends the buyer back only to our own sites, never to an invented origin', async () => {
    stripeMock.create.mockResolvedValue({ url: 'u' })
    await checkoutPOST(req('/api/checkout', { body: { productType: 'kit' }, headers: { origin: 'https://evil.example' } }))
    await checkoutPOST(req('/api/checkout', { body: { productType: 'kit' }, headers: { origin: 'http://localhost:3000' } }))
    await checkoutPOST(req('/api/checkout', { body: { productType: 'kit' } }))
    const urls = stripeMock.create.mock.calls.map((c) => c[0].success_url as string)
    expect(urls[0].startsWith('https://dispute-ninja.vercel.app/')).toBe(true)
    expect(urls[1].startsWith('http://localhost:3000/')).toBe(true)
    expect(urls[2].startsWith('https://dispute-ninja.vercel.app/')).toBe(true)
  })

  it('cleans what the buyer typed: odd amounts fall back to 0, long names are cut to 120', async () => {
    stripeMock.create.mockResolvedValue({ url: 'u' })
    await checkoutPOST(req('/api/checkout', { body: { productType: 'letter', creditorName: 'N'.repeat(500), disputedAmount: '1e9; DROP' } }))
    const a = stripeMock.create.mock.calls[0][0]
    expect(a.metadata.creditorName).toHaveLength(120)
    expect(a.metadata.disputedAmount).toBe('0')
  })

  it('Android app: tells the app to use Google Play billing and never calls Stripe', async () => {
    const bodies = [
      req('/api/checkout', { body: { productType: 'letter', isTwa: true } }),
      req('/api/checkout', { body: { productType: 'kit' }, headers: { 'x-requested-with': 'app.vercel.disputeninja.twa' } }),
      req('/api/checkout', { body: { productType: 'kit' }, headers: { referer: 'android-app://app.vercel.disputeninja.twa' } }),
    ]
    const out = []
    for (const r of bodies) out.push(await (await checkoutPOST(r)).json())
    expect(out.every((o) => o.usePlayBilling === true && o.isAndroidApp === true)).toBe(true)
    expect(out.map((o) => o.sku)).toEqual(['disputeninja_letter', 'disputeninja_kit', 'disputeninja_kit'])
    expect(stripeMock.create).not.toHaveBeenCalled()
  })

  it('answers 503 when Stripe is not configured, without leaking anything', async () => {
    delete process.env.STRIPE_SECRET_KEY
    const res = await checkoutPOST(req('/api/checkout', { body: { productType: 'letter' } }))
    expect(res.status).toBe(503)
    expect(stripeMock.create).not.toHaveBeenCalled()
  })

  it('a Stripe failure gives a fixed message, not the provider error text', async () => {
    stripeMock.create.mockRejectedValue(new Error('Invalid API Key provided: LEAKTOKEN-123'))
    const res = await checkoutPOST(req('/api/checkout', { body: { productType: 'letter' } }))
    expect(res.status).toBe(500)
    expect(JSON.stringify(await res.json())).not.toContain('LEAKTOKEN-123')
  })

  it('malformed JSON still ends in a safe default letter checkout, not a crash', async () => {
    stripeMock.create.mockResolvedValue({ url: 'u' })
    const res = await checkoutPOST(req('/api/checkout', { body: '{not json' }))
    expect(res.status).toBe(200)
    expect(stripeMock.create.mock.calls[0][0].line_items[0].price_data.unit_amount).toBe(999)
  })
})

describe('POST /api/generate-letter (the paid product)', () => {
  it('returns no letter without proof of payment', async () => {
    for (const body of [{}, { disputeType: 'debt' }, { unlocked: true }, { paid: true, sessionId: undefined }]) {
      const res = await letterPOST(req('/api/generate-letter', { body }))
      expect(res.status).toBe(402)
      const j = await res.json()
      expect(j.letter).toBeUndefined()
    }
    expect(stripeMock.retrieve).not.toHaveBeenCalled()
  })

  it('rejects a non-object body with 400', async () => {
    const res = await letterPOST(req('/api/generate-letter', { body: '[1,2]' }))
    expect([400, 402]).toContain(res.status)
    const res2 = await letterPOST(req('/api/generate-letter', { body: 'null' }))
    expect(res2.status).toBe(400)
  })

  it('refuses a made-up session id and an unpaid one, with no letter text', async () => {
    const bad = await letterPOST(req('/api/generate-letter', { body: { sessionId: 'cs_test_short' } }))
    expect(bad.status).toBe(402)
    stripeMock.retrieve.mockResolvedValue(paid({ payment_status: 'unpaid' }))
    const unpaid = await letterPOST(req('/api/generate-letter', { body: { sessionId: SID } }))
    expect(unpaid.status).toBe(402)
    expect((await unpaid.json()).letter).toBeUndefined()
  })

  it('a paid letter is tied to what was entered at checkout, not to what the browser sends now', async () => {
    stripeMock.retrieve.mockResolvedValue(paid({}, { disputeType: 'debt', creditorName: 'Acme Collections', disputedAmount: '250.00' }))
    const res = await letterPOST(req('/api/generate-letter', {
      body: { sessionId: SID, disputeType: 'medical', creditorName: 'SOMEONE ELSE LLC', disputedAmount: '9999', userName: 'Pat Doe' },
    }))
    expect(res.status).toBe(200)
    const j = await res.json()
    expect(j.letter).toContain('Acme Collections')
    expect(j.letter).toContain('250.00')
    expect(j.letter).not.toContain('SOMEONE ELSE LLC')
    expect(j.letter).toContain('FDCPA')
    expect(j.letter).toContain('Pat Doe')
  })

  it('a paid session for another app is refused (cross-app session id)', async () => {
    stripeMock.retrieve.mockResolvedValue(paid({}, { productType: 'plainnews' }))
    const res = await letterPOST(req('/api/generate-letter', { body: { sessionId: SID } }))
    expect(res.status).toBe(402)
  })

  it('a monthly subscription session cannot unlock a letter', async () => {
    stripeMock.retrieve.mockResolvedValue(paid({ mode: 'subscription' }))
    const res = await letterPOST(req('/api/generate-letter', { body: { sessionId: SID } }))
    expect(res.status).toBe(402)
  })

  it('a paid session older than 30 days is refused', async () => {
    stripeMock.retrieve.mockResolvedValue(paid({ created: now() - 31 * 24 * 3600 }))
    const res = await letterPOST(req('/api/generate-letter', { body: { sessionId: SID } }))
    expect(res.status).toBe(402)
  })

  it('Spanish buyers get the explanation first, English letter follows', async () => {
    stripeMock.retrieve.mockResolvedValue(paid({}, { disputeType: 'medical' }))
    const res = await letterPOST(req('/api/generate-letter', { body: { sessionId: SID, lang: 'es' } }))
    const j = await res.json()
    expect(j.explanation).toContain('ESPAÑOL')
    expect(j.letter.startsWith(j.explanation)).toBe(true)
    expect(j.letterBody).toContain('CERTIFIED MAIL')
  })

  it('every dispute type produces its own letter with the signature line', async () => {
    const wanted: Record<string, string> = { medical: 'NO SURPRISES ACT', debt: 'DEBT VALIDATION', credit: 'SECTION 609', deposit: 'SECURITY DEPOSIT' }
    for (const [type, marker] of Object.entries(wanted)) {
      stripeMock.retrieve.mockResolvedValue(paid({}, { disputeType: type }))
      const j = await (await letterPOST(req('/api/generate-letter', { body: { sessionId: SID } }))).json()
      expect(j.letterBody).toContain(marker)
      expect(j.letterBody).toContain('Signature: ___')
    }
  })

  it('a Stripe lookup error ends as a refusal, not a free letter', async () => {
    stripeMock.retrieve.mockRejectedValue(new Error('network down'))
    const res = await letterPOST(req('/api/generate-letter', { body: { sessionId: SID } }))
    expect(res.status).toBe(402)
    expect((await res.json()).letter).toBeUndefined()
  })
})

describe('/api/kit (the paid zip)', () => {
  it('GET without a session id or with a made-up one is refused', async () => {
    const a = await kitGET(req('/api/kit', { method: 'GET' }))
    expect(a.status).toBe(402)
    const b = await kitGET(req('/api/kit?session_id=cs_test_nope', { method: 'GET' }))
    expect(b.status).toBe(402)
  })

  it('GET with an unpaid session is refused', async () => {
    stripeMock.retrieve.mockResolvedValue(paid({ payment_status: 'unpaid' }, { productType: 'kit' }))
    const res = await kitGET(req(`/api/kit?session_id=${SID}`, { method: 'GET' }))
    expect(res.status).toBe(402)
  })

  it('a paid single-LETTER session cannot download the KIT', async () => {
    stripeMock.retrieve.mockResolvedValue(paid({}, { productType: 'letter' }))
    const res = await kitGET(req(`/api/kit?session_id=${SID}`, { method: 'GET' }))
    expect(res.status).toBe(402)
    expect((await res.json()).reason).toBe('wrong_product')
  })

  it('a paid KIT session gets the zip, private and not cached', async () => {
    stripeMock.retrieve.mockResolvedValue(paid({}, { productType: 'kit' }))
    const res = await kitGET(req(`/api/kit?session_id=${SID}`, { method: 'GET' }))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('application/zip')
    expect(res.headers.get('cache-control')).toContain('no-store')
    const bytes = new Uint8Array(await res.arrayBuffer())
    expect(bytes.length).toBeGreaterThan(100)
    expect(String.fromCharCode(bytes[0], bytes[1])).toBe('PK') // zip magic
  })

  it('POST (Android) with an unknown product or bad token is refused before Google is asked', async () => {
    const f = vi.fn()
    vi.stubGlobal('fetch', f)
    for (const playPurchase of [{ sku: 'disputeninja_mail', purchaseToken: 'x'.repeat(40) }, { sku: 'disputeninja_kit', purchaseToken: 'short' }, undefined]) {
      const res = await kitPOST(req('/api/kit', { body: { playPurchase } }))
      expect(res.status).toBe(402)
    }
    expect(f).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })
})

describe('POST /api/play-billing/verify', () => {
  it('refuses unknown products, bad tokens and empty bodies (402, verified false)', async () => {
    const f = vi.fn()
    vi.stubGlobal('fetch', f)
    for (const body of [{}, { sku: 'disputeninja_mail', purchaseToken: 'x'.repeat(40) }, { sku: 'disputeninja_kit', purchaseToken: '!!' }, '{bad json']) {
      const res = await playVerifyPOST(req('/api/play-billing/verify', { body }))
      expect(res.status).toBe(402)
      expect((await res.json()).verified).toBe(false)
    }
    expect(f).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it('without Google credentials a well-formed token is NOT accepted (503, not verified)', async () => {
    const f = vi.fn()
    vi.stubGlobal('fetch', f)
    const res = await playVerifyPOST(req('/api/play-billing/verify', { body: { sku: 'disputeninja_kit', purchaseToken: 'T'.repeat(40) } }))
    expect(res.status).toBe(503)
    expect((await res.json()).verified).toBe(false)
    expect(f).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })
})
