import { useEffect, useRef, useState } from 'react'
import { clock, lengthWords } from './thread'

/** A link is used again for this long (it works for at least 15 minutes); then Play takes the newest. */
const LINK_MS = 10 * 60_000

/** Only one voice message plays at a time. */
let playing: HTMLAudioElement | null = null

/**
 * A voice message: Play or Pause, how far it is (tap or arrow keys to move), its length as the backend read it (a phone's
 * recording often doesn't say). The ticket is read again every few seconds with new links: the one playing keeps its own.
 */
export function VoicePlayer({ url, downloadUrl, seconds }: { url: string; downloadUrl?: string | null; seconds: number }) {
  const audio = useRef<HTMLAudioElement>(null)
  const linkFrom = useRef(0)
  const [on, setOn] = useState(false)
  const [at, setAt] = useState(0)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const a = audio.current
    return () => {
      a?.pause()
      if (playing === a) playing = null
    }
  }, [])

  async function toggle() {
    const a = audio.current
    if (!a) return
    if (!a.paused) {
      a.pause()
      return
    }
    // The first time, after a failure, or when the link has got old: the link as it is now
    if (failed || Date.now() - linkFrom.current > LINK_MS) {
      a.src = url
      linkFrom.current = Date.now()
      if (at > 0 && at < seconds) a.currentTime = at
      setFailed(false)
    }
    if (playing && playing !== a) playing.pause()
    playing = a
    try {
      await a.play()
    } catch (e) {
      // Paused before it began (a second tap): not a failure
      if (!(e instanceof DOMException && e.name === 'AbortError')) setFailed(true)
    }
  }

  function seek(to: number) {
    setAt(to)
    if (audio.current?.getAttribute('src')) audio.current.currentTime = to
  }

  return (
    <div className="flex flex-col gap-1" role="group" aria-label={`Voice message, ${lengthWords(seconds)}`}>
      <audio
        ref={audio}
        preload="none"
        onPlay={() => setOn(true)}
        onPause={() => setOn(false)}
        onEnded={() => {
          setOn(false)
          setAt(0)
        }}
        onTimeUpdate={(e) => setAt(e.currentTarget.currentTime)}
        onError={() => {
          setOn(false)
          setFailed(true)
        }}
      />
      <div className="flex items-center gap-3">
        <button
          type="button"
          aria-label={on ? 'Pause' : 'Play'}
          onClick={() => void toggle()}
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-brand text-brand-ink"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="currentColor">
            {on ? <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" /> : <path d="M8 5v14l11-7z" />}
          </svg>
        </button>
        <input
          type="range"
          aria-label="Where it is"
          aria-valuetext={`${clock(at)} of ${clock(seconds)}`}
          min={0}
          max={Math.max(1, seconds)}
          step={1}
          value={Math.min(at, seconds)}
          onChange={(e) => seek(Number(e.target.value))}
          className="h-11 min-w-0 flex-1 accent-brand"
        />
        <span className="shrink-0 text-sm tabular-nums">{on || at > 0 ? `${clock(at)} / ${clock(seconds)}` : clock(seconds)}</span>
      </div>
      {failed && (
        <p role="alert" className="text-sm text-bad">
          It couldn&apos;t be played here. Tap Play to try again
          {downloadUrl ? (
            <>
              , or{' '}
              <a href={downloadUrl} className="inline-flex min-h-9 items-center text-link underline">
                download it
              </a>
            </>
          ) : null}
          .
        </p>
      )}
    </div>
  )
}
