import { useRef, useState, type ReactNode } from 'react'
import { explain, isApiError, isNetwork } from '../../api/errors'
import { Banner, Button, Sheet } from '../../components/ui'

/** A colleague decided meanwhile, the owner changed it, or it is gone. */
const OVER = ['PHOTO_OVER', 'PHOTO_NOT_FOUND', 'CHECK_OVER', 'CHECK_NOT_FOUND', 'WOMEN_STAFF_OVER', 'NUMBER_CHANGED', 'LANDMARK_CHANGED', 'PRICES_OVER', 'NOTE_OVER', 'NOTE_NOT_FOUND', 'NOTHING_TO_TELL', 'FILE_REMOVED', 'PHOTO_KEPT']
export const isOver = (e: unknown) => OVER.some((code) => isApiError(e, code))
export const OVER_TEXT = 'Someone else decided this, or the owner changed it. The page now shows what is left.'

export function failureText(e: unknown): string {
  if (isNetwork(e)) return "You're offline or the server can't be reached, so it may or may not have happened. Try again: if it did, you'll be told."
  if (isApiError(e, 'SUPPORT_ONLY')) return 'Only support people and super admins can do this.'
  return explain(e)
}

/**
 * Every decision goes through this sheet: it says what will happen, asks once, sends once (a double tap too), keeps what
 * was typed when sending fails, and hands a colleague's earlier decision to `onOver`.
 */
export function ActSheet({
  title,
  yes,
  danger = false,
  disabled = false,
  run,
  onClose,
  onOver,
  children,
}: {
  title: string
  yes: string
  danger?: boolean
  disabled?: boolean
  run: () => Promise<void>
  onClose: () => void
  onOver: () => void
  children?: ReactNode
}) {
  const sending = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  async function go() {
    if (sending.current || disabled) return
    sending.current = true
    setBusy(true)
    setError(null)
    try {
      await run()
    } catch (e) {
      if (isOver(e)) return onOver()
      setError(e)
      sending.current = false
      setBusy(false)
    }
  }
  return (
    <Sheet open title={title} onClose={busy ? () => {} : onClose}>
      <div className="flex flex-col gap-3">
        {children}
        {error !== null && <Banner tone="bad">{failureText(error)}</Banner>}
        <Button busy={busy} disabled={disabled} variant={danger ? 'danger' : 'primary'} onClick={() => void go()}>
          {yes}
        </Button>
        <Button variant="secondary" disabled={busy} onClick={onClose}>
          Not now
        </Button>
      </div>
    </Sheet>
  )
}

/** A required reason from a fixed list. */
export function Reasons({ legend, options, value, onChange }: { legend: string; options: Array<{ code: string; text: string }>; value: string | null; onChange: (v: string) => void }) {
  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="mb-1 text-sm font-medium text-muted">{legend}</legend>
      {options.map((o) => (
        <label key={o.code} className="flex min-h-11 items-center gap-3 rounded-xl border border-line px-3 text-sm">
          <input type="radio" name="reason" checked={value === o.code} onChange={() => onChange(o.code)} />
          {o.text}
        </label>
      ))}
    </fieldset>
  )
}
