import { useCallback, useEffect, useState } from 'react'
import { ApiError, explain } from '../../api/errors'
import { isInstalled, isIphone, keepPushOn, pushIsOn, pushSupported, turnOffPush, turnOnPush } from '../../api/push'
import { useAdmin } from '../../app/guards'

/**
 * - checking: not known yet (nothing shows)
 * - ask: never asked on this browser
 * - off: allowed in the browser, but not turned on here (or turned off, or signed in again)
 * - blocked: the browser was told "Block"; only its own settings change that
 * - home-screen: an iPhone's browser tab; it works once the website is added to the Home Screen
 * - unsupported: this browser has none
 */
export type NotificationsState = 'checking' | 'ask' | 'off' | 'blocked' | 'home-screen' | 'unsupported' | 'on'

async function look(): Promise<NotificationsState> {
  if (!pushSupported()) return isIphone() && !isInstalled() ? 'home-screen' : 'unsupported'
  if (Notification.permission === 'denied') return 'blocked'
  if (Notification.permission === 'default') return 'ask'
  return (await pushIsOn()) ? 'on' : 'off'
}

/** Whether notifications are on in this browser, and turning them on and off. */
export function useNotifications() {
  const me = useAdmin()
  const [state, setState] = useState<NotificationsState>('checking')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const check = useCallback(() => void look().then(setState, () => setState('unsupported')), [])

  useEffect(() => {
    check()
    void keepPushOn(me.userId)
    // Back from the browser's settings: what they changed there shows at once
    const back = () => {
      if (document.visibilityState === 'visible') check()
    }
    document.addEventListener('visibilitychange', back)
    window.addEventListener('focus', back)
    return () => {
      document.removeEventListener('visibilitychange', back)
      window.removeEventListener('focus', back)
    }
  }, [check, me.userId])

  async function run(what: () => Promise<string | null>) {
    if (busy) return
    setBusy(true)
    setProblem(null)
    try {
      setProblem(await what())
    } catch (e) {
      // The browser's own refusal (its push service can't be reached, a private window) has no words for people
      setProblem(
        e instanceof ApiError
          ? e.status === 429 ? 'Too many tries in an hour. Try again a little later.' : explain(e)
          : "This browser couldn't turn them on. A private window can't; otherwise check the connection and try again.",
      )
    } finally {
      setState(await look().catch(() => 'unsupported' as const))
      setBusy(false)
    }
  }

  return {
    state,
    busy,
    problem,
    turnOn: () =>
      run(async () => {
        const r = await turnOnPush(me.userId)
        if (r === 'asked') return 'Your browser asked and got no answer. Tap again, then Allow.'
        if (r === 'not-set-up') return "Notifications aren't set up on the server yet. Tell a super admin."
        return null
      }),
    turnOff: () =>
      run(async () => {
        await turnOffPush()
        return null
      }),
  }
}
