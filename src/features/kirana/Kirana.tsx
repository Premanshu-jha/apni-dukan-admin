import { Link } from 'react-router'
import { useAdmin } from '../../app/guards'
import { Page } from '../../components/ui'
import { kiranaOn } from '../../lib/config'
import { useKiranaWaiting } from '../../api/kirana'
import { Pill } from '../../components/ui'
import { badgeText, kiranaScreensFor, waitingOn } from './menu'

/** /kirana: the kirana screens this person may open (a field agent: open orders and UPI IDs; a super admin: all). */
export function Kirana() {
  const me = useAdmin()
  const screens = kiranaScreensFor(kiranaOn, me.adminRole, me.designation)
  const waiting = useKiranaWaiting(screens.length > 0)
  return (
    <Page title="Kirana" back="/more">
      <nav aria-label="Kirana screens" className="flex flex-col gap-2">
        {screens.map((s) => (
          <Link
            key={s.to}
            to={s.to}
            className="flex min-h-14 items-center justify-between gap-3 rounded-xl border border-line bg-surface px-4 py-2 hover:bg-raised"
          >
            <span className="flex min-w-0 flex-col">
              <span className="font-semibold [overflow-wrap:anywhere]">
                <span aria-hidden className="mr-1.5">
                  {s.icon}
                </span>
                <span>{s.label}</span>
              </span>
              <span className="text-sm text-muted [overflow-wrap:anywhere]">{s.about}</span>
            </span>
            <span className="flex shrink-0 items-center gap-2">
              {(waitingOn(s.to, waiting.data) ?? 0) > 0 && (
                <Pill tone="bad">
                  {badgeText(waitingOn(s.to, waiting.data)!)}
                  <span className="sr-only"> waiting</span>
                </Pill>
              )}
              <span aria-hidden>›</span>
            </span>
          </Link>
        ))}
      </nav>
    </Page>
  )
}
