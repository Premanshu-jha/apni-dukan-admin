import { useState, type ReactNode } from 'react'
import { useAdmin } from '../../app/guards'
import { Button, Card, Switch } from '../../components/ui'
import { handlesTickets, isSuperAdmin } from '../../lib/roles'
import { isIphone } from '../../api/push'
import { LineIcon } from '../../components/LineIcon'
import { useNotifications, type NotificationsState } from './useNotifications'

/** Where to allow them again once the browser was told "Block" (a website can't ask twice). */
function HowToAllow() {
  const android = /Android/.test(navigator.userAgent)
  return (
    <div className="text-sm" data-testid="how-to-allow">
      <p className="font-semibold">Your browser blocks them for this website. To allow them:</p>
      <ol className="mt-1 flex list-decimal flex-col gap-1 pl-5">
        {isIphone() ? (
          <>
            <li>Open the iPhone&apos;s Settings, then Notifications.</li>
            <li>Tap Clozest Team and turn on Allow Notifications.</li>
          </>
        ) : android ? (
          <>
            <li>In Chrome, tap the icon to the left of the address at the top.</li>
            <li>Tap Permissions, then Notifications, and turn them on.</li>
            <li>Not there? In the phone&apos;s Settings, open Apps, Chrome, Notifications and allow them.</li>
          </>
        ) : (
          <>
            <li>In Chrome, click the icon to the left of the address at the top.</li>
            <li>Turn on Notifications (or Site settings, Notifications, Allow).</li>
            <li>Nothing comes after that? Check that the computer allows Chrome&apos;s notifications.</li>
          </>
        )}
      </ol>
      <p className="mt-1 text-muted">Then come back here and tap Turn on.</p>
    </div>
  )
}

function HomeScreen() {
  return (
    <div className="text-sm">
      <p>On an iPhone, notifications work only after this website is added to the Home Screen:</p>
      <ol className="mt-1 flex list-decimal flex-col gap-1 pl-5">
        <li>In Safari, tap Share, then Add to Home Screen.</li>
        <li>Open Clozest Team from the Home Screen and sign in.</li>
        <li>Tap Allow notifications there.</li>
      </ol>
    </div>
  )
}

function Strip({ warn, children }: { warn?: boolean; children: ReactNode }) {
  return (
    <section aria-label="Notifications" className="flex flex-col gap-2 rounded-2xl border border-line bg-surface p-3">
      <div className="flex flex-wrap items-center gap-3">
        <span className={warn ? 'text-warn' : 'text-link'}>
          <LineIcon name="bell" size={24} />
        </span>
        {children}
      </div>
    </section>
  )
}

/** On the first page of everyone on the team until notifications are on in this browser; then nothing. */
export function NotificationsLine() {
  const me = useAdmin()
  const n = useNotifications()
  const [how, setHow] = useState(false)
  if (n.state === 'checking' || n.state === 'on' || n.state === 'unsupported') return null
  const first = n.state === 'ask'
  const why = handlesTickets(me.adminRole, me.designation)
    ? `Know when someone writes${isSuperAdmin(me.adminRole) ? ' or a business waits' : ''}, even with this page closed.`
    : 'Know when a business waits for you, even with this page closed.'
  return (
    <Strip warn={!first}>
      <p className="min-w-40 flex-1 text-sm">{first ? why : 'Notifications are off on this device.'}</p>
      <Button
        variant="secondary"
        className="shrink-0 border-brand px-4 text-sm"
        busy={n.busy}
        aria-expanded={n.state === 'blocked' || n.state === 'home-screen' ? how : undefined}
        onClick={() => (n.state === 'blocked' || n.state === 'home-screen' ? setHow(!how) : void n.turnOn())}
      >
        {first ? 'Allow notifications' : 'Turn on'}
      </Button>
      {how && n.state === 'blocked' && <div className="w-full"><HowToAllow /></div>}
      {how && n.state === 'home-screen' && <div className="w-full"><HomeScreen /></div>}
      {n.problem && n.state !== 'blocked' && (
        <p role="alert" className="w-full text-sm text-bad">
          {n.problem}
        </p>
      )}
    </Strip>
  )
}

const WHERE: Partial<Record<NotificationsState, string>> = {
  on: 'On in this browser, for this sign-in. Signing out turns them off.',
  off: 'Off in this browser.',
  ask: 'Off in this browser.',
}

/** More: the switch, with what comes and how a phone shows it. */
export function NotificationsCard() {
  const n = useNotifications()
  if (n.state === 'checking') return null
  const can = n.state === 'on' || n.state === 'off' || n.state === 'ask'
  return (
    <Card className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-semibold">Notifications</h2>
          {WHERE[n.state] && <p className="text-sm text-muted">{WHERE[n.state]}</p>}
        </div>
        {can && <Switch label="Notifications in this browser" checked={n.state === 'on'} disabled={n.busy} onChange={(on) => void (on ? n.turnOn() : n.turnOff())} />}
      </div>
      {n.state === 'blocked' && <HowToAllow />}
      {n.state === 'home-screen' && <HomeScreen />}
      {n.state === 'unsupported' && <p className="text-sm text-muted">This browser can&apos;t show them. Use Chrome.</p>}
      {n.problem && n.state !== 'blocked' && (
        <p role="alert" className="text-sm text-bad">
          {n.problem}
        </p>
      )}
      <p className="text-sm text-muted">
        They come with the website closed and the phone locked. They show a first name or the salon&apos;s name and the ticket number, never what was
        written.
      </p>
    </Card>
  )
}
