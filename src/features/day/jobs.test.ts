import page from '../../../public/procedure.html?raw'
import { JOBS } from './jobs'

const all = JOBS.flatMap((j) => j.lines).join(' ')

it('tells the customer to cancel now, and what to do when it counted all the same', () => {
  expect(all).toContain("Please cancel it in the app now, while we talk: then it doesn't count against you.")
  expect(all).toContain('Take it off under Strikes.')
  expect(all).not.toContain("This won't count against you")
})

it('no step ends at a person who is reading it', () => {
  expect(all).not.toMatch(/ask a developer|tell Premanshu/i)
})

it('nothing of it is on the public page: no free days, no words for the phone, no service names', () => {
  for (const secret of ['free days', 'AutoPay', 'Razorpay', 'Railway', 'Firebase', 'Claude and', 'Play Console', 'Hello, this is', 'Nobody answers', 'Good news', '5 km']) {
    expect(page, secret).not.toContain(secret)
  }
  for (const line of JOBS.flatMap((j) => j.lines)) expect(page).not.toContain(line.replaceAll('**', ''))
  // What somebody needs who can't sign in is there
  expect(page).toContain("You can't sign in, and your phone says")
})
