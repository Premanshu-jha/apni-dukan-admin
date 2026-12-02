import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { type InfiniteData, useQueryClient } from '@tanstack/react-query'
import { explain, fieldError, isApiError } from '../../api/errors'
import { kiranaApi, kiranaKeys, useCatalogue } from '../../api/kirana'
import type { CatalogueEdit, CatalogueItem, CataloguePage } from '../../api/types'
import { Banner, Button, Card, Field, Page, Sheet } from '../../components/ui'
import { useDebounced } from '../../lib/useDebounced'
import { ListState, ShowMore, rupees } from './common'

/** The edit form's text, as typed. `mrp` in rupees ("45" or "45.50"). */
export interface CatalogueForm {
  name: string
  brand: string
  size: string
  mrp: string
  category: string
}

export function formOf(item: CatalogueItem): CatalogueForm {
  return {
    name: item.name,
    brand: item.brand ?? '',
    size: item.size ?? '',
    mrp: item.mrpPaise === null ? '' : String(item.mrpPaise / 100),
    category: item.category ?? '',
  }
}

type FormErrors = Partial<Record<keyof CatalogueForm, string>>

const letters = (s: string) => (s.match(/\p{L}|\p{Nd}/gu) ?? []).length

/** An optional text: blank clears it; else at least 2 letters or digits and at most `max` (TextCleaner's rule). */
function optionalProblem(value: string, max: number): string | undefined {
  const t = value.trim()
  if (!t) return undefined
  if (letters(t) < 2) return 'Use at least 2 letters or digits, or leave it empty'
  if ([...t].length > max) return `At most ${max} letters`
  return undefined
}

/**
 * The PATCH for what changed (CatalogueEdit: a field left out is kept, "" clears brand, size or category), or the
 * problems to show on the fields first, by the backend's rules: name 2–100, brand ≤ 60, size ≤ 30, category ≤ 40,
 * MRP more than ₹0 and at most ₹1,00,000 (it can be changed, not removed). Nothing changed: an empty change.
 */
export function catalogueEdit(item: CatalogueItem, form: CatalogueForm): { body: CatalogueEdit; changed: boolean } | { errors: FormErrors } {
  const errors: FormErrors = {}
  const name = form.name.trim()
  if (letters(name) < 2 || [...name].length > 100) errors.name = 'Use 2 to 100 letters'
  const brand = optionalProblem(form.brand, 60)
  if (brand) errors.brand = brand
  const size = optionalProblem(form.size, 30)
  if (size) errors.size = size
  const category = optionalProblem(form.category, 40)
  if (category) errors.category = category
  const mrpText = form.mrp.trim().replace(/^₹\s*/, '').replace(/,/g, '')
  let mrpPaise: number | null = item.mrpPaise
  if (!mrpText) {
    if (item.mrpPaise !== null) errors.mrp = 'The MRP can be changed, not removed'
  } else if (!/^\d+(\.\d{1,2})?$/.test(mrpText)) {
    errors.mrp = 'Type the MRP in rupees, like 45 or 45.50'
  } else {
    mrpPaise = Math.round(Number(mrpText) * 100)
    if (mrpPaise < 1) errors.mrp = 'The MRP must be more than ₹0'
    else if (mrpPaise > 10_000_000) errors.mrp = 'The MRP can be at most ₹1,00,000'
  }
  if (Object.keys(errors).length) return { errors }
  const body: CatalogueEdit = { version: item.version }
  if (name !== item.name) body.name = name
  if (form.brand.trim() !== (item.brand ?? '')) body.brand = form.brand.trim()
  if (form.size.trim() !== (item.size ?? '')) body.size = form.size.trim()
  if (form.category.trim() !== (item.category ?? '')) body.category = form.category.trim()
  if (mrpPaise !== null && mrpPaise !== item.mrpPaise) body.mrpPaise = mrpPaise
  return { body, changed: Object.keys(body).length > 1 }
}

/**
 * /kirana/catalogue (super admins): the shared catalogue by name, 50 a page ("Show more items"), searched by a
 * name's words or a barcode's start. Edit corrects an item for every shop's scan (the shops' own products keep their
 * names); the backend's field reasons show on the fields.
 */
export function Catalogue() {
  // ?q= from another screen (a GS1 lookup's barcode, say) starts the search
  const [params] = useSearchParams()
  const [text, setText] = useState(() => params.get('q') ?? '')
  const q = useDebounced(text.trim(), 400)
  const list = useCatalogue(q)
  const rows = list.data?.pages.flatMap((p) => p.items) ?? []
  const [editing, setEditing] = useState<CatalogueItem | null>(null)
  const [notice, setNotice] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null)

  return (
    <Page title="Catalogue" back="/kirana">
      <form role="search" onSubmit={(e) => e.preventDefault()}>
        <Field
          id="catalogue-search"
          label="Find an item"
          placeholder="A name, or a barcode's first digits"
          autoComplete="off"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </form>
      {notice && <Banner tone={notice.tone}>{notice.text}</Banner>}
      <ListState query={list} empty={q ? `Nothing matches "${q}"` : 'The catalogue is empty'} count={rows.length}>
        <ul aria-label="Catalogue items" className={`flex flex-col gap-2 ${list.isPlaceholderData ? 'opacity-50' : ''}`} aria-busy={list.isPlaceholderData}>
          {rows.map((item) => (
            <li key={item.id}>
              <Card className="flex flex-col gap-1">
                <div className="flex items-start justify-between gap-3">
                  <p className="min-w-0 font-semibold [overflow-wrap:anywhere]">{item.name}</p>
                  <Button
                    variant="secondary"
                    className="min-h-11 shrink-0 text-sm"
                    aria-label={`Edit ${item.name}`}
                    onClick={() => {
                      setNotice(null)
                      setEditing(item)
                    }}
                  >
                    Edit
                  </Button>
                </div>
                <p className="text-sm text-muted [overflow-wrap:anywhere]">
                  {[item.brand, item.size, item.unit === 'KG' ? 'sold by weight' : null, item.mrpPaise !== null ? `MRP ${rupees(item.mrpPaise)}` : 'No MRP', item.category]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
                <p className="font-mono text-xs text-muted [overflow-wrap:anywhere]">
                  {item.codes.length ? item.codes.join(', ') : 'No barcode yet'}
                </p>
              </Card>
            </li>
          ))}
        </ul>
        <ShowMore query={list} label="Show more items" />
      </ListState>
      {editing && (
        <EditSheet
          item={editing}
          onClose={() => setEditing(null)}
          onDone={(n) => {
            setEditing(null)
            setNotice(n)
          }}
        />
      )}
    </Page>
  )
}

function EditSheet({
  item,
  onClose,
  onDone,
}: {
  item: CatalogueItem
  onClose: () => void
  onDone: (notice: { tone: 'good' | 'bad'; text: string }) => void
}) {
  const qc = useQueryClient()
  // What the edit is checked against: the item as opened, or as someone else saved it meanwhile (CATALOGUE_CHANGED)
  const [base, setBase] = useState<CatalogueItem>(item)
  const [changedMeanwhile, setChangedMeanwhile] = useState(false)
  const [form, setForm] = useState<CatalogueForm>(() => formOf(item))
  const [checked, setChecked] = useState<FormErrors>({})
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)

  const set = (k: keyof CatalogueForm) => (e: { target: { value: string } }) => {
    setForm((f) => ({ ...f, [k]: e.target.value }))
    setChecked((c) => ({ ...c, [k]: undefined }))
    setError(null)
  }
  // The backend's reason for a field, else the app's own check
  const on = (k: keyof CatalogueForm, field: string = k) => checked[k] ?? fieldError(error, field)

  async function save() {
    if (busy) return
    // What this admin changed is judged against the item as they opened it (a field they left alone is never sent,
    // even after someone else changed it meanwhile); the version is the newest one read
    const out = catalogueEdit(item, form)
    if ('errors' in out) {
      setChecked(out.errors)
      return
    }
    if (!out.changed) {
      onDone({ tone: 'good', text: 'Nothing changed.' })
      return
    }
    setBusy(true)
    setError(null)
    try {
      const saved = await kiranaApi.editCatalogue(base.id, { ...out.body, version: base.version })
      // The saved item (its new version) in every list at once: a failed re-read never leaves the old version, whose
      // next edit would be refused as "someone changed it"
      qc.setQueriesData<InfiniteData<CataloguePage>>({ queryKey: kiranaKeys.catalogue }, (old) =>
        old ? { ...old, pages: old.pages.map((pg) => ({ ...pg, items: pg.items.map((x) => (x.id === saved.id ? saved : x)) })) } : old,
      )
      void qc.invalidateQueries({ queryKey: kiranaKeys.catalogue })
      onDone({ tone: 'good', text: `Saved "${saved.name}". Every shop's scan shows it from now on.` })
    } catch (e) {
      if (isApiError(e, 'CATALOGUE_CHANGED')) {
        // Someone saved it meanwhile: what they saved is read, what was typed here stays, and Save is tapped again
        const newer = await kiranaApi
          .catalogue(base.codes[0] ?? base.name, null)
          .then((pg) => pg.items.find((x) => x.id === base.id))
          .catch(() => undefined)
        void qc.invalidateQueries({ queryKey: kiranaKeys.catalogue })
        if (newer) {
          setBase(newer)
          setChangedMeanwhile(true)
          setBusy(false)
          return
        }
      }
      if (isApiError(e, 'CATALOGUE_CHANGED') || isApiError(e, 'CATALOGUE_NOT_FOUND')) {
        await qc.invalidateQueries({ queryKey: kiranaKeys.catalogue })
        onDone({ tone: 'bad', text: `"${item.name}": ${explain(e)}` })
        return
      }
      setError(e)
      setBusy(false)
    }
  }

  const fieldsWithErrors = ['name', 'brand', 'size', 'mrpPaise', 'category']
  const otherError = error !== null && !fieldsWithErrors.some((f) => fieldError(error, f))

  return (
    <Sheet open title={`Edit ${item.name}`} onClose={busy ? () => {} : onClose}>
      <form
        className="flex max-h-[70vh] flex-col gap-3 overflow-y-auto"
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <p className="text-sm text-muted">Every shop&apos;s scan shows these details. The shops&apos; own products keep their names.</p>
        {changedMeanwhile && (
          <Banner tone="warn">
            Someone saved this item after you opened it. It now reads:{' '}
            <span className="font-semibold [overflow-wrap:anywhere]">
              {[base.name, base.brand, base.size, base.mrpPaise !== null ? `MRP ${rupees(base.mrpPaise)}` : null, base.category].filter(Boolean).join(' · ')}
            </span>
            . What you typed is still here: check it, then Save again.
          </Banner>
        )}
        <Field id="cat-name" label="Name" value={form.name} onChange={set('name')} error={on('name')} />
        <Field id="cat-brand" label="Brand (optional)" value={form.brand} onChange={set('brand')} error={on('brand')} />
        <Field id="cat-size" label="Size (optional)" placeholder="500 g, 1 L" value={form.size} onChange={set('size')} error={on('size')} />
        <Field id="cat-mrp" label="MRP in ₹" inputMode="decimal" value={form.mrp} onChange={set('mrp')} error={on('mrp', 'mrpPaise')} />
        <Field id="cat-category" label="Category (optional)" value={form.category} onChange={set('category')} error={on('category')} />
        {otherError && <Banner tone="bad">{explain(error)}</Banner>}
        <Button type="submit" busy={busy}>
          Save
        </Button>
        <Button variant="secondary" disabled={busy} onClick={onClose}>
          Cancel
        </Button>
      </form>
    </Sheet>
  )
}
