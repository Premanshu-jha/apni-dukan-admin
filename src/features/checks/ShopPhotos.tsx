import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { adminApi, keys, useSalonShopPhotos } from '../../api/admin'
import type { ShopPhotoOff, TeamShopPhoto } from '../../api/types'
import { Photo, ProcedureLink } from '../../components/Photo'
import { Button, TextArea } from '../../components/ui'
import { ActSheet, Reasons } from './ActSheet'
import { Loaded, missing } from './common'
import { LOCK_ASK } from '../cards/words'
import { keptWords, SHOP_PHOTO_OFF } from './words'

/** The salon's own photos, outside and inside: one that isn't allowed is taken off (the salon stays live) or locked. */
export function ShopPhotos({ shopId, salonName, onDone, onOver }: { shopId: string; salonName: string; onDone: (text: string) => void; onOver: () => void }) {
  const photos = useSalonShopPhotos(shopId)
  const [asking, setAsking] = useState<{ photo: TeamShopPhoto; name: string; lock: boolean } | null>(null)
  if (missing(photos.error)) return null // an older backend
  return (
    <>
      <h3 className="text-sm font-semibold">Outside and inside</h3>
      <Loaded query={photos}>
        {(list) =>
          list.length === 0 ? (
            <p className="text-sm text-muted">No photo of the salon itself.</p>
          ) : (
            <ul aria-label="Photos of the salon itself" className="grid grid-cols-2 gap-2">
              {list.map((p, i) => {
                const name = p.kind === 'FRONT' ? 'Outside' : `Inside ${list.slice(0, i + 1).filter((x) => x.kind !== 'FRONT').length}`
                // An older backend lists only what customers see, and can't lock one
                const newer = p.shown !== undefined
                const shown = p.shown ?? true
                const gone = p.locked === true || Boolean(p.keptUntil)
                return (
                  <li key={p.id} className="flex flex-col gap-2 text-sm">
                    {newer && <p className="font-semibold">{name}: {shown ? 'customers see it' : "customers don't see it"}</p>}
                    {gone ? (
                      <p className="rounded-xl border border-dashed border-line p-3 text-center">{p.locked ? 'Locked: nobody can open it.' : keptWords(p.keptUntil!)}</p>
                    ) : (
                      // One customers don't see waits for us or was refused: it waits for a tap
                      <Photo url={p.url} label={shown ? `${name}, as customers see it` : name} covered={!shown} small />
                    )}
                    {shown && !gone && (
                      <Button variant="danger" className="text-sm" aria-label={`Take it off: ${name}`} onClick={() => setAsking({ photo: p, name, lock: false })}>
                        Take it off
                      </Button>
                    )}
                    {newer && !p.locked && (
                      <Button variant="ghost" className="text-sm" aria-label={`Lock it: ${name}`} onClick={() => setAsking({ photo: p, name, lock: true })}>
                        Lock it
                      </Button>
                    )}
                  </li>
                )
              })}
            </ul>
          )
        }
      </Loaded>
      {asking && (
        <OffSheet
          shopId={shopId}
          salonName={salonName}
          {...asking}
          onClose={() => setAsking(null)}
          onDone={(text) => {
            setAsking(null)
            onDone(text)
          }}
          onOver={() => {
            setAsking(null)
            onOver()
          }}
        />
      )}
    </>
  )
}

function OffSheet({ shopId, salonName, photo, name, lock, onClose, onDone, onOver }: { shopId: string; salonName: string; photo: TeamShopPhoto; name: string; lock: boolean; onClose: () => void; onDone: (text: string) => void; onOver: () => void }) {
  const [reason, setReason] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const qc = useQueryClient()
  return (
    <ActSheet
      title={lock ? `Lock this photo away? ${name}` : `Take this photo off? ${name}`}
      yes={lock ? 'Yes, lock it' : 'Take it off'}
      danger
      disabled={(!lock && !reason) || !note.trim()}
      onClose={onClose}
      onOver={onOver}
      run={async () => {
        if (lock) await adminApi.lockShopPhoto(shopId, photo.id, note.trim())
        else await adminApi.takeShopPhotoOff(shopId, photo.id, reason as ShopPhotoOff, note.trim())
        // The business page shows the photo as sent back, and has a new version
        void qc.invalidateQueries({ queryKey: keys.shop(shopId) })
        void qc.invalidateQueries({ queryKey: keys.salonPage(shopId, 'shop-photos') })
        onDone(lock ? `${salonName}: the photo is locked away. The super admins are told.` : `${salonName}: the photo is off. The owner is asked for a new one, and the salon stays live.`)
      }}
    >
      {lock ? (
        <>
          <p className="text-sm text-muted">{salonName}. {LOCK_ASK} The salon gets no message; its app asks for another photo.</p>
          <ProcedureLink className="self-start" />
        </>
      ) : (
        <>
          <p className="text-sm text-muted">{salonName}. Off at once in the app, on the web page within about a minute. The salon stays live without it until a new one is approved.</p>
          <Reasons legend="Why? The owner is told." options={SHOP_PHOTO_OFF} value={reason} onChange={setReason} />
        </>
      )}
      <TextArea id="shop-photo-note" label="Who told us, or what we saw (required, our team only)" hint="For example: Email, CLZ-1042" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
    </ActSheet>
  )
}
