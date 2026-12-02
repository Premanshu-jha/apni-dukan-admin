import { describe, expect, it } from 'vitest'
import { ApiError } from '../../api/errors'
import type { CatalogueItem } from '../../api/types'
import { catalogueEdit, formOf } from './Catalogue'
import { refuseReasonProblem, validUntilProblem } from './Fssai'
import { importFileProblem } from './Import'
import { KIRANA_SCREENS, badgeText, canCancelOrders, kiranaScreensFor, mayOpenKirana, waitingOn, waitingTotal } from './menu'
import { cancelReasonProblem, closedMeanwhile } from './OpenOrders'
import { settleNoteProblem } from './FailedRefunds'
import { mayRetry, retryNote, sentAgain } from './Payouts'

describe('what More shows for kirana (kiranaScreensFor)', () => {
  it('shows nothing while the kirana switch is off, whoever is signed in', () => {
    expect(kiranaScreensFor(false, 'SUPER_ADMIN', null)).toEqual([])
    expect(kiranaScreensFor(false, 'ADMIN', 'FIELD_AGENT')).toEqual([])
  })
  it('gives a super admin every screen', () => {
    expect(kiranaScreensFor(true, 'SUPER_ADMIN', null)).toEqual(KIRANA_SCREENS)
  })
  it('gives a field agent only the field team’s screens: open orders and UPI IDs', () => {
    expect(kiranaScreensFor(true, 'ADMIN', 'FIELD_AGENT').map((s) => s.to)).toEqual(['/kirana/orders', '/kirana/upi'])
    // An older backend sends no designation: an ADMIN is a field agent
    expect(kiranaScreensFor(true, 'ADMIN', undefined).map((s) => s.to)).toEqual(['/kirana/orders', '/kirana/upi'])
  })
  it('gives a support person and someone off the team nothing', () => {
    expect(kiranaScreensFor(true, 'ADMIN', 'SUPPORT')).toEqual([])
    expect(kiranaScreensFor(true, 'NONE', null)).toEqual([])
    // An ADMIN with no designation: TeamRole.NONE for the backend (it would answer 403), so nothing is offered
    expect(kiranaScreensFor(true, 'ADMIN', null)).toEqual([])
  })
  it('counts what waits per screen, and in all for More', () => {
    const w = { openOrders: 2, upiChecks: 1, fssaiToCheck: null, failedRefunds: null, failedPayouts: null }
    expect(waitingOn('/kirana/orders', w)).toBe(2)
    expect(waitingOn('/kirana/catalogue', w)).toBeNull()
    expect(waitingTotal(kiranaScreensFor(true, 'ADMIN', 'FIELD_AGENT'), w)).toBe(3)
    expect(badgeText(120)).toBe('99+')
  })
  it('lets in only those addresses', () => {
    expect(mayOpenKirana('/kirana', true, 'ADMIN', 'FIELD_AGENT')).toBe(true)
    expect(mayOpenKirana('/kirana/orders', true, 'ADMIN', 'FIELD_AGENT')).toBe(true)
    expect(mayOpenKirana('/kirana/payouts', true, 'ADMIN', 'FIELD_AGENT')).toBe(false)
    expect(mayOpenKirana('/kirana', true, 'ADMIN', 'SUPPORT')).toBe(false)
    expect(mayOpenKirana('/kirana/payouts/', true, 'SUPER_ADMIN', null)).toBe(true)
    expect(mayOpenKirana('/kirana', false, 'SUPER_ADMIN', null)).toBe(false)
  })
  it('lets only a super admin cancel an order', () => {
    expect(canCancelOrders('SUPER_ADMIN')).toBe(true)
    expect(canCancelOrders('ADMIN')).toBe(false)
  })
})

describe('the import file is checked before it is sent', () => {
  it('refuses more than 2 MB and an empty file', () => {
    expect(importFileProblem({ size: 2 * 1024 * 1024 })).toBeNull()
    expect(importFileProblem({ size: 2 * 1024 * 1024 + 1 })).toMatch(/at most 2 MB/)
    expect(importFileProblem({ size: 0 })).toMatch(/empty/)
  })
})

describe('a catalogue edit', () => {
  const item: CatalogueItem = {
    id: 'c1', name: 'Tata Salt', brand: 'Tata', size: '1 kg', unit: 'PIECE', mrpPaise: 2800, category: null, pack: null,
    codes: ['8901058000017'], version: 3, updatedAt: '2026-12-01T05:00:00Z', trusted: null, photoFileId: null, photoUrl: null,
  }
  it('sends only what changed, with the version; empty clears brand, size or category', () => {
    const out = catalogueEdit(item, { ...formOf(item), name: '  Tata Salt Lite ', brand: '', mrp: '30.5' })
    expect(out).toEqual({ body: { version: 3, name: 'Tata Salt Lite', brand: '', mrpPaise: 3050 }, changed: true })
    expect(catalogueEdit(item, formOf(item))).toEqual({ body: { version: 3 }, changed: false })
  })
  it('checks the backend’s rules on each field first', () => {
    const out = catalogueEdit(item, { name: 'x', brand: 'b'.repeat(61), size: '!', mrp: '', category: 'c'.repeat(41) })
    expect('errors' in out && out.errors).toEqual({
      name: 'Use 2 to 100 letters',
      brand: 'At most 60 letters',
      size: 'Use at least 2 letters or digits, or leave it empty',
      mrp: 'The MRP can be changed, not removed',
      category: 'At most 40 letters',
    })
    expect(catalogueEdit(item, { ...formOf(item), mrp: '0' })).toEqual({ errors: { mrp: 'The MRP must be more than ₹0' } })
    expect(catalogueEdit(item, { ...formOf(item), mrp: '100000.01' })).toEqual({ errors: { mrp: 'The MRP can be at most ₹1,00,000' } })
    expect(catalogueEdit(item, { ...formOf(item), mrp: '12.345' })).toEqual({ errors: { mrp: 'Type the MRP in rupees, like 45 or 45.50' } })
  })
})

describe('decisions’ checks', () => {
  it('an FSSAI approval needs a valid-until day, not past', () => {
    expect(validUntilProblem('', '2026-12-02')).toMatch(/Enter the date/)
    expect(validUntilProblem('2026-12-01', '2026-12-02')).toMatch(/past/)
    expect(validUntilProblem('2026-12-02', '2026-12-02')).toBeNull()
  })
  it('a refusal and a cancel need a reason', () => {
    expect(refuseReasonProblem(' ')).toMatch(/Say why/)
    expect(refuseReasonProblem('Blurred photo')).toBeNull()
    expect(cancelReasonProblem('')).toMatch(/Say why/)
    expect(cancelReasonProblem('a'.repeat(201))).toMatch(/200/)
    expect(cancelReasonProblem('Shop closed for a wedding')).toBeNull()
  })
  it('a cancel refused because the order closed meanwhile says how it closed', () => {
    const e = new ApiError(409, { code: 'WRONG_STATUS', message: 'x', details: { status: 'DELIVERED' } })
    expect(closedMeanwhile(e)).toMatch(/it was delivered meanwhile/)
    expect(closedMeanwhile(new ApiError(400, { code: 'VALIDATION_FAILED' }))).toBeNull()
  })
  it('Retry is offered on a failed or reversed payout not sent again yet', () => {
    expect(mayRetry({ status: 'FAILED', sentAgain: false })).toBe(true)
    expect(mayRetry({ status: 'REVERSED', sentAgain: false })).toBe(true)
    expect(mayRetry({ status: 'FAILED', sentAgain: true })).toBe(false)
    expect(sentAgain({ sentAgain: true })).toBe(true)
    expect(mayRetry({ status: 'PROCESSED', sentAgain: false })).toBe(false)
  })
  it('before Retry, says where the money would go, and warns when it is the same UPI ID that failed', () => {
    expect(retryNote({ upiId: 'a@ybl', currentUpiId: 'a@ybl', upiRecheck: false })).toMatchObject({ tone: 'warn', text: /Still the same UPI ID/ })
    expect(retryNote({ upiId: 'a@ybl', currentUpiId: 'b@ybl', upiRecheck: true }).text).toMatch(/b@ybl, once the field team checks it/)
    expect(retryNote({ upiId: 'a@ybl', currentUpiId: 'b@ybl', upiRecheck: false }).text).toBe('Would go to b@ybl.')
    expect(retryNote({ upiId: 'a@ybl', currentUpiId: null, upiRecheck: false }).tone).toBe('warn')
  })
  it('a cancel answered "cancelled" (an earlier tap of yours whose answer was lost) is not "nothing was cancelled"', () => {
    const e = new ApiError(409, { code: 'WRONG_STATUS', message: 'x', details: { status: 'CANCELLED' } })
    expect(closedMeanwhile(e)).toMatch(/cancelled already \(by an earlier tap of yours or by someone else\)/)
  })
  it('settling a refund needs how it was paid back', () => {
    expect(settleNoteProblem(' ')).toMatch(/how it was paid back/)
    expect(settleNoteProblem('x'.repeat(301))).toMatch(/300/)
    expect(settleNoteProblem('Paid by UPI')).toBeNull()
  })
})
