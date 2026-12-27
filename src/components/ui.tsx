import { useContext, useEffect, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from 'react'
import { useNavigate } from 'react-router'
import { InTabShell } from './tabShell'

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost'

const variants: Record<Variant, string> = {
  // The one main button on a screen: flat orange, navy text. Disabled: grey, not a faded orange (navy on half-faded
  // orange reads as brown), at full strength (muted on raised is 6.6:1; faded to 60% it was 3.4:1)
  primary:
    'bg-action text-action-ink font-semibold active:bg-action-deep disabled:bg-raised disabled:text-muted disabled:border disabled:border-line disabled:opacity-100',
  secondary: 'bg-raised text-ink border border-line hover:bg-line',
  danger: 'bg-bad/15 text-bad border border-bad/40 hover:bg-bad/20',
  ghost: 'text-ink hover:bg-raised',
}

export function Button({
  variant = 'primary',
  busy = false,
  className = '',
  children,
  disabled,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; busy?: boolean }) {
  return (
    <button
      type="button"
      {...rest}
      disabled={disabled || busy}
      className={`inline-flex min-h-12 items-center justify-center gap-2 rounded-xl px-5 text-base transition disabled:cursor-not-allowed disabled:opacity-60 ${variants[variant]} ${className}`}
    >
      {busy && <Spinner small />}
      {children}
    </button>
  )
}

export function Field({
  label,
  hint,
  error,
  id,
  ...rest
}: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string; error?: string; id: string }) {
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-sm font-medium text-muted">
        {label}
      </label>
      <input
        id={id}
        {...rest}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
        className={`min-h-12 rounded-xl border bg-surface px-4 text-base text-ink placeholder:text-muted/75 focus:border-brand focus:outline-none ${error ? 'border-bad' : 'border-edge'}`}
      />
      {error ? (
        <p id={`${id}-error`} className="text-sm text-bad">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-sm text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  )
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-2xl border border-line bg-surface p-4 ${className}`}>{children}</div>
}

export function Spinner({ small = false, label }: { small?: boolean; label?: string }) {
  const size = small ? 'h-4 w-4 border-2' : 'h-8 w-8 border-[3px]'
  return (
    <span role="status" className="inline-flex items-center gap-3">
      <span className={`${size} animate-spin rounded-full border-muted/30 border-t-brand`} aria-hidden />
      <span className={label ? 'text-muted' : 'sr-only'}>{label ?? 'Loading'}</span>
    </span>
  )
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex min-h-40 items-center justify-center">
      <Spinner label={label} />
    </div>
  )
}

type Tone = 'info' | 'good' | 'warn' | 'bad'
const tones: Record<Tone, string> = {
  info: 'border-line bg-raised text-ink',
  good: 'border-good/40 bg-good/10 text-good',
  warn: 'border-warn/40 bg-warn/10 text-warn',
  bad: 'border-bad/40 bg-bad/10 text-bad',
}

export function Banner({ tone = 'info', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <div role={tone === 'bad' ? 'alert' : 'status'} className={`min-w-0 rounded-xl border px-4 py-3 text-sm [overflow-wrap:anywhere] ${tones[tone]}`}>
      {children}
    </div>
  )
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="flex flex-col items-center gap-4 py-10 text-center">
      <p className="text-muted">{message}</p>
      {onRetry && (
        <Button variant="secondary" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  )
}

export function EmptyState({ title, body, action }: { title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 py-12 text-center">
      <p className="text-lg font-semibold">{title}</p>
      {body && <p className="max-w-xs text-muted">{body}</p>}
      {action}
    </div>
  )
}

/**
 * A screen with a title bar; `back` shows a back arrow. On a tab screen (the app's top bar is above it) the title is the
 * page's first heading instead of a second bar.
 */
export function Page({
  title,
  back,
  children,
  footer,
}: {
  title?: string
  back?: boolean | string
  children: ReactNode
  footer?: ReactNode
}) {
  const navigate = useNavigate()
  const inTabShell = useContext(InTabShell)
  if (inTabShell && !back)
    return (
      <div className="flex flex-1 flex-col">
        <main className="flex min-w-0 flex-1 flex-col gap-4 px-4 pt-3 pb-4">
          {title && <h1 className="font-display text-xl font-bold [overflow-wrap:anywhere]">{title}</h1>}
          {children}
        </main>
        {footer && <PageFooter>{footer}</PageFooter>}
      </div>
    )
  return (
    <div className="flex flex-1 flex-col">
      {(title || back) && (
        <header className="sticky top-0 z-10 flex min-h-14 items-center gap-2 bg-surface px-2 shadow-bar">
          {back && (
            <button
              type="button"
              aria-label="Back"
              onClick={() => (typeof back === 'string' ? navigate(back) : navigate(-1))}
              className="flex h-11 w-11 items-center justify-center rounded-full text-xl hover:bg-raised"
            >
              ←
            </button>
          )}
          {title && <h1 className={`min-w-0 flex-1 py-2 font-display text-lg font-semibold [overflow-wrap:anywhere] ${back ? '' : 'px-2'}`}>{title}</h1>}
        </header>
      )}
      <main className="flex min-w-0 flex-1 flex-col gap-4 px-4 py-4">{children}</main>
      {footer && <PageFooter>{footer}</PageFooter>}
    </div>
  )
}

/**
 * A screen's pinned footer: above the bottom bar on the tabbed screens (Shell sets --tabbar-h), at the very bottom
 * elsewhere (sign-in); over the screen's content, under the bar (z-20) and sheets (z-30). Above the bar, the bar already
 * keeps clear of the phone's safe area, so Shell sets --footer-pb to a plain 0.75rem (0.5rem on a short screen);
 * elsewhere the footer keeps clear of it itself. Tighter at the top on a short screen too.
 */
function PageFooter({ children }: { children: ReactNode }) {
  return (
    <div className="sticky bottom-[var(--tabbar-h,0px)] z-10 border-t border-line bg-surface px-4 pt-3 short:pt-2 pb-[var(--footer-pb,max(0.75rem,env(safe-area-inset-bottom)))]">
      {children}
    </div>
  )
}

/** How long a sheet, or a step of it that acts, takes no tap: it opens under the finger of whoever opened it. */
const OPENING_MS = 500

/**
 * The dark ground behind a sheet. No pointer tap counts in the first half second (on the sheet or beside it), so the
 * second half of a double tap answers nothing; a tap that comes too soon lights up the sheet's edge. The keyboard and
 * screen readers (a click without a pointer) count at once. `step` starts the half second again.
 */
function Scrim({ onClose, step, children }: { onClose: () => void; step?: string; children: ReactNode }) {
  /** The step whose half second is over ('': the sheet's own); null: none yet */
  const [ready, setReady] = useState<string | null>(null)
  const opening = ready === null || (step !== undefined && ready !== step)
  const [tooSoon, setTooSoon] = useState(false)
  const early = useRef(true)
  useEffect(() => {
    if (!opening) {
      if (step === undefined) setReady('') // left the step: it counts anew the next time
      return
    }
    // From when it is on the screen, not from when it was made (a slow phone)
    let timer: ReturnType<typeof setTimeout> | undefined
    const frame = requestAnimationFrame(() => {
      timer = setTimeout(() => setReady(step ?? ''), OPENING_MS)
    })
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(timer)
    }
  }, [opening, step])
  useEffect(() => {
    if (!tooSoon) return
    const timer = setTimeout(() => setTooSoon(false), 700)
    return () => clearTimeout(timer)
  }, [tooSoon])
  return (
    <div
      data-opening={opening || undefined}
      data-too-soon={tooSoon || undefined}
      className="group/scrim fixed inset-0 z-30 flex items-end justify-center bg-scrim/60"
      onPointerDownCapture={() => {
        early.current = opening
      }}
      onClickCapture={(e) => {
        // A finger put down too soon and lifted later is still the opening tap's
        const held = e.detail > 0 && (opening || early.current)
        early.current = false
        if (!held) return
        e.preventDefault()
        e.stopPropagation()
        setTooSoon(true)
      }}
      onClick={onClose}
    >
      {children}
    </div>
  )
}

/** A panel that slides up over the screen, for confirmations. */
export function Sheet({
  open,
  title,
  onClose,
  children,
  step,
}: {
  open: boolean
  title: string
  onClose: () => void
  children: ReactNode
  /** The step it shows, only where one tap of it can't be taken back (see Scrim) */
  step?: string
}) {
  const panel = useRef<HTMLDivElement>(null)
  // The latest onClose, so a parent re-render (a new inline function) doesn't re-run the focus handling
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  }, [onClose])
  useEffect(() => {
    if (!open) return
    const before = document.activeElement as HTMLElement | null
    const focusable = () =>
      Array.from(panel.current?.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input, textarea, [tabindex="0"]') ?? [])
    focusable()[0]?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close.current()
      if (e.key !== 'Tab') return
      const list = focusable()
      if (!list.length) return
      const first = list[0]
      const last = list[list.length - 1]
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      before?.focus()
    }
  }, [open])
  if (!open) return null
  return (
    <Scrim onClose={onClose} step={step}>
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className="max-h-[calc(100dvh-0.5rem)] w-full max-w-lg overflow-y-auto overscroll-contain rounded-t-3xl border-t border-line bg-surface p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] group-data-[too-soon]/scrim:outline-3 group-data-[too-soon]/scrim:-outline-offset-3 group-data-[too-soon]/scrim:outline-brand"
      >
        <h2 className="mb-3 min-w-0 font-display text-lg font-semibold [overflow-wrap:anywhere]">{title}</h2>
        {children}
      </div>
    </Scrim>
  )
}

export function Chip({
  selected,
  children,
  onClick,
  disabled,
}: {
  selected: boolean
  children: ReactNode
  onClick: () => void
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      disabled={disabled}
      onClick={onClick}
      className={`min-h-11 shrink-0 rounded-xl border px-4 text-sm transition disabled:opacity-40 ${selected ? 'border-brand bg-brand-deep text-brand-deep-ink font-semibold' : 'border-line bg-surface text-ink hover:bg-raised'}`}
    >
      {children}
    </button>
  )
}

export function TextArea({
  label,
  hint,
  error,
  id,
  inputClassName = '',
  ...rest
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; hint?: string; error?: string; id: string; inputClassName?: string }) {
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-sm font-medium text-muted">
        {label}
      </label>
      <textarea
        id={id}
        rows={3}
        {...rest}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
        className={`rounded-xl border bg-surface px-4 py-3 text-base text-ink placeholder:text-muted/75 focus:border-brand focus:outline-none ${error ? 'border-bad' : 'border-edge'} ${inputClassName}`}
      />
      {error ? (
        <p id={`${id}-error`} className="text-sm text-bad">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-sm text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  )
}

const pillTones = {
  brand: 'bg-brand/15 text-link',
  good: 'bg-good/15 text-good',
  warn: 'bg-warn/15 text-warn',
  bad: 'bg-bad/15 text-bad',
  muted: 'bg-raised text-muted',
} as const

export function Pill({ tone, children }: { tone: keyof typeof pillTones; children: ReactNode }) {
  return <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${pillTones[tone]}`}>{children}</span>
}

/** An on/off switch with a visible label. */
export function Switch({
  label,
  checked,
  onChange,
  disabled,
}: {
  label: string
  checked: boolean
  onChange: (on: boolean) => void
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      // The edge is an inset ring, not a border, so the knob keeps the same 4px gap all round, on and off
      className={`relative h-8 w-14 shrink-0 rounded-full ring-1 ring-inset transition ${checked ? 'bg-brand ring-brand' : 'bg-raised ring-edge'} disabled:opacity-50`}
    >
      <span className={`absolute top-1 h-6 w-6 rounded-full transition ${checked ? 'left-7 bg-brand-ink' : 'left-1 bg-ink'}`} />
    </button>
  )
}
