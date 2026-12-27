import { useState } from 'react'
import { usePriceGroup } from '../../api/admin'
import type { CountedService, TeamPriceGroup } from '../../api/types'
import { Card } from '../../components/ui'
import { rupees } from '../../lib/salon'
import { dateTimeIst } from '../../lib/time'
import { Capped, Loaded, useOutcome } from './common'
import { AskPriceSheet, GroupFacts } from './GroupFacts'
import { groupWords } from './words'

const HISTORY = { FIRST: 'First worked out', FOLLOWED: 'Followed the prices', MOVED: 'Moved after 30 days', CORRECTED: 'Changed by our team' }
const ANSWER = { YES: 'The owner said yes', NO: 'The owner said no', REPLACED: 'Replaced by a newer question', OVER: 'The price changed without an answer' }

/** A salon's price group on its business page (super admins): read only, except asking the owner about a price. */
export function PriceGroupSection({ shopId }: { shopId: string }) {
  const group = usePriceGroup(shopId)
  const [asking, setAsking] = useState<CountedService | null>(null)
  const outcome = useOutcome(() => setAsking(null))
  return (
    <section aria-labelledby="price-group" className="flex flex-col gap-2">
      <h2 id="price-group" className="font-semibold">
        Price group
      </h2>
      {outcome.bar}
      <Loaded query={group}>
        {(data) => (
          <Card className="flex flex-col gap-3 text-sm">
            <p className="text-muted">Worked out from the salon's own list prices. The owner never chooses it.</p>
            <GroupFacts view={data.priceGroup} onAsk={setAsking} />
            <Past data={data} />
          </Card>
        )}
      </Loaded>
      {asking && group.data && (
        <AskPriceSheet shopId={shopId} salonName={group.data.salonName} service={asking} onClose={() => setAsking(null)} onDone={outcome.done} onOver={outcome.over} />
      )}
    </section>
  )
}

function Past({ data }: { data: TeamPriceGroup }) {
  return (
    <>
      {data.suggestions.length > 0 && (
        <div>
          <p className="font-medium">Prices we asked about</p>
          <ul aria-label="Prices we asked about" className="flex flex-col gap-1">
            {data.suggestions.map((s) => (
              <li key={s.id} className="[overflow-wrap:anywhere]">
                {s.serviceName} {rupees(s.oldPaise, false)} → {rupees(s.suggestedPaise, false)}
                <span className="text-muted">
                  {' '}
                  · {s.byName ?? 'somebody who left'}, {dateTimeIst(s.at)} · {s.answer ? ANSWER[s.answer] : 'Waiting for the owner'}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {data.history.length > 0 && (
        <div>
          <p className="font-medium">What happened to the group</p>
          <ul aria-label="Price group history" className="flex flex-col gap-1">
            {data.history.map((h, i) => (
              <li key={`${h.at}-${i}`} className="[overflow-wrap:anywhere]">
                {HISTORY[h.kind] ?? h.kind}: {groupWords(h.from)} → {groupWords(h.to)}
                <span className="text-muted">
                  {' '}
                  · {dateTimeIst(h.at)}
                  {h.byName ? ` · ${h.byName}` : ''}
                  {h.reason ? ` · ${h.reason}` : ''}
                </span>
              </li>
            ))}
          </ul>
          <Capped shown={data.history.length} which="latest 50" after="Older ones aren't listed." />
        </div>
      )}
    </>
  )
}
