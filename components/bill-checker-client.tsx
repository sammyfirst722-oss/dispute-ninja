'use client'

import React, { useRef, useState } from 'react'
import Link from 'next/link'
import { CheckSquare, Square, ArrowRight, ExternalLink, RotateCcw, ClipboardCheck } from 'lucide-react'

interface ConcernItem {
  id: string
  label: string
  action: string
  disputeType: 'debt' | 'medical'
}

const CONCERNS: ConcernItem[] = [
  {
    id: 'unrecognized',
    label: 'I do not recognize the bill or debt.',
    action: 'Ask the biller or collector in writing for details that identify the account and the original creditor.',
    disputeType: 'debt',
  },
  {
    id: 'wrong-amount',
    label: 'The amount looks wrong or includes a charge I do not recognize.',
    action: 'Compare the bill against your receipts or insurance Explanation of Benefits, and ask for an itemized statement with billing codes.',
    disputeType: 'medical',
  },
  {
    id: 'already-paid',
    label: 'I already paid, or insurance should have covered part of it.',
    action: 'Gather your payment receipt or insurance statement and ask the billing department to review and adjust the balance.',
    disputeType: 'medical',
  },
  {
    id: 'collector-no-notice',
    label: 'A debt collector contacted me without written proof of the debt.',
    action: 'Ask the collector for written debt validation (15 U.S.C. § 1692g). Watch the notice date because federal dispute rights have a 30-day window.',
    disputeType: 'debt',
  },
]

export function BillCheckerClient() {
  const [checkedIds, setCheckedIds] = useState<string[]>([])
  const [showResult, setShowResult] = useState(false)
  const resultsHeadingRef = useRef<HTMLHeadingElement>(null)

  const toggle = (id: string) => {
    setCheckedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]))
  }

  const handleShow = () => {
    setShowResult(true)
    setTimeout(() => resultsHeadingRef.current?.focus(), 0)
  }

  const handleClear = () => {
    setCheckedIds([])
    setShowResult(false)
  }

  const selected = CONCERNS.filter((c) => checkedIds.includes(c.id))

  return (
    <div className="space-y-8">
      <div className="space-y-3">
        <div className="inline-flex items-center gap-2 rounded-full bg-emerald-500/15 border border-emerald-400/40 px-3 py-1 text-xs font-bold text-emerald-200">
          <ClipboardCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Free pre-dispute checklist</span>
        </div>
        <h1 className="text-3xl font-black text-white tracking-tight">Bill &amp; Debt Review Checklist</h1>
        <p className="text-base text-slate-200 leading-relaxed">
          Select anything that matches your situation. We will show practical facts to check before you build a dispute letter.
        </p>
        <p className="text-xs text-slate-300">
          Private by design: your selections stay in this browser. Do not enter account numbers or personal details here.
        </p>
      </div>

      <section className="rounded-3xl bg-slate-900 border border-slate-700 p-5 sm:p-8 space-y-6">
        <fieldset className="space-y-3">
          <legend className="text-base font-bold text-white mb-2">
            What concerns you about this bill or collection notice?
          </legend>

          {CONCERNS.map((item) => {
            const isChecked = checkedIds.includes(item.id)
            return (
              <label
                key={item.id}
                className={`flex items-start gap-3 min-h-[48px] rounded-2xl border p-4 cursor-pointer transition-colors dn-pressable focus-within:ring-2 focus-within:ring-emerald-400 focus-within:ring-offset-2 focus-within:ring-offset-slate-900 ${
                  isChecked
                    ? 'bg-emerald-500/15 border-emerald-400 text-white'
                    : 'bg-slate-950/70 border-slate-700 text-slate-100 hover:border-slate-500'
                }`}
              >
                <input
                  type="checkbox"
                  checked={isChecked}
                  onChange={() => toggle(item.id)}
                  className="sr-only"
                />
                {isChecked ? (
                  <CheckSquare className="w-5 h-5 text-emerald-400 mt-0.5 shrink-0" aria-hidden="true" />
                ) : (
                  <Square className="w-5 h-5 text-slate-400 mt-0.5 shrink-0" aria-hidden="true" />
                )}
                <span className="text-sm sm:text-base font-medium leading-snug flex-1">{item.label}</span>
                {isChecked && (
                  <span className="text-xs font-bold text-emerald-300 bg-emerald-500/20 border border-emerald-400/40 px-2 py-0.5 rounded-full shrink-0">
                    Selected
                  </span>
                )}
              </label>
            )
          })}
        </fieldset>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleShow}
            className="inline-flex items-center justify-center gap-2 min-h-[48px] px-6 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-sm sm:text-base cursor-pointer dn-pressable"
          >
            <span>Show my checklist</span>
          </button>

          {(checkedIds.length > 0 || showResult) && (
            <button
              type="button"
              onClick={handleClear}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-700 bg-slate-950 text-slate-200 hover:bg-slate-800 hover:text-white text-sm font-semibold cursor-pointer dn-pressable"
            >
              <RotateCcw className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Clear choices</span>
            </button>
          )}
        </div>
      </section>

      {showResult && (
        <section
          aria-live="polite"
          className="rounded-3xl bg-slate-900 border border-emerald-500/40 p-5 sm:p-8 space-y-5"
        >
          <h2 ref={resultsHeadingRef} tabIndex={-1} className="text-xl font-black text-white outline-none">
            Things to check first
          </h2>

          {selected.length > 0 ? (
            <ul className="space-y-3 list-disc pl-5 text-sm sm:text-base text-slate-100 leading-relaxed">
              {selected.map((item) => (
                <li key={item.id}>{item.action}</li>
              ))}
            </ul>
          ) : (
            <p className="text-sm sm:text-base text-slate-200 leading-relaxed">
              You did not select a specific concern above. A safe first step is to request an itemized statement in writing before paying.
            </p>
          )}

          <p className="text-xs sm:text-sm text-slate-300 leading-relaxed border-t border-slate-800 pt-4">
            This checklist cannot verify whether a specific charge is valid and is not legal advice. If you receive court papers, respond by the deadline and consider legal help.
          </p>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
            <a
              href="https://www.consumerfinance.gov/ask-cfpb/what-information-does-a-debt-collector-have-to-give-me-about-the-debt-en-331/"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 min-h-[44px] text-sm font-semibold text-sky-300 hover:text-sky-200 underline underline-offset-4"
            >
              <span>Read the CFPB guide to debt validation notices</span>
              <ExternalLink className="w-4 h-4 shrink-0" aria-hidden="true" />
            </a>

            <Link
              href="/"
              className="inline-flex items-center justify-center gap-2 min-h-[48px] px-5 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-sm sm:text-base dn-pressable"
            >
              <span>Build your dispute letter</span>
              <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
            </Link>
          </div>
        </section>
      )}
    </div>
  )
}
