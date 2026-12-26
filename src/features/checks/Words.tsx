import { useState } from 'react'
import { adminApi, useCheckCounts, usePageWords } from '../../api/admin'
import type { TeamWords } from '../../api/types'
import { Button, Card, EmptyState } from '../../components/ui'
import { dateTimeIst, howLong } from '../../lib/time'
import { ActSheet, Reasons } from './ActSheet'
import { Loaded, More, SalonLink, useOutcome } from './common'
import { WHY_PERSON, WORDS_REFUSALS } from './words'

/** Owners' own words for their page that a person must decide on. */
export function Words() {
  const list = usePageWords()
  const counts = useCheckCounts()
  const [asking, setAsking] = useState<{ item: TeamWords; yes: boolean } | null>(null)
  const outcome = useOutcome(() => setAsking(null))
  return (
    <>
      {outcome.bar}
      <Loaded query={list}>
        {(items) =>
          items.length === 0 ? (
            <EmptyState title="Nothing to decide" body="No owner's words are waiting for us." />
          ) : (
            <>
              <More shown={items.length} total={counts.data?.words} />
              <ul aria-label="Owners' words" className="flex flex-col gap-2">
                {items.map((w) => (
                  <li key={w.id}>
                    <Card className="flex flex-col gap-2 text-sm">
                      <SalonLink shopId={w.shopId} name={w.salonName} code={w.shopCode} />
                      <p className="text-muted">
                        Waiting since {dateTimeIst(w.since)} ({howLong(w.since)})
                      </p>
                      <p className="font-semibold">{WHY_PERSON[w.why] ?? w.why}</p>
                      <p className="rounded-xl bg-raised p-3 text-base [overflow-wrap:anywhere]">{w.words}</p>
                      <div className="flex flex-wrap gap-2">
                        <Button variant="secondary" className="text-sm" aria-label={`Show them: ${w.salonName}`} onClick={() => setAsking({ item: w, yes: true })}>
                          Show them
                        </Button>
                        <Button variant="danger" className="text-sm" aria-label={`Don't show: ${w.salonName}`} onClick={() => setAsking({ item: w, yes: false })}>
                          Don't show
                        </Button>
                      </div>
                    </Card>
                  </li>
                ))}
              </ul>
            </>
          )
        }
      </Loaded>
      {asking && <WordsSheet {...asking} onClose={() => setAsking(null)} onDone={outcome.done} onOver={outcome.over} />}
    </>
  )
}

function WordsSheet({ item, yes, onClose, onDone, onOver }: { item: TeamWords; yes: boolean; onClose: () => void; onDone: (text: string) => void; onOver: () => void }) {
  const [reason, setReason] = useState<string | null>(null)
  return (
    <ActSheet
      title={yes ? 'Show these words?' : "Don't show these words?"}
      yes={yes ? 'Yes, show them' : 'Refuse them'}
      danger={!yes}
      disabled={!yes && !reason}
      onClose={onClose}
      onOver={onOver}
      run={async () => {
        if (yes) await adminApi.pageWordsYes(item.id)
        else await adminApi.pageWordsNo(item.id, reason!)
        onDone(`${item.salonName}: ${yes ? 'the words show from now on.' : 'the words are refused.'} The owner is told.`)
      }}
    >
      <p className="text-sm text-muted [overflow-wrap:anywhere]">
        {item.salonName}: "{item.words}"
      </p>
      {!yes && <Reasons legend="Why? The owner is told." options={WORDS_REFUSALS} value={reason} onChange={setReason} />}
    </ActSheet>
  )
}
