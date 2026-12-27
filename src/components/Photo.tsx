import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { PROCEDURE } from '../lib/links'
import { isOldLink, NOT_READ, sawLink, useReadAgain } from '../lib/pictureAge'
import { useWhenHidden } from '../lib/useWhenHidden'
import { Button } from './ui'

/**
 * Set around a salon's page (or its cards) while anything of it is reported: every photo inside waits for a tap. `checking`:
 * we don't know yet, so nothing loads and there is nothing to tap; `unknown`: we couldn't find out, so it waits for a tap. `wait`: nothing is reported, and every photo still waits (a salon's page: a
 * report by email may not be written down yet).
 */
export const CoverPhotos = createContext<boolean | 'checking' | 'unknown' | 'wait'>(false)

/** The written procedure, in a tab of its own: what was typed or open here stays. */
export function ProcedureLink({ className = '' }: { className?: string }) {
  return (
    <a href={PROCEDURE} target="_blank" rel="noreferrer" className={`inline-flex min-h-11 items-center justify-center font-semibold text-link underline ${className}`}>
      Serious photos: what to do
    </a>
  )
}

/** In a photo's place until it is tapped: no picture is asked for before that. */
export function Cover({ why, name, busy = false, small = false, onShow, focus = false, className = '', children }: { why: string; name: string; busy?: boolean; small?: boolean; onShow: () => void; focus?: boolean; className?: string; children?: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  // Back over a picture that was closed: the focus stays in its place
  useEffect(() => {
    if (focus) box.current?.focus()
  }, [focus])
  return (
    <div ref={box} tabIndex={-1} className={`flex flex-col items-center justify-center gap-2 rounded-xl bg-raised text-center text-sm ${small ? 'p-2' : 'p-4'} ${className}`}>
      <p>{why}</p>
      {!small && (
        <>
          <p className="font-semibold text-warn">If it may show a child in a sexual way, don't open it: lock it, and follow the written procedure.</p>
          <ProcedureLink />
        </>
      )}
      <Button variant="secondary" className="text-sm" busy={busy} aria-label={`Show ${name}`} onClick={onShow}>
        Show it
      </Button>
      {children}
    </div>
  )
}

/**
 * A picture full screen, inside the page (never a tab of its own, which would keep its link in the history). Focus stays
 * on Close (the only control), Escape closes from anywhere, and focus goes back to what opened it.
 */
export function Viewer({ url, label, onClose }: { url: string; label: string; onClose: () => void }) {
  const close = useRef<HTMLButtonElement>(null)
  const done = useRef(onClose)
  useEffect(() => {
    done.current = onClose
  })
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    close.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        done.current()
      } else if (e.key === 'Tab') {
        e.preventDefault()
        close.current?.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      if (opener?.isConnected) opener.focus()
    }
  }, [])
  return (
    <div role="dialog" aria-modal="true" aria-label={label} className="fixed inset-0 z-50 flex flex-col bg-scrim/95" onClick={onClose}>
      <div className="flex items-center justify-between p-2">
        <p className="min-w-0 px-2 font-semibold [overflow-wrap:anywhere]">{label}</p>
        <button ref={close} type="button" onClick={onClose} className="min-h-12 rounded-xl px-4 text-ink hover:bg-raised">
          Close
        </button>
      </div>
      <img src={url} alt={`${label}, large`} className="min-h-0 flex-1 object-contain" />
    </div>
  )
}

/**
 * A photo from the backend (its link lasts a few minutes). Tap to see it full screen. A link that has run out
 * says so instead of showing a broken image.
 */
export function Photo({
  url,
  label,
  className = '',
  whole = false,
  covered = false,
  small = false,
  onClosed,
  held = false,
}: {
  url: string | null
  label: string
  className?: string
  whole?: boolean
  /** Reported, or may show a child: nothing loads until it is tapped. */
  covered?: boolean
  /** A thumbnail's cover: the words and the button only. */
  small?: boolean
  /** The owner of a picture that was behind a cover takes it away: after closing it, or with the page out of sight */
  onClosed?: () => void
  /** Its link came from "Show it" and no read of the page renews it: when old, it goes back behind "Show it" */
  held?: boolean
}) {
  const all = useContext(CoverPhotos)
  // The file that was tapped (its link without the signature, which is new with every read): another file is covered again
  const [tapped, setTapped] = useState<string | null>(null)
  const file = url?.split('?')[0] ?? null
  const unseen = (covered || all !== false) && file !== null && tapped !== file
  const [open, setOpen] = useState(false)
  const [broken, setBroken] = useState<string | null>(null)
  const thumb = useRef<HTMLButtonElement>(null)
  const [again, setAgain] = useState(false)

  // What was behind a cover goes back behind it, and the picture is taken out of the page
  const drop = () => {
    setOpen(false)
    if (tapped !== null) {
      setTapped(null)
      setAgain(true)
    }
    onClosed?.()
  }
  useWhenHidden(drop)

  useEffect(() => {
    if (url) sawLink(url)
  }, [url])
  const { readAgain, reading, failed } = useReadAgain()
  /** Before a picture opens: a page older than 10 minutes is read again. */
  async function opening(then: () => void) {
    if (!url || !isOldLink(url)) return then()
    if (held) return drop()
    if (await readAgain()) then()
  }
  const notRead = failed && (
    <p role="alert" className="text-sm font-semibold text-bad">
      {NOT_READ}
    </p>
  )

  // "Show it" goes once it is tapped: the picture gets the focus
  useEffect(() => {
    if (tapped) thumb.current?.focus()
  }, [tapped])

  if (!url) {
    return (
      <div className={`flex aspect-[4/3] items-center justify-center rounded-xl border border-dashed border-line p-2 text-center text-sm text-muted ${className}`}>
        No {label.toLowerCase()}
      </div>
    )
  }
  if (unseen && all === 'checking' && !covered) {
    return <div className={`flex aspect-[4/3] items-center justify-center rounded-xl bg-raised p-2 text-center text-sm text-muted ${className}`}>Checking for reports…</div>
  }
  if (unseen) {
    const why = covered || all === true ? 'Covered: something here was reported, or may show a child.' : all === 'wait' ? 'Covered until you tap.' : "Covered: we couldn't check whether a photo here is reported."
    const show = () =>
      void opening(() => {
        setAgain(false)
        setTapped(file)
      })
    return (
      <Cover why={why} name={label} small={small} focus={again} busy={reading} className={className} onShow={show}>
        {notRead}
      </Cover>
    )
  }
  if (broken === url) {
    return (
      <div className={`flex aspect-[4/3] items-center justify-center rounded-xl border border-line p-2 text-center text-sm text-muted ${className}`}>
        <span>
          {label}: the link ran out.{' '}
          <button type="button" className="font-semibold text-link underline" onClick={() => window.location.reload()}>
            Reload
          </button>
        </span>
      </div>
    )
  }
  return (
    <>
      <button
        ref={thumb}
        type="button"
        onClick={() => void opening(() => setOpen(true))}
        aria-busy={reading || undefined}
        aria-label={`${label}, tap to enlarge`}
        className={`block w-full overflow-hidden rounded-xl border border-line ${className}`}
      >
        <img src={url} alt={label} onError={() => setBroken(url)} className={`aspect-[4/3] w-full bg-raised ${whole ? 'object-contain' : 'object-cover'}`} />
      </button>
      {notRead}
      {open && <Viewer url={url} label={label} onClose={drop} />}
    </>
  )
}
