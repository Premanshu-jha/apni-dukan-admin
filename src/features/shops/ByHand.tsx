import { useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { Link } from 'react-router'
import { adminApi, keys, useByHand } from '../../api/admin'
import { explain, fieldError, isApiError } from '../../api/errors'
import type { ByHandItem } from '../../api/types'
import { CopyButton } from '../../components/CopyButton'
import { Banner, Button, Card, EmptyState, ErrorState, Loading, Page, Sheet, TextArea } from '../../components/ui'
import { useFocusAfter } from '../../lib/focusAfter'
import { dateTimeIst } from '../../lib/time'
import { byHandErrorText, byHandKindText, byHandNoteProblem, byHandStatusText, giveBackSteps } from './paymentTools'

/** The id of a row's actions (kind and refId name an item). */
const idOf = (i: Pick<ByHandItem, 'kind' | 'refId'>) => `${i.kind}:${i.refId}`

/**
 * /payments/by-hand (super admins, backend #155, Deepak's 1): payment items only a person can finish, oldest first:
 * what it is, the salon, since when, what to do (the backend's words), and Done (with how) or, for a Google Play
 * report, Send again.
 */
export function ByHand() {
  const qc = useQueryClient()
  const list = useByHand()
  const rows = list.data ?? []
  const [doing, setDoing] = useState<ByHandItem | null>(null)
  const [resending, setResending] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ tone: 'good' | 'bad' | 'warn'; text: string } | null>(null)
  const sending = useRef(false)
  const focusAfter = useFocusAfter()
  const focusNotice = () => focusAfter(() => document.getElementById('by-hand-notice'))

  function refresh() {
    void qc.invalidateQueries({ queryKey: keys.byHand })
    void qc.invalidateQueries({ queryKey: keys.subscriptionsWaiting })
  }

  async function resend(i: ByHandItem) {
    if (sending.current) return
    sending.current = true
    setResending(idOf(i))
    setNotice(null)
    try {
      await adminApi.byHandResend(i.kind, i.refId)
      qc.setQueryData<ByHandItem[]>(keys.byHand, (old) => old?.filter((x) => idOf(x) !== idOf(i)))
      setNotice({ tone: 'good', text: `Sent to Google again${i.shopName ? ` for ${i.shopName}` : ''}. If Google refuses it again, it comes back here.` })
    } catch (e) {
      setNotice({ tone: isApiError(e, 'PIN_HAS_NO_STATE') || isApiError(e, 'NOT_WAITING') ? 'warn' : 'bad', text: byHandErrorText(e, 'resend') })
    } finally {
      sending.current = false
      setResending(null)
      refresh()
      focusNotice()
    }
  }

  return (
    <Page title="By hand (payments)" back="/payments/refunds">
      <p className="text-sm text-muted">
        Payment items only a person can finish, oldest first. Do what each says, then tap Done and say how. A Google Play report goes again with Send again once its
        cause is fixed.
      </p>
      {notice && (
        <div id="by-hand-notice" tabIndex={-1} className="outline-none focus-visible:ring-2 focus-visible:ring-brand rounded-xl">
          <Banner tone={notice.tone}>{notice.text}</Banner>
        </div>
      )}
      {list.isPending ? (
        <Loading />
      ) : list.isError ? (
        <ErrorState message={explain(list.error)} onRetry={() => void list.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState title="Nothing to do by hand" body="Every payment item has finished by itself." />
      ) : (
        <ul id="by-hand-list" aria-label="By hand" className="flex flex-col gap-2">
          {rows.map((i) => (
            <li key={idOf(i)}>
              <Card className="flex flex-col gap-1 text-sm">
                <p className="font-semibold">{byHandKindText(i.kind)}</p>
                {i.shopId ? (
                  <Link to={`/shops/${encodeURIComponent(i.shopId)}`} className="text-link underline [overflow-wrap:anywhere]">
                    {i.shopName ?? 'The salon'}
                  </Link>
                ) : (
                  <p className="text-muted">No salon known</p>
                )}
                <p className="text-muted">
                  Since {dateTimeIst(i.since)} · {byHandStatusText(i.status)}
                </p>
                {i.detail && (
                  <p className="text-muted [overflow-wrap:anywhere]">
                    Detail: <span className="font-mono">{i.detail}</span>
                  </p>
                )}
                <ToDo item={i} />
                <div className="mt-1 flex flex-wrap gap-2">
                  {i.actions.includes('RESEND') && (
                    <Button
                      variant="secondary"
                      className="text-sm"
                      busy={resending === idOf(i)}
                      disabled={resending !== null && resending !== idOf(i)}
                      aria-label={`Send again: ${byHandKindText(i.kind)}${i.shopName ? `, ${i.shopName}` : ''}`}
                      onClick={() => void resend(i)}
                    >
                      Send again
                    </Button>
                  )}
                  {i.actions.includes('DONE') && (
                    <Button
                      variant="secondary"
                      className="text-sm"
                      disabled={resending !== null}
                      aria-label={`Done: ${byHandKindText(i.kind)}${i.shopName ? `, ${i.shopName}` : ''}`}
                      onClick={() => setDoing(i)}
                    >
                      Done
                    </Button>
                  )}
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
      {doing && (
        <DoneSheet
          item={doing}
          onClose={() => setDoing(null)}
          onDone={(n) => {
            setDoing(null)
            setNotice(n)
            focusNotice()
          }}
        />
      )}
    </Page>
  )
}

/** What to do: the backend's words; for a payment to give back, its id to copy and the exact steps. */
function ToDo({ item: i }: { item: ByHandItem }) {
  const steps = giveBackSteps(i)
  if (!steps) return <p className="[overflow-wrap:anywhere]">{i.todo}</p>
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0 [overflow-wrap:anywhere]">
          Payment: <span className="font-mono">{i.refId}</span>
        </span>
        <CopyButton text={i.refId} label="Copy" name={`Copy the payment ${i.refId}`} />
      </div>
      <ol aria-label="How to give it back" className="flex list-decimal flex-col gap-1 pl-5 [overflow-wrap:anywhere]">
        {steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
      <p className="font-medium text-warn">Refund first: Done gives nothing back, and nobody checks it.</p>
    </>
  )
}

/** Done: how it was finished (3 to 200 characters, on the salon's timeline), then off the list. */
function DoneSheet({ item, onClose, onDone }: { item: ByHandItem; onClose: () => void; onDone: (n: { tone: 'good' | 'warn'; text: string }) => void }) {
  const qc = useQueryClient()
  const [note, setNote] = useState('')
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const problem = byHandNoteProblem(note)
  const what = `${byHandKindText(item.kind)}${item.shopName ? `, ${item.shopName}` : ''}`

  async function send() {
    if (busy) return
    setTried(true)
    if (problem) return
    setBusy(true)
    setError(null)
    try {
      await adminApi.byHandDone(item.kind, item.refId, note.trim())
      qc.setQueryData<ByHandItem[]>(keys.byHand, (old) => old?.filter((x) => idOf(x) !== idOf(item)))
      void qc.invalidateQueries({ queryKey: keys.byHand })
      void qc.invalidateQueries({ queryKey: keys.subscriptionsWaiting })
      onDone({ tone: 'good', text: `Marked done: ${what}.${item.shopId ? " It's on the salon's timeline." : ''}` })
    } catch (e) {
      if (isApiError(e, 'NOT_WAITING')) {
        void qc.invalidateQueries({ queryKey: keys.subscriptionsWaiting })
        await qc.invalidateQueries({ queryKey: keys.byHand })
        onDone({ tone: 'warn', text: byHandErrorText(e, 'done') })
        return
      }
      setError(e)
      setBusy(false)
    }
  }

  return (
    <Sheet open title="Mark it done?" onClose={busy ? () => {} : onClose}>
      <form
        className="flex flex-col gap-3"
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          void send()
        }}
      >
        <p className="text-sm [overflow-wrap:anywhere]">{what}</p>
        {giveBackSteps(item) && <Banner tone="warn">Is the full amount refunded? Done gives nothing back, and nobody checks it.</Banner>}
        <p className="text-sm text-muted">Only once it is finished. It leaves this list for everyone and can&apos;t be undone.</p>
        <TextArea
          id="by-hand-note"
          autoFocus
          label="How it was finished"
          maxLength={200}
          value={note}
          onChange={(e) => {
            setNote(e.target.value)
            setError(null)
          }}
          error={(tried && problem) || (fieldError(error, 'note') ? byHandErrorText(error, 'done') : undefined) || undefined}
        />
        {error !== null && !fieldError(error, 'note') && <Banner tone="bad">{byHandErrorText(error, 'done')}</Banner>}
        <Button type="submit" busy={busy}>
          Mark done
        </Button>
        <Button variant="secondary" disabled={busy} onClick={onClose}>
          Not yet
        </Button>
      </form>
    </Sheet>
  )
}
