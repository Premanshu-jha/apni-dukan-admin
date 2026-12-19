import { describe, expect, it } from 'vitest'
import { arrivedInstant, arrivedProblem, clzNumber, emailProblem, mobileOf, nameAndAddress } from './NewFromEmail'

describe('New ticket by hand: the checks before sending (as TicketService.fromEmail checks them)', () => {
  it('takes one address, in any case and with spaces around it', () => {
    for (const ok of ['vikram@gmail.com', '  Vikram.S@Gmail.com ', 'a+tag@mail.example.co.in']) expect(emailProblem(ok)).toBeUndefined()
  })

  it('refuses anything that is not one address', () => {
    expect(emailProblem('')).toBe('Type their email address.')
    for (const bad of ['vikram', '@gmail.com', 'vikram@', 'a@b', 'a@.com', 'a@b.', 'two@@gmail.com', 'Vikram <v@gmail.com>', 'v@gmail.com, w@gmail.com', 'v @gmail.com', '"v"@gmail.com', 'विक्रम@gmail.com', `${'x'.repeat(250)}@g.co`]) {
      expect(emailProblem(bad), bad).toBe('Type only the address, like name@gmail.com (not their name or two addresses).')
    }
  })

  it('reads an Indian mobile however it is typed, and nothing else', () => {
    expect(mobileOf('98765 43210')).toBe('9876543210')
    expect(mobileOf('+91 98765-43210')).toBe('9876543210')
    expect(mobileOf('098765 43210')).toBe('9876543210')
    for (const bad of ['12345', '5876543210', '+1 415 555 0100', '98765 4321', '']) expect(mobileOf(bad), bad).toBeNull()
  })

  it('reads "When it came in" as India time, and refuses it when missing, in the future or over 7 days back', () => {
    expect(arrivedInstant('2026-12-11T10:00')?.toISOString()).toBe('2026-12-11T04:30:00.000Z')
    expect(arrivedInstant('11/12/2026 10:00')).toBeNull()
    const now = Date.parse('2026-12-11T06:30:00Z')   // 12:00 in India
    expect(arrivedProblem('2026-12-11T12:00', now)).toBeUndefined()
    expect(arrivedProblem('2026-12-11T12:05', now)).toBeUndefined()   // a clock a little fast
    expect(arrivedProblem('2026-12-04T12:00', now)).toBeUndefined()   // exactly 7 days
    expect(arrivedProblem('', now)).toBe('Type when it came in: the date and time of the call, letter or email.')
    expect(arrivedProblem('2026-12-11T12:06', now)).toBe("That's in the future: type when it came in.")
    expect(arrivedProblem('2026-12-04T11:59', now)).toBe("That's more than 7 days ago: answer them directly instead.")
  })

  it('finds the ticket number an email names, however it is written, and nothing in other words', () => {
    expect(clzNumber('Re: [CLZ-1042] Refund', '')).toBe('CLZ-1042')
    expect(clzNumber('', 'about clz 1042 please')).toBe('CLZ-1042')
    expect(clzNumber('CLZ-0042', '')).toBe('CLZ-42')
    expect(clzNumber('Fwd: CLZ1042', '')).toBe('CLZ-1042')
    for (const none of ['xclz-1042', 'CLZ-', 'Ticket 1042', 'CLZ-1234567890']) expect(clzNumber(none), none).toBeNull()
  })
})

it('splits a sender copied from an inbox into name and address', () => {
  expect(nameAndAddress('Asha Rao <asha@gmail.com>')).toEqual({ name: 'Asha Rao', email: 'asha@gmail.com' })
  expect(nameAndAddress(' "लक्ष्मी, राव" <l.rao@gmail.com> ')).toEqual({ name: 'लक्ष्मी, राव', email: 'l.rao@gmail.com' })
  expect(nameAndAddress('<asha@gmail.com>')).toEqual({ name: '', email: 'asha@gmail.com' })
  expect(nameAndAddress('asha@gmail.com')).toBeNull()
  expect(nameAndAddress('Asha <asha@gmail.com>, Ravi <ravi@gmail.com>')).toBeNull()
})
