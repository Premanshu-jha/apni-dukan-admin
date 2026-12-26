import { useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router'
import { isApiError } from '../../api/errors'
import { useAdmin } from '../../app/guards'
import { Button, Card, Page, Pill } from '../../components/ui'
import { kiranaOn } from '../../lib/config'
import { DESIGNATION_LABELS, ROLE_LABELS } from '../../lib/labels'
import { formatPhone } from '../../lib/phone'
import { handlesTickets } from '../../lib/roles'
import { NotificationsCard } from '../notifications/Notifications'
import { signOutHere } from '../auth/signOut'
import { useKiranaWaiting } from '../../api/kirana'
import { useCardChecks, useReportedCards, useSubscriptionsWaiting, useWhatsAppHolds } from '../../api/admin'
import { useChecksWaiting } from '../checks/SalonChecks'
import { cancelsStuckText } from '../shops/paymentTools'
import { WalkInWhatsAppStatus } from '../../components/WalkInWhatsAppStatus'
import { badgeText, kiranaScreensFor, waitingTotal } from '../kirana/menu'

/**
 * More: who is signed in, Kirana (while switched on, for the field team: see kiranaScreensFor), Leads, the Notifications switch, Payments' failing
 * refunds (super admins, with their count), Analytics,
 * Test mode and App releases (super admins), and Sign out.
 */
export function More() {
  const me = useAdmin()
  const qc = useQueryClient()
  const kirana = kiranaScreensFor(kiranaOn, me.adminRole, me.designation)
  const kiranaWaiting = waitingTotal(kirana, useKiranaWaiting(kirana.length > 0).data)
  // Salon plans' refunds that aren't going through (super admins): the backend's log points here
  const payments = useSubscriptionsWaiting(me.adminRole === 'SUPER_ADMIN').data
  const failingRefunds = payments?.failingRefunds ?? 0
  // AutoPay cancels Razorpay hasn't confirmed (backend #124): they may still charge
  const cancelsStuck = payments?.cancelsStuck ?? 0
  // Payment items only a person can finish (the By hand list, backend #155)
  const byHand = payments?.byHand ?? 0
  // Salons the WhatsApp safety brake holds (super admins); an older backend answers 404: no link
  const holds = useWhatsAppHolds(me.adminRole === 'SUPER_ADMIN')
  // Salons' cards to look at (support and super admins); an older backend answers 404: no link
  const cardsMine = handlesTickets(me.adminRole, me.designation)
  const reported = useReportedCards(cardsMine)
  const checks = useCardChecks(cardsMine)
  // "Salon checks" (the same people; an older backend answers 404: no link)
  const salonChecks = useChecksWaiting(cardsMine, me.adminRole === 'SUPER_ADMIN')
  const cardsWaiting = (reported.data?.total ?? 0) + (checks.data?.checks.length ?? 0)
  // "Salon checks" goes above the notification help while something waits, else with the other rows
  const checksRow = cardsMine && !(isApiError(salonChecks.counts.error) && salonChecks.counts.error.status === 404) && (
    <Link
      to="/salon-checks"
      className="flex min-h-12 items-center justify-between rounded-xl border border-line bg-surface px-4 font-semibold hover:bg-raised"
    >
      <span>Salon checks</span>
      <span className="flex items-center gap-2">
        {salonChecks.total !== undefined && salonChecks.total > 0 && <Pill tone="bad">{badgeText(salonChecks.total)} to decide</Pill>}
        <span aria-hidden>›</span>
      </span>
    </Link>
  )
  const checksWait = (salonChecks.total ?? 0) > 0
  return (
    <Page title="More">
      <Card className="flex flex-col gap-1">
        <p className="min-w-0 text-lg font-semibold [overflow-wrap:anywhere]">{me.name || 'No name yet'}</p>
        {me.phone && <p className="text-muted">+91 {formatPhone(me.phone)}</p>}
        <div>
          <Pill tone={me.adminRole === 'SUPER_ADMIN' ? 'brand' : 'muted'}>
            {me.designation ? `${ROLE_LABELS[me.adminRole]} · ${DESIGNATION_LABELS[me.designation]}` : ROLE_LABELS[me.adminRole]}
          </Pill>
        </div>
      </Card>
      {checksWait && checksRow}
      <NotificationsCard />
      <WalkInWhatsAppStatus />
      {kirana.length > 0 && (
        <Link
          to="/kirana"
          className="flex min-h-12 items-center justify-between rounded-xl border border-line bg-surface px-4 font-semibold hover:bg-raised"
        >
          <span>▦ Kirana</span>
          <span className="flex items-center gap-2">
            {kiranaWaiting > 0 && <Pill tone="bad">{badgeText(kiranaWaiting)} waiting</Pill>}
            <span aria-hidden>›</span>
          </span>
        </Link>
      )}
      {!checksWait && checksRow}
      {cardsMine && !(isApiError(reported.error) && reported.error.status === 404) && (
        <Link
          to="/salon-cards"
          className="flex min-h-12 items-center justify-between rounded-xl border border-line bg-surface px-4 font-semibold hover:bg-raised"
        >
          <span>Salon cards</span>
          <span className="flex items-center gap-2">
            {cardsWaiting > 0 && <Pill tone="bad">{badgeText(cardsWaiting)} to look at</Pill>}
            <span aria-hidden>›</span>
          </span>
        </Link>
      )}
      {me.adminRole === 'SUPER_ADMIN' && !holds.isError && (
        <Link
          to="/whatsapp/holds"
          className="flex min-h-12 items-center justify-between rounded-xl border border-line bg-surface px-4 font-semibold hover:bg-raised"
        >
          <span>WhatsApp thank-yous on hold</span>
          <span className="flex items-center gap-2">
            {holds.data && holds.data.length > 0 && <Pill tone="bad">{badgeText(holds.data.length)} on hold</Pill>}
            <span aria-hidden>›</span>
          </span>
        </Link>
      )}
      {me.adminRole === 'SUPER_ADMIN' && (
        <Link
          to="/leads"
          className="flex min-h-12 items-center justify-between rounded-xl border border-line bg-surface px-4 font-semibold hover:bg-raised"
        >
          <span>◎ Leads (salons on the map)</span>
          <span aria-hidden>›</span>
        </Link>
      )}
      {me.adminRole === 'SUPER_ADMIN' && (
        <Link
          to="/payments/refunds"
          className="flex min-h-12 items-center justify-between rounded-xl border border-line bg-surface px-4 font-semibold hover:bg-raised"
        >
          <span>₹ Payments: refunds failing</span>
          <span className="flex items-center gap-2">
            {failingRefunds > 0 && <Pill tone="bad">{badgeText(failingRefunds)} failing</Pill>}
            {cancelsStuck > 0 && <Pill tone="bad">{badgeText(cancelsStuck)} not cancelled</Pill>}
            {byHand > 0 && <Pill tone="bad">{badgeText(byHand)} by hand</Pill>}
            <span aria-hidden>›</span>
          </span>
        </Link>
      )}
      {me.adminRole === 'SUPER_ADMIN' && cancelsStuck > 0 && <p className="-mt-2 px-1 text-sm text-bad">{cancelsStuckText(cancelsStuck)}</p>}
      {me.adminRole === 'SUPER_ADMIN' && (
        <Link
          to="/analytics"
          className="flex min-h-12 items-center justify-between rounded-xl border border-line bg-surface px-4 font-semibold hover:bg-raised"
        >
          <span>▤ Analytics</span>
          <span aria-hidden>›</span>
        </Link>
      )}
      {me.adminRole === 'SUPER_ADMIN' && (
        <Link
          to="/test-mode"
          className="flex min-h-12 items-center justify-between rounded-xl border border-line bg-surface px-4 font-semibold hover:bg-raised"
        >
          <span>⚑ Test mode</span>
          <span aria-hidden>›</span>
        </Link>
      )}
      {me.adminRole === 'SUPER_ADMIN' && (
        <Link
          to="/app-releases"
          className="flex min-h-12 items-center justify-between rounded-xl border border-line bg-surface px-4 font-semibold hover:bg-raised"
        >
          <span>⇪ App releases</span>
          <span aria-hidden>›</span>
        </Link>
      )}
      <Button
        variant="danger"
        onClick={() => signOutHere(qc)}
      >
        Sign out
      </Button>
      <p className="text-center text-xs text-muted">Clozest Admin 0.1.0</p>
    </Page>
  )
}
