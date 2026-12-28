import { useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { useNavigate } from 'react-router'
import { keys } from '../../api/admin'

/**
 * What the service worker (public/sw.js) says to an open page: something came (what it is about is read again at once,
 * also in a tab behind another, so the tab's count is right), or a notification was tapped (go there, without loading the
 * page again: what is typed stays).
 */
export function PushMessages() {
  const qc = useQueryClient()
  const navigate = useNavigate()
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    const heard = (e: MessageEvent) => {
      const said = e.data as { kind?: unknown; type?: unknown; path?: unknown } | null
      if (said?.kind === 'open' && typeof said.path === 'string' && said.path.startsWith('/') && !said.path.startsWith('//')) {
        e.ports[0]?.postMessage(true)
        navigate(said.path)
      } else if (said?.kind === 'push') {
        const type = String(said.type)
        if (type === 'TEAM_SHOP_CHECK') {
          void qc.invalidateQueries({ queryKey: keys.dashboard })
          void qc.invalidateQueries({ queryKey: keys.shops })
        } else if (type === 'TEAM_NOT_REACHED' || type === 'TEAM_NOT_SENDING') {
          void qc.invalidateQueries({ queryKey: keys.unreached })
        } else if (type === 'TEAM_REFUNDS' || type === 'TEAM_BY_HAND') {
          void qc.invalidateQueries({ queryKey: ['admin', 'subscriptions'] })
        } else if (type === 'TEAM_CARD_REPORTED' || type === 'TEAM_CARD_CHECK') {
          // A report also shows in the support chats
          void qc.invalidateQueries({ queryKey: ['admin', 'salon-cards'] })
          void qc.invalidateQueries({ queryKey: keys.tickets })
        } else if (type === 'TEAM_PAGE_CHECK' || type === 'TEAM_NUMBER_TO_CALL' || type === 'TEAM_PHOTO_REPORTED' || type === 'TEAM_PHOTO_URGENT') {
          void qc.invalidateQueries({ queryKey: keys.salonChecks })
        } else if (type !== 'TEAM_SECURITY') {
          void qc.invalidateQueries({ queryKey: keys.tickets })
        }
      }
    }
    navigator.serviceWorker.addEventListener('message', heard)
    return () => navigator.serviceWorker.removeEventListener('message', heard)
  }, [qc, navigate])
  return null
}
