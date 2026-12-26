import { useContext } from 'react'
import type { PhotoBack, ShopPhoto } from '../../api/types'
import { CoverPhotos, Photo } from '../../components/Photo'
import { Button, Chip, Pill } from '../../components/ui'
import { PHOTO_REASON_LABELS, PHOTO_REASONS } from '../../lib/labels'
import { INSIDE_MAX, INSIDE_MIN, type Marks, PHOTO_REASONS_MAX, photoLabel, toggleMark, toggleReason } from './photoChecks'

/** What the app says about the camera: our team weighs it, nothing is decided by it. */
export function CameraClaim({ fromCamera }: { fromCamera: boolean | null | undefined }) {
  if (fromCamera === undefined) return null
  return (
    <p className={`text-xs ${fromCamera === false ? 'text-warn' : 'text-muted'}`}>
      {fromCamera === null
        ? "The app didn't say which camera"
        : fromCamera
          ? "App says: its own camera"
          : "App says: not its own camera"}
    </p>
  )
}

/**
 * A salon's photos, each on its own: nothing to tap on a good one; "Send back" opens what is wrong with it. The owner takes
 * only those again. `onMarks` missing: nobody can decide now (not waiting, or closed).
 */
export function PhotoChecks({ photos, marks, onMarks }: { photos: ShopPhoto[]; marks: Marks; onMarks?: (m: Marks) => void }) {
  const inside = photos.filter((p) => p.kind === 'INSIDE').length
  return (
    <section aria-labelledby="photos" className="flex flex-col gap-2">
      <h2 id="photos" className="font-semibold">Photos</h2>
      <p className="text-sm text-muted">Customers see the front and inside ones once you approve. The owner&apos;s is only for our team.</p>
      <ul className="flex flex-col gap-2">
        {photos.map((p) => {
          const label = photoLabel(photos, p)
          const reasons = marks[p.id]
          const back = reasons !== undefined
          return (
            <li key={p.id} data-testid={`photo-${p.id}`} className={`flex flex-col gap-2 rounded-2xl border bg-surface p-3 ${back ? 'border-warn/60' : 'border-line'}`}>
              <div className="flex items-center gap-3">
                <Photo url={p.url} label={label} className="!w-28 shrink-0" covered={p.reasons.includes('NOT_ALLOWED')} small />
                <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
                  <p className="font-semibold [overflow-wrap:anywhere]">{label}</p>
                  {back ? (
                    <p className="text-sm text-warn">Goes back to the owner</p>
                  ) : p.state === 'OK' ? (
                    <Pill tone="good">Approved</Pill>
                  ) : p.state === 'SENT_BACK' ? (
                    <p className="text-sm text-warn">Sent back: {p.reasons.map((r) => PHOTO_REASON_LABELS[r] ?? r).join(', ')}</p>
                  ) : null}
                  <CameraClaim fromCamera={p.fromCamera} />
                </div>
                {onMarks && (
                  <Button
                    variant="secondary"
                    className="shrink-0 !px-3 text-sm"
                    aria-label={back ? `Undo: ${label} doesn't go back` : `Send back: ${label}`}
                    onClick={() => onMarks(toggleMark(marks, p))}
                  >
                    {back ? 'Undo' : 'Send back'}
                  </Button>
                )}
              </div>
              {back && onMarks && (
                <fieldset>
                  <legend className="mb-2 text-sm font-medium text-muted">
                    What is wrong? The owner reads this in their language.{PHOTO_REASONS[p.kind].length > PHOTO_REASONS_MAX && ` Up to ${PHOTO_REASONS_MAX}.`}
                  </legend>
                  <div className="flex flex-wrap gap-2">
                    {PHOTO_REASONS[p.kind].map((r) => (
                      <Chip
                        key={r}
                        selected={reasons.includes(r)}
                        disabled={!reasons.includes(r) && reasons.length >= PHOTO_REASONS_MAX}
                        onClick={() => onMarks(toggleReason(marks, p, r))}
                      >
                        {PHOTO_REASON_LABELS[r]}
                      </Chip>
                    ))}
                  </div>
                </fieldset>
              )}
            </li>
          )
        })}
      </ul>
      {inside < INSIDE_MIN && <p className="text-sm text-warn">No inside photos: the app asks for at least 1. Ask for one with Inside photos missing or unclear.</p>}
      {inside > INSIDE_MAX && (
        <p className="text-sm text-muted">
          {inside} inside photos, from before the limit of {INSIDE_MAX}: they stay. Customers see the first {INSIDE_MAX}.
        </p>
      )}
    </section>
  )
}

/** In the Send back sheet: the photos that go back, each with its reasons. */
export function PhotosGoingBack({ photos, back }: { photos: ShopPhoto[]; back: PhotoBack[] }) {
  const cover = useContext(CoverPhotos)
  return (
    <ul aria-label="Photos that go back" className="flex flex-col gap-2">
      {back.map((b) => {
        const p = photos.find((x) => x.id === b.photoId)!
        return (
          <li key={b.photoId} className="flex items-center gap-3 rounded-xl border border-warn/60 bg-bg p-2">
            {p.url && cover === false && !p.reasons.includes('NOT_ALLOWED') && <img src={p.url} alt="" className="h-14 w-20 shrink-0 rounded-lg object-cover" />}
            <div className="min-w-0">
              <p className="font-semibold">{photoLabel(photos, p)}</p>
              <p className={`text-sm ${b.reasons.length ? 'text-warn' : 'text-bad'}`}>
                {b.reasons.length ? b.reasons.map((r) => PHOTO_REASON_LABELS[r]).join(', ') : "Say what is wrong with it first: close this and choose a reason"}
              </p>
            </div>
          </li>
        )
      })}
    </ul>
  )
}
