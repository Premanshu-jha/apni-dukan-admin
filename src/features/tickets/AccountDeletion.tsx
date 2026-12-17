import { useEffect, useRef, useState } from 'react'
import { adminApi } from '../../api/admin'
import type { AccountDeleted, AccountToDelete } from '../../api/types'
import { Banner, Button, Sheet } from '../../components/ui'
import { deletedSummary, deletionErrorText, kindText, needsCheckAgain, shopLine, whatHappens, whoName } from './accountDeletion'

type Step =
  | { at: 'start' }
  | { at: 'checked'; account: AccountToDelete }
  | { at: 'confirm'; account: AccountToDelete }
  | { at: 'done'; account: AccountToDelete; result: AccountDeleted }

/**
 * M13 (backend #122, api.md §7b): someone asks, without the app, to delete their Clozest account. From the ticket, in
 * two steps: Check who it is (the account the ticket's verified request names, and the shop it owns), then, on its own
 * screen, a tick that they asked and were told, and the delete. Focus is never on the delete button, and the sheet
 * can't be closed while a call runs. `ticketNumber` names the ticket in the words; `onDeleted` re-reads the ticket.
 */
export function AccountDeletionSheet({ ticketId, ticketNumber, onClose, onDeleted }: { ticketId: string; ticketNumber: string; onClose: () => void; onDeleted: () => void }) {
  const [step, setStep] = useState<Step>({ at: 'start' })
  const [busy, setBusy] = useState<'check' | 'delete' | null>(null)
  const [error, setError] = useState<{ e: unknown; deleting: boolean } | null>(null)
  const [told, setTold] = useState(false)
  const sending = useRef(false)

  useEffect(() => {
    // The result is read out: focus moves to Done
    if (step.at === 'done') document.getElementById('account-deletion-done')?.focus()
  }, [step.at])

  /** Step 1, once per tap (each check counts toward the hour's 30 and is logged). */
  async function check() {
    if (sending.current) return
    sending.current = true
    setBusy('check')
    setError(null)
    setTold(false)
    try {
      setStep({ at: 'checked', account: await adminApi.checkAccountDeletion(ticketId) })
    } catch (e) {
      setStep({ at: 'start' })
      setError({ e, deleting: false })
    } finally {
      sending.current = false
      setBusy(null)
    }
  }

  /** Step 2: the account step 1 named; a second tap, or a retry after a lost answer, answers alreadyDeleted. */
  async function remove(account: AccountToDelete) {
    if (sending.current || !told) return
    sending.current = true
    setBusy('delete')
    setError(null)
    try {
      const result = await adminApi.deleteAccount(ticketId, account.userId)
      setStep({ at: 'done', account, result })
      onDeleted()
    } catch (e) {
      setError({ e, deleting: true })
    } finally {
      sending.current = false
      setBusy(null)
    }
  }

  const title =
    step.at === 'start'
      ? 'Delete their Clozest account'
      : step.at === 'checked'
        ? step.account.deleted
          ? 'Already deleted'
          : `Account: ${whoName(step.account)}`
        : step.at === 'confirm'
          ? `Delete ${whoName(step.account)}'s account?`
          : 'Account deleted'

  const errorBanner = error && (
    <Banner tone="bad">
      <span className="block">{deletionErrorText(error.e, error.deleting)}</span>
    </Banner>
  )

  return (
    <Sheet open title={title} onClose={busy ? () => {} : onClose}>
      <div className="flex max-h-[75dvh] flex-col gap-4 overflow-y-auto text-sm *:shrink-0">
        {step.at === 'start' && (
          <>
            <p>
              For someone who asked on this ticket to delete their whole Clozest account (they can&apos;t, or don&apos;t want to, use Delete account in the
              app). First check which account {ticketNumber} leads to. Nothing is deleted yet.
            </p>
            <p className="text-muted">It is only for a request we can trust: from the app, from WhatsApp, or from an email we could prove.</p>
            {errorBanner}
            <div className="flex gap-2">
              <Button variant="secondary" className="flex-1" onClick={onClose} disabled={busy !== null}>
                Cancel
              </Button>
              <Button className="flex-1" busy={busy === 'check'} onClick={() => void check()}>
                Check who it is
              </Button>
            </div>
          </>
        )}

        {step.at === 'checked' && step.account.deleted && (
          <>
            <Banner tone="good">
              <span className="block font-semibold">This account was deleted from this ticket already</span>
              <span className="mt-1 block">Nothing more to do. You can tell them it&apos;s done.</span>
            </Banner>
            <Button autoFocus variant="secondary" onClick={onClose}>
              Close
            </Button>
          </>
        )}

        {step.at === 'checked' && !step.account.deleted && (
          <>
            <Who account={step.account} />
            <p className="text-muted">Confirm with them that this is their account before you go on.</p>
            <div className="flex gap-2">
              <Button autoFocus variant="secondary" className="flex-1" onClick={onClose}>
                Cancel
              </Button>
              <Button className="flex-1" onClick={() => setStep({ at: 'confirm', account: step.account })}>
                Next
              </Button>
            </div>
          </>
        )}

        {step.at === 'confirm' && (
          <>
            <p className="font-semibold [overflow-wrap:anywhere]">
              This deletes {whoName(step.account)}&apos;s account{step.account.shop ? ` and closes ${step.account.shop.name}` : ''}. It can&apos;t be undone.
            </p>
            <ul className="flex list-disc flex-col gap-1 pl-5" aria-label="What happens">
              {whatHappens(step.account).map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
            <p className="text-muted">Want to tell them first? Reply on the ticket before you delete: afterwards a reply may not reach them.</p>
            <label className="flex min-h-12 cursor-pointer items-start gap-3 rounded-xl border border-line px-3 py-2">
              <input
                type="checkbox"
                className="mt-0.5 h-6 w-6 shrink-0 accent-brand"
                checked={told}
                disabled={busy !== null}
                onChange={(e) => setTold(e.target.checked)}
              />
              <span>They asked on this ticket to delete their account, and I&apos;ve told them what happens.</span>
            </label>
            {errorBanner}
            {error && needsCheckAgain(error.e) ? (
              <Button autoFocus variant="secondary" busy={busy === 'check'} onClick={() => void check()}>
                Check again
              </Button>
            ) : (
              <div className="flex flex-col gap-2">
                {/* Focus on Back, never on the delete: an Enter left over from Next can't delete */}
                <Button autoFocus variant="secondary" disabled={busy !== null} onClick={() => setStep({ at: 'checked', account: step.account })}>
                  Back
                </Button>
                <Button variant="danger" disabled={!told} busy={busy === 'delete'} onClick={() => void remove(step.account)}>
                  {`Yes, delete ${whoName(step.account)}'s account`}
                </Button>
              </div>
            )}
          </>
        )}

        {step.at === 'done' && <Done account={step.account} result={step.result} onClose={onClose} />}
      </div>
    </Sheet>
  )
}

/** Who the check found, and what deleting does (an owner: the shop closed first, AutoPay and Google Play stopped). */
function Who({ account }: { account: AccountToDelete }) {
  return (
    <>
      <div className="flex flex-col gap-1 rounded-xl border border-line bg-raised p-3">
        <p className="font-semibold [overflow-wrap:anywhere]">{account.name?.trim() || 'No name on the account'}</p>
        <p>{kindText(account)}</p>
        {account.shop && <p className="text-muted [overflow-wrap:anywhere]">{shopLine(account.shop)}</p>}
      </div>
      <div className="flex flex-col gap-1">
        <p className="font-semibold">If you delete it:</p>
        <ul className="flex list-disc flex-col gap-1 pl-5" aria-label="What happens">
          {whatHappens(account).map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      </div>
    </>
  )
}

function Done({ account, result, onClose }: { account: AccountToDelete; result: AccountDeleted; onClose: () => void }) {
  const s = deletedSummary(result, account)
  return (
    <>
      <Banner tone="good">
        <span className="block font-semibold">{s.title}</span>
        {s.lines.map((l) => (
          <span key={l} className="mt-1 block">
            {l}
          </span>
        ))}
      </Banner>
      <Button id="account-deletion-done" variant="secondary" onClick={onClose}>
        Done
      </Button>
    </>
  )
}
