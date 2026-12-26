import { expect, it } from 'vitest'
import { ApiError, explain } from '../../api/errors'
import type { ShopLevel, ShopPhoto } from '../../api/types'
import { refusal } from './BrandSection'
import { approveBlocked } from './photoChecks'

it("says the backend's SUPER_ADMIN_ONLY refusal plainly, with what to do, and words brand refusals without levels", () => {
  const refused = new ApiError(403, { code: 'SUPER_ADMIN_ONLY', message: 'Only a super admin can do this.' })
  expect(refusal(refused)).toBe('Only a super admin can link branches. Ask one to do it.')
  for (const code of ['BRAND_NOT_LINKED', 'BRAND_NEEDED']) expect(explain(new ApiError(409, { code, message: 'x' }))).not.toMatch(/level/i)
})

it('keeps Approve off while a brand is asked for and not linked, naming who can do what', () => {
  const asked: ShopLevel = { now: null, requested: 'CITY_BRAND', brandName: 'Looks', branchName: 'Yapral', brand: null }
  const none: ShopPhoto[] = []
  expect(approveBlocked(none, {}, asked, true)).toContain('link the brand below')
  expect(approveBlocked(none, {}, asked, false)).toContain('a super admin links the brand')
  expect(approveBlocked(none, {}, { ...asked, brand: { id: 'b', name: 'Looks', branches: 1 } }, true)).toBeNull()
  // A level of before the price groups that is no brand's never blocks
  expect(approveBlocked(none, {}, { ...asked, requested: 'PREMIUM' }, true)).toBeNull()
})
