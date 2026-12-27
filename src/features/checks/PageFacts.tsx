import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useLocation } from 'react-router'
import { adminApi, keys, useSalonPage } from '../../api/admin'
import type { TeamPage } from '../../api/types'
import { Banner, Button, Card, Pill, TextArea } from '../../components/ui'
import { STATUS_LABELS, STATUS_TONES } from '../../lib/labels'
import { dateOnly } from '../../lib/time'
import { ActSheet } from './ActSheet'
import { Loaded, useOutcome } from './common'
import { GOOD_TO_KNOW, READY_LINES, reasonText, WOMEN_STATE } from './words'

const CHANGED_TEXT =
  "Nothing was done now: the number isn't the one you saw any more. The owner chose another, or it is already off (by a colleague, or by your try before). Check the number below before you decide again."

const LANDMARK_CHANGED_TEXT = "Nothing was done now: the landmark isn't the one you saw any more. The owner changed it, or it is already off. Look at it below before you decide again."

type Asker = { number: string; role: 'OWNER' | 'HELPER' | 'BARBER' }

/** A salon's number for customers and the texts of its page, read by support and super admins. */
export function PageFacts({ shopId, showStatus }: { shopId: string; showStatus: boolean }) {
  const page = useSalonPage(shopId)
  // Come here from a ticket: who wrote it, as the server said
  const asker = (useLocation().state as { asker?: Asker } | null)?.asker
  const qc = useQueryClient()
  const [asking, setAsking] = useState<string | null>(null)
  // Kept here, so it survives the sheet closing on "the number changed"
  const [note, setNote] = useState('')
  const [changed, setChanged] = useState<string | null>(null)
  const [landmark, setLandmark] = useState<string | null>(null)
  const [landmarkNote, setLandmarkNote] = useState('')
  const outcome = useOutcome(() => {
    setAsking(null)
    setLandmark(null)
  })
  const meanwhile = (text: string) => {
    setAsking(null)
    setLandmark(null)
    setChanged(text)
    void qc.invalidateQueries({ queryKey: keys.salonChecks })
  }
  return (
    <>
      {outcome.bar}
      {changed && <Banner tone="warn">{changed}</Banner>}
      <Loaded query={page}>
        {(p) => (
          <>
            <NumberCard
              page={p}
              showStatus={showStatus}
              asker={asker}
              onTakeOff={(number) => {
                setChanged(null)
                setAsking(number)
              }}
            />
            <Texts
              page={p}
              onLandmarkOff={(words) => {
                setChanged(null)
                setLandmark(words)
              }}
            />
          </>
        )}
      </Loaded>
      {asking !== null && page.data && (
        <ActSheet
          title="Take this number off?"
          yes="Yes, take it off"
          danger
          disabled={!note.trim()}
          onClose={() => setAsking(null)}
          onOver={() => meanwhile(CHANGED_TEXT)}
          run={async () => {
            const after = await adminApi.takeNumberOff(shopId, asking, note.trim())
            qc.setQueryData(keys.salonPage(shopId, 'page'), after)
            setNote('')
            outcome.done(
              `${after.salonName}: the number is off and the owner is told. ${after.number.bookings === 'STOPPED' ? 'New online bookings have stopped.' : 'It still takes online bookings for now.'}`,
            )
          }}
        >
          <Banner tone="warn">
            <strong>New online bookings for {page.data.salonName} stop at once.</strong> Bookings already made stay. Customers see no number until the owner chooses one again.
          </Banner>
          <p className="text-sm text-muted [overflow-wrap:anywhere]">
            Only from the owner's own chat. A helper, staff or an email is not enough. Number: {asking}
            {page.data.number.waiting && page.data.number.waiting.number !== asking ? `. The one waiting (${page.data.number.waiting.number}) goes too` : ''}.
          </p>
          {asker && <p className="text-sm font-semibold">{asker.number} was written from the owner's own account.</p>}
          <TextArea id="take-off-note" label="Where did the owner write? (required, our team only)" hint="For example: Wrote to us, CLZ-1042" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        </ActSheet>
      )}
      {landmark !== null && page.data && (
        <ActSheet
          title='Take "How to find us" off?'
          yes="Yes, take it off"
          danger
          disabled={!landmarkNote.trim()}
          onClose={() => setLandmark(null)}
          onOver={() => meanwhile(LANDMARK_CHANGED_TEXT)}
          run={async () => {
            const after = await adminApi.takeLandmarkOff(shopId, landmark, landmarkNote.trim())
            qc.setQueryData(keys.salonPage(shopId, 'page'), after)
            setLandmarkNote('')
            outcome.done(`${after.salonName}: the landmark is off and the owner is told.`)
          }}
        >
          <p className="text-sm text-muted [overflow-wrap:anywhere]">"{landmark}" goes off the page. The owner is told and can write another; the same words can't come back.</p>
          <TextArea id="landmark-note" label="Why? (required, our team only)" maxLength={500} value={landmarkNote} onChange={(e) => setLandmarkNote(e.target.value)} />
        </ActSheet>
      )}
    </>
  )
}

function NumberCard({ page, showStatus, asker, onTakeOff }: { page: TeamPage; showStatus: boolean; asker?: Asker; onTakeOff: (number: string) => void }) {
  const n = page.number
  // The one our team sees: shown, else the one that waits
  const current = n.shown ?? n.waiting?.number ?? null
  return (
    <section aria-label="Number for customers">
      <Card className="flex flex-col gap-2 text-sm">
        <p className="flex flex-wrap items-center gap-2">
          <span className="font-semibold">Number for customers</span>
          {showStatus && <Pill tone={STATUS_TONES[page.status] ?? 'muted'}>{STATUS_LABELS[page.status] ?? page.status}</Pill>}
          <span className="text-muted">Code {page.shopCode}</span>
        </p>
        {n.shown ? (
          <p className="text-base [overflow-wrap:anywhere]">
            Customers see <a href={`tel:${n.shown}`} className="font-semibold text-link underline">{n.shown}</a>
          </p>
        ) : (
          <p className="text-base font-semibold">Customers see no number.</p>
        )}
        {n.shown && (
          <p className="text-muted">
            {!n.chosen ? 'From the older "Show my number": the owner hasn\'t chosen one for everybody yet.' : n.sameAsSignIn ? 'The number the owner signs in with.' : n.landline ? 'A landline.' : 'Another mobile number the owner chose.'}
          </p>
        )}
        {n.waiting && (
          <p className="[overflow-wrap:anywhere]">
            Waiting: {n.waiting.number} {n.waiting.landline ? '(a landline, waits for our call)' : '(waits for its code)'}
          </p>
        )}
        {n.takenBack && <p className="text-warn">Our team took the number off: the owner asked.</p>}
        <p className={n.bookings === 'STOPPED' ? 'font-semibold text-bad' : n.bookings === 'STOP_ON_A_DAY' ? 'font-semibold text-warn' : 'text-muted'}>
          {n.bookings === 'STOPPED'
            ? 'No new online bookings until customers see a number.'
            : n.bookings === 'STOP_ON_A_DAY' && n.stopsOn
              ? `New online bookings stop on ${dateOnly(n.stopsOn)} without a number.`
              : n.shown
              ? 'Fine for new online bookings, as far as the number goes.'
              : 'No number is needed for online bookings yet.'}
        </p>
        {current && asker && asker.role !== 'OWNER' && (
          <p className="font-semibold text-warn">{asker.number} is from {asker.role === 'HELPER' ? 'a helper' : 'somebody on the staff'}, not the owner: the number stays.</p>
        )}
        {current && (!asker || asker.role === 'OWNER') && (
          <Button variant="danger" className="self-start text-sm" onClick={() => onTakeOff(current)}>
            The owner asked: take the number off
          </Button>
        )}
      </Card>
    </section>
  )
}

function Texts({ page: p, onLandmarkOff }: { page: TeamPage; onLandmarkOff: (words: string) => void }) {
  const rows: Array<[string, string]> = [
    ['Their line', p.ownWords ?? (p.readyLine ? (READY_LINES[p.readyLine] ?? p.readyLine) : 'None')],
    ...(p.newWords
      ? ([[p.newWords.state === 'CHECKING' ? 'Waits for its check' : `Refused${p.newWords.reason ? `: ${reasonText(p.newWords.reason)}` : ''}`, p.newWords.words]] as Array<[string, string]>)
      : []),
    ['Known for', p.knownFor.join(', ') || 'Nothing chosen'],
    ['Good to know', p.goodToKnow.map((g) => GOOD_TO_KNOW[g] ?? g).join(', ') || 'Nothing ticked'],
    ['Women staff', WOMEN_STATE[p.womenStaff] ?? p.womenStaff],
    ['Landmark', p.landmark ?? 'None'],
  ]
  return (
    <section aria-label="What the page says">
      <Card className="flex flex-col gap-2 text-sm">
        <p className="font-semibold">What the page says</p>
        <dl className="flex flex-col gap-2">
          {rows.map(([name, value]) => (
            <div key={name}>
              <dt className="text-muted">{name}</dt>
              <dd className="[overflow-wrap:anywhere]">{value}</dd>
            </div>
          ))}
        </dl>
        {p.landmark && (
          <Button variant="danger" className="self-start text-sm" onClick={() => onLandmarkOff(p.landmark!)}>
            Take the landmark off
          </Button>
        )}
      </Card>
    </section>
  )
}
