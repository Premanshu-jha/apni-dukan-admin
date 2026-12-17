import { useEffect, useRef, useState } from 'react'
import { adminApi } from '../../api/admin'
import { ApiError } from '../../api/errors'
import type { AccountDeleted, AccountToDelete, DeletionCodeSent, DeletionCodeVerified, TicketSource } from '../../api/types'
import { CodeInput } from '../../components/CodeInput'
import { Banner, Button, Sheet } from '../../components/ui'
import { timeIst } from '../../lib/time'
import { useNow } from '../../lib/useNow'
import { codeErrorText, codeSentText, DELETE_CODE_SCRIPT, deletedSummary, deletionErrorText, kindText, needsCheckAgain, needsCode, shopLine, verifiedLeft, whatHappens, whoName } from './accountDeletion'

type Step =
  | { at: 'code' }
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
export function AccountDeletionSheet({
  ticketId,
  ticketNumber,
  source,
  onClose,
  onDeleted,
}: {
  ticketId: string
  ticketNumber: string
  source: TicketSource
  onClose: () => void
  onDeleted: () => void
}) {
  // A ticket made by hand is verified only by a code read back (backend #126): that step comes first
  const [step, setStep] = useState<Step>({ at: source === 'EMAIL_MANUAL' ? 'code' : 'start' })
  const [busy, setBusy] = useState<'check' | 'delete' | 'send' | 'verify' | null>(null)
  const [error, setError] = useState<{ e: unknown; deleting: boolean } | null>(null)
  const [codeError, setCodeError] = useState<{ e: unknown; step: 'send' | 'verify' } | null>(null)
  const [sent, setSent] = useState<DeletionCodeSent | null>(null)
  const [code, setCode] = useState('')
  const [verified, setVerified] = useState<DeletionCodeVerified | null>(null)
  const [told, setTold] = useState(false)
  const sending = useRef(false)
  const now = useNow(15_000)
  // Re-drawn every 15 s (useNow); read the clock itself so a fresh code never shows 31 minutes
  const left = verified ? verifiedLeft(verified.verifiedUntil, Math.max(now, Date.now())) : null

  /** CODE_NEEDED from check or delete (the 30 minutes ran out, or an older start): back to the code step. */
  function backToCode(e: ApiError | null) {
    setVerified(null)
    setSent(null)
    setCode('')
    setCodeError(null)
    setError(e ? { e, deleting: false } : null)
    setStep({ at: 'code' })
  }

  /** Sends the code by SMS to the account's phone (once per tap: each counts toward the login code's limits). */
  async function sendCode() {
    if (sending.current) return
    sending.current = true
    setBusy('send')
    setError(null)
    setCodeError(null)
    // The old code is no use now: emptied before the send, so digits typed while it goes are kept
    setCode('')
    try {
      setSent(await adminApi.sendDeletionCode(ticketId))
    } catch (e) {
      setCodeError({ e, step: 'send' })
    } finally {
      sending.current = false
      setBusy(null)
    }
  }

  /** The 6 digits they read out; right: check and delete work on this ticket for 30 minutes. */
  async function verifyCode() {
    if (sending.current || !sent || code.length !== 6) return
    sending.current = true
    setBusy('verify')
    setCodeError(null)
    try {
      setVerified(await adminApi.verifyDeletionCode(ticketId, sent.userId, code))
      setStep({ at: 'start' })
    } catch (e) {
      setCodeError({ e, step: 'verify' })
      // This code can't be used again: a new one is needed
      if (e instanceof ApiError && ['TOO_MANY_ATTEMPTS', 'CODE_EXPIRED', 'ACCOUNT_CHANGED'].includes(e.code)) setCode('')
    } finally {
      sending.current = false
      setBusy(null)
    }
  }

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
      if (needsCode(e)) backToCode(e as ApiError)
      else {
        setStep({ at: 'start' })
        setError({ e, deleting: false })
      }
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
      if (needsCode(e)) backToCode(e as ApiError)
      else setError({ e, deleting: true })
    } finally {
      sending.current = false
      setBusy(null)
    }
  }

  const title =
    step.at === 'code'
      ? 'First, a code to their phone'
      : step.at === 'start'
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

  // The code they read back counts for 30 minutes: how long is left, or that it is over
  const verifiedBanner =
    verified && step.at !== 'done' ? (
      left ? (
        <Banner tone="good">
          Code checked: {left} to check and delete (until {timeIst(verified.verifiedUntil)}).
        </Banner>
      ) : (
        <Banner tone="warn">
          <span className="block">The code&apos;s 30 minutes are over. Send a new code to go on.</span>
          <Button variant="secondary" className="mt-2 text-sm" onClick={() => backToCode(null)}>
            Send a new code
          </Button>
        </Banner>
      )
    ) : null

  return (
    <Sheet open title={title} onClose={busy ? () => {} : onClose}>
      <div className="flex max-h-[75dvh] flex-col gap-4 overflow-y-auto text-sm *:shrink-0">
        {step.at === 'code' && (
          <>
            <p>
              {ticketNumber} was made by hand, so first we make sure it is really them: a code goes by SMS to the phone of their Clozest account, and they read
              it out to you. Nothing is deleted yet.
            </p>
            {error && !codeError && errorBanner}
            {/* The SMS is the generic sign-in code: they hear what it is for from us, before they read it out */}
            <div className="flex flex-col gap-1 rounded-xl border-2 border-warn/60 bg-warn/10 p-3" role="note" aria-label="Say this before asking for the code">
              <p className="font-semibold text-warn">Say this before asking for the code:</p>
              <p className="text-base font-semibold" data-testid="delete-code-script">
                &ldquo;{DELETE_CODE_SCRIPT}&rdquo;
              </p>
              <p className="text-muted">The SMS itself doesn&apos;t say it is for deleting.</p>
            </div>
            {sent && <Banner tone="info">{codeSentText(sent.sentTo)}</Banner>}
            {sent && (
              <form
                noValidate
                className="flex flex-col gap-3"
                onSubmit={(e) => {
                  e.preventDefault()
                  void verifyCode()
                }}
              >
                <CodeInput id="deletion-code" label="The code they read out" value={code} onChange={(v) => { setCode(v); setCodeError(null) }} />
                {codeError && <Banner tone="bad">{codeErrorText(codeError.e, codeError.step)}</Banner>}
                <Button type="submit" busy={busy === 'verify'} disabled={code.length !== 6 || busy === 'send'}>
                  Check the code
                </Button>
              </form>
            )}
            {!sent && codeError && <Banner tone="bad">{codeErrorText(codeError.e, codeError.step)}</Banner>}
            <div className="flex gap-2">
              <Button variant="secondary" className="flex-1" onClick={onClose} disabled={busy !== null}>
                Cancel
              </Button>
              {sent ? (
                <Button variant="secondary" className="flex-1" busy={busy === 'send'} disabled={busy === 'verify'} onClick={() => void sendCode()}>
                  Send a new code
                </Button>
              ) : (
                <Button className="flex-1" busy={busy === 'send'} onClick={() => void sendCode()}>
                  Send code
                </Button>
              )}
            </div>
          </>
        )}

        {step.at === 'start' && (
          <>
            <p>
              For someone who asked on this ticket to delete their whole Clozest account (they can&apos;t, or don&apos;t want to, use Delete account in the
              app). First check which account {ticketNumber} leads to. Nothing is deleted yet.
            </p>
            <p className="text-muted">
              It is only for a request we can trust: from the app, from WhatsApp, from an email we could prove, or (a ticket made by hand) with the code they read
              back.
            </p>
            {verifiedBanner}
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
              <span className="block font-semibold">Support deleted this account already</span>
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
            {verifiedBanner}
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
            {verifiedBanner}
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
