import { expect, it } from 'vitest'
import { ApiError } from '../../api/errors'
import { refusal } from './LevelSection'

it("says the backend's SUPER_ADMIN_ONLY refusal plainly, with what to do, and keeps other refusals' own words", () => {
  const refused = new ApiError(403, { code: 'SUPER_ADMIN_ONLY', message: 'Only a super admin can do this.' })
  expect(refusal(refused)).toBe('Only a super admin can set a brand level or link branches. Ask one to do it.')
  expect(refusal(new ApiError(409, { code: 'BRAND_NOT_LINKED', message: 'x' }))).toBe('A brand level needs its brand: link the brand first, or set another level.')
})
