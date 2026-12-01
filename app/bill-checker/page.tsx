import type { Metadata } from 'next'
import { BillCheckerClient } from '@/components/bill-checker-client'
import { SITE_URL } from '@/lib/site'

export const metadata: Metadata = {
  title: 'Bill & Debt Review Checklist | DisputeNinja',
  description:
    'Check what to look for on an unfamiliar bill or debt collector notice before you write a dispute letter.',
  alternates: {
    canonical: `${SITE_URL}/bill-checker`,
  },
}

export default function BillCheckerPage() {
  return (
    <main id="main-content" tabIndex={-1} className="max-w-3xl mx-auto px-4 py-8 sm:py-12 outline-none">
      <BillCheckerClient />
    </main>
  )
}
