import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { useAdmin } from '../../app/guards'
import { ProcedureLink } from '../../components/Photo'
import { JumpTo } from '../../components/JumpTo'
import { Card, Page } from '../../components/ui'
import { isSuperAdmin } from '../../lib/roles'
import { JOBS, type Job } from './jobs'

/** /your-day: one person's morning and evening, written by our support desk; each step opens its screen. */
export function YourDay() {
  const superAdmin = isSuperAdmin(useAdmin().adminRole)
  const jobs = JOBS.filter((j) => superAdmin || !j.superAdmin)
  return (
    <Page title="Your day" back={superAdmin ? '/' : '/tickets'}>
      <p className="text-sm text-muted">Twice a day is enough, when both are done every day. People are told that we answer from 10 AM to 7 PM.</p>

      <nav aria-label="How to do it, further down" className="flex flex-col text-sm">
        <p className="text-muted">Step by step, with what to say:</p>
        {jobs.map((j) => (
          <JumpTo key={j.id} to={j.id}>
            {j.title}
          </JumpTo>
        ))}
      </nav>

      <Part title="Morning, 10:00, about 30 minutes, calls first">
        <Step name="Salons to call" to={superAdmin ? '/' : '/tickets'}>
          Bookings that reached no salon phone are at the very top of your start page. Call those first.
        </Step>
        {superAdmin && (
          <Step name="What is due" to="/">
            On the start page. Work down from the top: nude or faked photos first, then the soonest. Red means late.
          </Step>
        )}
        <Step name="Photos" to="/salon-checks">
          The top one first. Red means late.
        </Step>
        <Step name="Tickets" to="/tickets">
          Open <Go to="/tickets?view=OVERDUE">Overdue</Go>, <Go to="/tickets?view=DUE_SOON">Due soon</Go>, <Go to="/tickets?view=TO_TELL">Tell them yourself</Go> and <Go to="/tickets/callbacks">Call-backs</Go>. Then the main list, from the bottom: the oldest are there.
        </Step>
        <Step name="Tell me when one opens" to="/tickets/tell-me">
          Mondays and Thursdays: answer those that say &quot;Wants our answer&quot;, all with the same text. A salon opened near one of them? Tell them within 2 days, always with Send &amp; resolve.
        </Step>
        <Step name="Support Gmail and WhatsApp">
          Anything without a CLZ number gets one: <Go to="/tickets/new-from-email">New ticket by hand</Go>.
        </Step>
        <Step name="Numbers" to="/salon-checks/numbers">
          Call each landline now, while salons are open. Nobody picks up? Leave it and try at 4 PM. Don't tap "It isn't".
        </Step>
        <Step name={superAdmin ? 'Women staff, Words, Price group' : 'Women staff, Words'} to="/salon-checks/women">
          Nothing older than yesterday stays. Next: <Go to="/salon-checks/words">Words</Go>
          {superAdmin && (
            <>
              {' '}
              and <Go to="/salon-checks/groups">Price group</Go>
            </>
          )}
          .
        </Step>
        {superAdmin && (
          <Step name="New salons" to="/shops?type=SALON&group=FIRST_VISIT">
            Look at the prices, then approve. Then book it once for tomorrow from your own customer app, ask the owner on the phone "Did it ring?", and cancel. A phone that is silent or switched off is on no list. On the salon's page, "Asked near here" lists who waits for a salon there: write to them once you could book it.
          </Step>
        )}
        {superAdmin && (
          <Step name="Mondays also: trials that end soon" to="/analytics?s=subscriptions#trials-ending">
            Nobody new came to a salon? Call the owner, then decide about 30 more free days on its page. Not in this list: salons with AutoPay, which are charged.
          </Step>
        )}
        <Step name="Mondays also: Paid more" to="/salon-checks/prices">
          {superAdmin ? (
            <>
              And payments: <Go to="/payments/refunds">Refunds</Go>, <Go to="/payments/by-hand">By hand</Go>. A payment to give back doesn't wait for Monday: do it the same working day.
            </>
          ) : (
            'Ask the owner, then mark it as asked.'
          )}
        </Step>
      </Part>

      <Part title="Evening, 9:00, about 10 minutes">
        <Step name="Salons to call" to={superAdmin ? '/' : '/tickets'}>
          Any for tomorrow morning? Call now, not at 8. Nobody picks up? Leave it: it rings again an hour before the visit.
        </Step>
        {superAdmin && (
          <Step name="What is due" to="/">
            On the start page: no photo red, and none under 12 hours left.
          </Step>
        )}
        <Step name="Photos again" to="/salon-checks">
          Nothing red, nothing under 12 hours left.
        </Step>
        <Step name="Every new message" to="/tickets">
          Answer it, or write "We're looking at it, you hear from us tomorrow."
        </Step>
        <Step name="Tell them yourself" to="/tickets?view=TO_TELL">
          Anything due before 10 tomorrow: do it now.
        </Step>
        <Step name="Support Gmail, a last look">Any photo of somebody nude, faked, or a child? Then the box below.</Step>
        <Step name="Your phone">Charged, with the sound on.</Step>
      </Part>

      <Card className="flex flex-col gap-2 text-sm">
        <h2 className="font-semibold">Sundays</h2>
        <p>Only Photos, Tell them yourself, Gmail and any booking that reached no salon phone. The rest is promised for working days, except the 7 days of a ticket.</p>
      </Card>

      <section aria-labelledby="wake" className="flex flex-col gap-3 rounded-2xl border-2 border-bad bg-bad/10 p-4 text-sm">
        <h2 id="wake" className="text-base font-semibold text-bad">
          What may wake you
        </h2>
        <p>
          <strong>A nude or faked photo, told in the app.</strong> Usually it is hidden already. <Go to="/salon-checks">Decide</Go> within 2 hours. It rings again and again, at night too, until you decide.
        </p>
        <p>
          <strong>Someone under 18 in a photo.</strong> By day it rings again and again until you decide. Between 10 PM and 8 AM it rings once, and again at 8:00. It is usually hidden already, and we have one working day.
        </p>
        <p>
          <strong>The same by email, phone or chat.</strong> Customers still see it. <Go to="/salon-checks">Find the salon</Go>, open its page, and under the photo tap "Somebody told us: take it down", then what they said. Then decide.
        </p>
        <p>
          <strong>It may show a child in a sexual way.</strong> Don't open it and don't send it to anybody. Lock it, then follow the written procedure:
        </p>
        {/* As high as a finger, without a gap around it */}
        <ProcedureLink className="-my-3 self-start" />
        <p>
          <strong>A booking that reached no salon phone.</strong> It rings from 8 AM to 10 PM, for a visit early in the morning an hour before it, and once more an hour before every visit that is still on the list. Call the salon at once.
        </p>
        <p>
          <strong>A security alert.</strong>
        </p>
        <p>Everything else waits until 10:00, also when it rings.</p>
      </section>

      <Part title="Once, before we open">
        <Step name="Notifications" to="/more">
          Turn them on, on your phone, and send yourself a test chat. Signing out turns them off.
        </Step>
        <Step name="Your own email">It must be verified: the emails about photos go there.</Step>
        <Step name="A loud sound in Gmail">For every subject with "reached no phone", "don't reach salons" or "nude or faked", allowed at night. The support inbox too, if you can.</Step>
        <Step name="A second person">Somebody you trust, with their own sign-in and notifications on, for the hours when nobody can reach you.</Step>
        <Step name="A helper going on leave" to="/tickets">
          Marks themselves away first. Otherwise their tickets ring nobody.
        </Step>
      </Part>

      {jobs.map((j) => (
        <HowTo key={j.id} job={j} />
      ))}
    </Page>
  )
}

/** One job, step by step: its words are in jobs.ts. */
function HowTo({ job }: { job: Job }) {
  return (
    <section aria-labelledby={job.id}>
      <Card className="flex flex-col gap-3 text-sm [overflow-wrap:anywhere]">
        <h2 id={job.id} className="scroll-mt-20 text-base font-semibold outline-none focus-visible:ring-2 focus-visible:ring-brand">
          {job.title}
        </h2>
        {job.lines.map((line) => (
          <p key={line}>{line.split('**').map((part, i) => (i % 2 === 1 ? <strong key={part}>{part}</strong> : part))}</p>
        ))}
      </Card>
    </section>
  )
}

function Go({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="font-semibold text-link underline">
      {children}
    </Link>
  )
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card className="flex flex-col gap-3 text-sm">
      <h2 className="text-base font-semibold">{title}</h2>
      <ol className="flex list-decimal flex-col gap-3 pl-5">{children}</ol>
    </Card>
  )
}

function Step({ name, to, children }: { name: string; to?: string; children: ReactNode }) {
  return (
    <li>
      <p className="font-semibold">{to ? <Go to={to}>{name}</Go> : name}</p>
      <p>{children}</p>
    </li>
  )
}
