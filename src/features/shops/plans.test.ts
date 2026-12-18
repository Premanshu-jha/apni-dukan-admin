import { describe, expect, it } from 'vitest'
import type { SalonSubscription } from '../../api/types'
import { headline, inFreeTrial, planLines } from './SubscriptionSection'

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

describe("the salon page's first line in the free trial (Pro, nothing to pay; backend ac92b3f)", () => {
  const NOW = Date.parse('2026-12-18T11:00:00Z')
  const trial: SalonSubscription = {
    ...base, state: 'TRIAL', trialEndsAt: '2027-01-05T06:00:00Z', paidUntil: null, accessUntil: '2027-01-05T06:00:00Z', razorpayStatus: null,
    plans: { plan: 'PRO', trialPlan: 'PRO', prices: { START: 499, GROW: 999, PRO: 1999 }, autoPayPlan: null, scheduledPlan: null, scheduledFrom: null, change: null },
  }

  it('no plan picked: no price (pricePerMonth is still Grow’s 999)', () => {
    expect(headline(trial, NOW)).toBe('Free trial (Pro) · no plan picked yet')
  })

  it('AutoPay set up (state AUTOPAY): its plan, price and first charge', () => {
    const grow: SalonSubscription = {
      ...trial, state: 'AUTOPAY', razorpayStatus: 'AUTHENTICATED',
      plans: { ...trial.plans!, autoPayPlan: 'GROW', scheduledPlan: 'GROW', scheduledFrom: '2027-01-05T06:00:00Z' },
    }
    expect(inFreeTrial(grow, NOW)).toBe(true)
    expect(headline(grow, NOW)).toBe('Free trial (Pro) · AutoPay: Grow ₹999 a month from 5 Jan 2027')
    expect(headline({ ...grow, pricePerMonth: 1999, plans: { ...grow.plans!, autoPayPlan: 'PRO', scheduledPlan: null, scheduledFrom: null } }, NOW)).toBe(
      'Free trial (Pro) · AutoPay: Pro ₹1999 a month from 5 Jan 2027',
    )
    // An older backend without prices: the salon's own price, which is its AutoPay's
    expect(headline({ ...grow, plans: { ...grow.plans!, prices: undefined } }, NOW)).toBe('Free trial (Pro) · AutoPay: Grow ₹999 a month from 5 Jan 2027')
    // Past the trial's end, the first charge on its way and nothing paid: still the trial
    expect(headline(grow, Date.parse('2027-01-05T07:00:00Z'))).toBe('Free trial (Pro) · AutoPay: Grow ₹999 a month from 5 Jan 2027')
  })

  it('paid, and after the trial: the state and price as before', () => {
    expect(inFreeTrial({ ...base, trialEndsAt: '2026-11-01T06:00:00Z' }, NOW)).toBe(false)
    expect(headline({ ...base, trialEndsAt: '2026-11-01T06:00:00Z' }, NOW)).toBe('AutoPay on · ₹999 a month')
    expect(headline({ ...base, state: 'PAID', trialEndsAt: '2026-11-01T06:00:00Z', razorpayStatus: null }, NOW)).toBe('Paid (AutoPay off) · ₹999 a month')
    expect(headline({ ...trial, state: 'HIDDEN', trialEndsAt: '2026-12-01T06:00:00Z', accessUntil: '2026-12-01T06:00:00Z', hiddenFrom: '2026-12-04T18:30:00Z', plans: { ...trial.plans!, plan: 'GROW' } }, NOW)).toBe(
      'Not paid: hidden from customers · ₹999 a month',
    )
  })
})

describe('PlanRules.trialInEffect exactly (backend b019c5b): paid past the trial, it still runs until trialEndsAt', () => {
  const ENDS = '2027-01-05T06:00:00Z'
  const before = Date.parse(ENDS) - 1000
  const after = Date.parse(ENDS) + 1000
  const paidAhead: SalonSubscription = {
    ...base, state: 'PAID', trialEndsAt: ENDS, paidUntil: '2027-02-05T06:00:00Z', accessUntil: '2027-02-05T06:00:00Z', razorpayStatus: null,
    plans: { plan: 'PRO', trialPlan: 'PRO', prices: { START: 499, GROW: 999, PRO: 1999 }, autoPayPlan: null, scheduledPlan: null, scheduledFrom: null, change: null },
  }

  it('paid, AutoPay off: "Free trial (Pro)" at trialEndsAt − 1 s, the paid line at + 1 s', () => {
    expect(inFreeTrial(paidAhead, before)).toBe(true)
    expect(headline(paidAhead, before)).toBe('Free trial (Pro) · AutoPay off')
    expect(inFreeTrial(paidAhead, after)).toBe(false)
    expect(headline(paidAhead, after)).toBe('Paid (AutoPay off) · ₹999 a month')
  })

  it('paid, AutoPay on: the trial at − 1 s with the next charge; AutoPay on at + 1 s', () => {
    const autoPay: SalonSubscription = { ...paidAhead, state: 'AUTOPAY', razorpayStatus: 'ACTIVE', plans: { ...paidAhead.plans!, autoPayPlan: 'GROW' } }
    expect(headline(autoPay, before)).toBe('Free trial (Pro) · AutoPay: Grow ₹999 a month from 5 Feb 2027')
    expect(headline(autoPay, after)).toBe('AutoPay on · ₹999 a month')
  })

  it('nothing paid: AutoPay\'s first charge on its way keeps the trial at + 1 s; without AutoPay it is over', () => {
    const waiting: SalonSubscription = { ...paidAhead, state: 'AUTOPAY', paidUntil: null, accessUntil: ENDS, razorpayStatus: 'AUTHENTICATED', plans: { ...paidAhead.plans!, autoPayPlan: 'GROW' } }
    expect(inFreeTrial(waiting, before)).toBe(true)
    expect(inFreeTrial(waiting, after)).toBe(true)
    expect(inFreeTrial({ ...waiting, state: 'GRACE' }, after)).toBe(false)
  })
})

describe('Google Play retrying a failed renewal is not AutoPay running (backend #149, N1)', () => {
  // SubscriptionService.view: state from autoPayOn (false now), googlePlay false, autoPayFailed true, no autoPayPlan
  const grace: SalonSubscription = {
    ...base, state: 'PAID', trialEndsAt: '2026-11-01T06:00:00Z', paidUntil: '2026-12-20T06:00:00Z', razorpayStatus: null, googlePlay: false, autoPayFailed: true,
    plans: { ...base.plans!, autoPayPlan: null },
  }
  const NOW = Date.parse('2026-12-18T11:00:00Z')
  it('"Paid (AutoPay not running)", not "AutoPay off"; no Google Play AutoPay line', () => {
    expect(headline(grace, NOW)).toBe('Paid (AutoPay not running) · ₹999 a month')
    expect(planLines(grace)).toEqual(['Plan: Grow'])
  })
  it('paid past a trial that still runs: "AutoPay not running"', () => {
    expect(headline({ ...grace, trialEndsAt: '2026-12-19T06:00:00Z', plans: { ...grace.plans!, plan: 'PRO' } }, NOW)).toBe('Free trial (Pro) · AutoPay not running')
  })
})
