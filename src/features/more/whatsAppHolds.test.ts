import { expect, it } from 'vitest'
import { ApiError } from '../../api/errors'
import { releasedText, releaseError } from './WhatsAppHolds'

it('says what a release did, and when nothing was waiting any more', () => {
  expect(releasedText('Shine Salon', 1)).toEqual({ tone: 'good', text: 'Shine Salon: 1 thank-you goes now.' })
  expect(releasedText('Shine Salon', 61).text).toBe('Shine Salon: 61 thank-yous go now.')
  expect(releasedText('Shine Salon', 0)).toEqual({ tone: 'warn', text: 'Shine Salon: hold ended. No thank-yous were waiting.' })
})

it("says the backend's SUPER_ADMIN_ONLY refusal plainly", () => {
  expect(releaseError(new ApiError(403, { code: 'SUPER_ADMIN_ONLY', message: 'Only a super admin can do this.' }))).toBe('Only a super admin can release a salon. Ask one to do it.')
})
