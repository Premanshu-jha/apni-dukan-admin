import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { explain, fieldError, isApiError } from '../../api/errors'
import { KIRANA_LIST_MAX, kiranaApi, kiranaKeys, useFssaiChecks } from '../../api/kirana'
import type { FssaiCheck } from '../../api/types'
import { Banner, Button, Card, Chip, Field, Page, Sheet, TextArea } from '../../components/ui'
import { dateOnly, dateTimeIst, todayInIndia } from '../../lib/time'
import { CapNote, ListState, ShopLink } from './common'

type Tab = FssaiCheck['status']

/** Why the approval can't be sent yet (the backend: a valid-until date, as printed, not past); null when it can. */
export function validUntilProblem(day: string, today: string = todayInIndia()): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return 'Enter the date the licence is valid until, as printed'
  if (day < today) return 'This date is past: the licence has expired. Refuse it instead.'
  return null
}

/** Why the refusal can't be sent yet: the owner is told the reason, 2 to 300 letters. */
export function refuseReasonProblem(reason: string): string | null {
  const t = reason.trim()
  if ((t.match(/\p{L}|\p{Nd}/gu) ?? []).length < 2) return 'Say why, so the owner knows what to fix'
  if ([...t].length > 300) return 'At most 300 letters'
  return null
}

/**
 * /kirana/fssai?tab= (super admins): certificates the AI couldn't decide (To check, oldest first) and refused ones
 * (newest first), each to approve (with the valid-until date as printed) or refuse (with the reason the owner reads).
 * The certificate itself opens only in the owner's app (the backend gives the team no link to it): the number is
 * shown, and the business's page.
 */
export function Fssai() {
  const [params, setParams] = useSearchParams()
  const tab: Tab = params.get('tab') === 'REJECTED' ? 'REJECTED' : 'CHECKING'
  const list = useFssaiChecks(tab)
  const rows = list.data ?? []
  const [deciding, setDeciding] = useState<{ check: FssaiCheck; verified: boolean } | null>(null)
  const [notice, setNotice] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null)

  return (
    <Page title="FSSAI certificates" back="/kirana">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Which certificates">
        <Chip selected={tab === 'CHECKING'} onClick={() => setParams({ tab: 'CHECKING' }, { replace: true })}>
          To check
        </Chip>
        <Chip selected={tab === 'REJECTED'} onClick={() => setParams({ tab: 'REJECTED' }, { replace: true })}>
          Refused
        </Chip>
      </div>
      {notice && <Banner tone={notice.tone}>{notice.text}</Banner>}
      <ListState
        query={list}
        empty={tab === 'CHECKING' ? 'Nothing to check' : 'Nothing refused'}
        emptyBody={tab === 'CHECKING' ? 'Certificates the AI couldn’t decide show up here.' : undefined}
        count={rows.length}
      >
        <CapNote shown={rows.length} max={KIRANA_LIST_MAX} what={tab === 'CHECKING' ? 'certificates (oldest first)' : 'certificates (newest first)'} />
        <ul aria-label="Certificates" className="flex flex-col gap-2">
          {rows.map((c) => (
            <li key={c.shopId}>
              <Card className="flex flex-col gap-2">
                <ShopLink id={c.shopId} name={c.shopName} />
                <p className="text-sm [overflow-wrap:anywhere]">FSSAI number: {c.number ?? 'not typed'}</p>
                {c.reason && <p className="text-sm text-muted [overflow-wrap:anywhere]">{c.reason}</p>}
                <p className="text-sm text-muted">
                  {c.tries === 1 ? 'Read once' : `Read ${c.tries} times`}
                  {c.checkedAt ? ` · ${dateTimeIst(c.checkedAt)}` : ''}
                </p>
                {c.keptUntil && (
                  <p className="text-sm text-warn">A renewal: the licence verified before keeps the shop taking orders until {dateOnly(c.keptUntil)}.</p>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" className="text-sm" onClick={() => { setNotice(null); setDeciding({ check: c, verified: true }) }}>
                    Approve
                  </Button>
                  <Button variant="danger" className="text-sm" onClick={() => { setNotice(null); setDeciding({ check: c, verified: false }) }}>
                    Refuse
                  </Button>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      </ListState>
      {deciding && (
        <DecideSheet
          check={deciding.check}
          verified={deciding.verified}
          onClose={() => setDeciding(null)}
          onDone={(n) => {
            setDeciding(null)
            setNotice(n)
          }}
        />
      )}
    </Page>
  )
}

function DecideSheet({
  check,
  verified,
  onClose,
  onDone,
}: {
  check: FssaiCheck
  verified: boolean
  onClose: () => void
  onDone: (n: { tone: 'good' | 'bad'; text: string }) => void
}) {
  const qc = useQueryClient()
  const [validUntil, setValidUntil] = useState('')
  const [reason, setReason] = useState('')
  const [endCurrent, setEndCurrent] = useState(false)
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const problem = verified ? validUntilProblem(validUntil) : refuseReasonProblem(reason)

  async function send() {
    if (busy) return
    setTried(true)
    if (problem) return
    setBusy(true)
    setError(null)
    try {
      const r = await kiranaApi.decideFssai(
        check.shopId,
        {
          ...(verified ? { verified: true, validUntil } : { verified: false, reason: reason.trim(), ...(check.keptUntil ? { endCurrent } : {}) }),
          // What this list showed: a new certificate, or another admin's decision meanwhile, is refused (FSSAI_CHANGED)
          fileId: check.fileId ?? '',
          status: check.status,
        },
      )
      qc.setQueryData<FssaiCheck[]>(kiranaKeys.fssaiList(check.status), (old) => old?.filter((x) => x.shopId !== check.shopId))
      void qc.invalidateQueries({ queryKey: kiranaKeys.fssai })
      void qc.invalidateQueries({ queryKey: kiranaKeys.waiting })
      onDone({
        tone: 'good',
        text: verified
          ? `Approved: ${check.shopName}'s licence is verified until ${dateOnly(r.validUntil ?? validUntil)}.`
          : `Refused: ${check.shopName}'s owner is told why.`,
      })
    } catch (e) {
      if (isApiError(e, 'NO_FSSAI') || isApiError(e, 'FSSAI_CHANGED')) {
        await qc.invalidateQueries({ queryKey: kiranaKeys.fssai })
        onDone({ tone: 'bad', text: `${check.shopName}: ${explain(e)}` })
        return
      }
      setError(e)
      setBusy(false)
    }
  }

  const serverField = verified ? fieldError(error, 'validUntil') : fieldError(error, 'reason')
  return (
    <Sheet open title={`${verified ? 'Approve' : 'Refuse'} ${check.shopName}'s FSSAI licence?`} onClose={busy ? () => {} : onClose}>
      <form
        className="flex flex-col gap-3"
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          void send()
        }}
      >
        {verified ? (
          <>
            <p className="text-sm text-muted">The shop can take online orders until this day (with its other steps done).</p>
            <Field
              id="fssai-valid-until"
              type="date"
              label="Valid until, as printed"
              min={todayInIndia()}
              value={validUntil}
              onChange={(e) => {
                setValidUntil(e.target.value)
                setError(null)
              }}
              error={(tried && problem) || serverField}
            />
          </>
        ) : (
          <>
            <TextArea
              id="fssai-reason"
              label="Why (the owner reads this)"
              maxLength={300}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value)
                setError(null)
              }}
              error={(tried && problem) || serverField}
            />
            {check.keptUntil && (
              <label className="flex min-h-11 items-start gap-3 text-sm">
                <input type="checkbox" className="mt-1 h-5 w-5" checked={endCurrent} onChange={(e) => setEndCurrent(e.target.checked)} />
                <span>
                  Also end the licence verified before (cancelled or not genuine): the shop stops taking orders now instead of on{' '}
                  {dateOnly(check.keptUntil)}.
                </span>
              </label>
            )}
          </>
        )}
        {error !== null && !serverField && <Banner tone="bad">{explain(error)}</Banner>}
        <Button type="submit" variant={verified ? 'primary' : 'danger'} busy={busy}>
          {verified ? 'Approve' : 'Refuse'}
        </Button>
        <Button variant="secondary" disabled={busy} onClick={onClose}>
          Cancel
        </Button>
      </form>
    </Sheet>
  )
}
