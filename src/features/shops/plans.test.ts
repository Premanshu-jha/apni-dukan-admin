import { describe, expect, it } from 'vitest'
import type { SalonSubscription } from '../../api/types'
import { planLines } from './SubscriptionSection'

const base: SalonSubscription = {
  state: 'AUTOPAY', trialEndsAt: null, paidUntil: '2027-01-10T00:00:00Z', accessUntil: null, hiddenFrom: null, razorpayStatus: 'ACTIVE',
  pricePerMonth: 999, enforced: true, paymentsReady: true, testMode: false,
  plans: { plan: 'GROW', autoPayPlan: 'GROW', scheduledPlan: null, scheduledFrom: null, change: null },
}

describe('the salon page names the plan (SubscriptionService.PlansView)', () => {
  it('the plan in effect; the trial has its features', () => {
    expect(planLines(base)).toEqual(['Plan: Grow'])
    expect(planLines({ ...base, state: 'TRIAL' })).toEqual(['Plan: Grow (the free trial has its features)'])
    expect(planLines({ ...base, plans: { ...base.plans!, plan: 'PRO', autoPayPlan: 'PRO' } })).toEqual(['Plan: Pro'])
  })

  it('a move down at the next payment, AutoPay on another plan, a change waiting, Google Play', () => {
    expect(planLines({ ...base, plans: { ...base.plans!, scheduledPlan: 'START', scheduledFrom: '2027-01-10T00:00:00Z' } })[1]).toMatch(/^Moves to Start from 10 Jan 2027$/)
    expect(planLines({ ...base, plans: { ...base.plans!, autoPayPlan: 'PRO' } })[1]).toBe('AutoPay is set up for Pro')
    const change = { id: 'c', plan: 'PRO', status: 'OPEN', amountRupees: 300, from: null, approveBy: null, startedAt: '2026-12-17T00:00:00Z', card: false }
    expect(planLines({ ...base, plans: { ...base.plans!, change } })[1]).toBe('Changing to Pro: started, the difference not paid yet')
    expect(planLines({ ...base, googlePlay: true }).at(-1)).toBe('AutoPay through Google Play: the owner changes or stops it in the Play Store')
  })

  it('nothing from an older backend or before approval', () => {
    expect(planLines({ ...base, plans: undefined })).toEqual([])
    expect(planLines({ ...base, state: 'NONE' })).toEqual([])
  })
})
