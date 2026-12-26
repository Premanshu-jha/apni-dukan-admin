import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { adminApi, keys, useSalonShopPhotos } from '../../api/admin'
import type { ShopPhotoOff, TeamShopPhoto } from '../../api/types'
import { Photo } from '../../components/Photo'
import { Button, TextArea } from '../../components/ui'
import { ActSheet, Reasons } from './ActSheet'
import { Loaded, missing } from './common'
import { SHOP_PHOTO_OFF } from './words'

/** The salon's own photos, outside and inside, as customers see them now: one that isn't allowed is taken off, the salon stays live. */
export function ShopPhotos({ shopId, salonName, onDone, onOver }: { shopId: string; salonName: string; onDone: (text: string) => void; onOver: () => void }) {
  const photos = useSalonShopPhotos(shopId)
  const [asking, setAsking] = useState<{ photo: TeamShopPhoto; name: string } | null>(null)
  if (missing(photos.error)) return null // an older backend
  return (
    <>
      <h3 className="text-sm font-semibold">Outside and inside</h3>
      <Loaded query={photos}>
        {(list) =>
          list.length === 0 ? (
            <p className="text-sm text-muted">Customers see no photo of the salon itself.</p>
          ) : (
            <ul aria-label="Photos of the salon itself" className="grid grid-cols-2 gap-2">
              {list.map((p, i) => {
                const name = p.kind === 'FRONT' ? 'Outside' : `Inside ${list.slice(0, i + 1).filter((x) => x.kind !== 'FRONT').length}`
                return (
                  <li key={p.id} className="flex flex-col gap-2 text-sm">
                    <Photo url={p.url} label={`${name}, as customers see it`} />
                    <Button variant="danger" className="text-sm" aria-label={`Take it off: ${name}`} onClick={() => setAsking({ photo: p, name })}>
                      Take it off
                    </Button>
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

function OffSheet({ shopId, salonName, photo, name, onClose, onDone, onOver }: { shopId: string; salonName: string; photo: TeamShopPhoto; name: string; onClose: () => void; onDone: (text: string) => void; onOver: () => void }) {
  const [reason, setReason] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const qc = useQueryClient()
  return (
    <ActSheet
      title={`Take this photo off? ${name}`}
      yes="Take it off"
      danger
      disabled={!reason || !note.trim()}
      onClose={onClose}
      onOver={onOver}
      run={async () => {
        await adminApi.takeShopPhotoOff(shopId, photo.id, reason as ShopPhotoOff, note.trim())
        // The business page shows the photo as sent back, and has a new version
        void qc.invalidateQueries({ queryKey: keys.shop(shopId) })
        onDone(`${salonName}: the photo is off. The owner is asked for a new one, and the salon stays live.`)
      }}
    >
      <p className="text-sm text-muted">{salonName}. Off at once in the app, on the web page within about a minute. The salon stays live without it until a new one is approved.</p>
      <Reasons legend="Why? The owner is told." options={SHOP_PHOTO_OFF} value={reason} onChange={setReason} />
      <TextArea id="shop-photo-note" label="Who told us, or what we saw (required, our team only)" hint="For example: Email, CLZ-1042" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
    </ActSheet>
  )
}
