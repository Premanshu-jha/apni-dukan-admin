import { useRef, useState } from 'react'
import { Link } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { explain, isNetwork } from '../../api/errors'
import { IMPORT_MAX_BYTES, kiranaApi, kiranaKeys } from '../../api/kirana'
import type { KiranaImportResult } from '../../api/types'
import { Banner, Button, Card, Page } from '../../components/ui'

/** "1.4 MB", "820 KB" (rounded up: a file just over 2 MB never reads "2.0 MB"). */
export function fileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(Math.ceil((bytes / (1024 * 1024)) * 10) / 10).toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

/** Why this file can't be sent, checked before sending (the backend's IMPORT_MAX_BYTES); null when it can. */
export function importFileProblem(file: { size: number }): string | null {
  if (file.size === 0) return 'This file is empty. Choose the CSV file again.'
  if (file.size > IMPORT_MAX_BYTES) return `This file is ${fileSize(file.size)}: at most 2 MB at a time. Split it into smaller files and import each.`
  return null
}

/**
 * /kirana/import (super admins): a distributor's product master as CSV (at most 2 MB, checked before sending). The
 * result says how many rows were read, added, confirmed and sent to review, and lists every bad row the backend
 * listed (it lists the first 200 and counts the rest: that is said).
 */
export function Import() {
  const qc = useQueryClient()
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [result, setResult] = useState<{ name: string; r: KiranaImportResult } | null>(null)
  const problem = file ? importFileProblem(file) : null

  async function send() {
    if (!file || problem || busy) return
    setBusy(true)
    setError(null)
    try {
      const r = await kiranaApi.importMaster(file)
      setResult({ name: file.name, r })
      setFile(null)
      if (input.current) input.current.value = ''
      // New barcodes, and maybe new reviews
      await qc.invalidateQueries({ queryKey: kiranaKeys.catalogue })
      if (r.reviews > 0) await qc.invalidateQueries({ queryKey: kiranaKeys.reviews })
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Page title="Import a product master" back="/kirana">
      <Card className="flex flex-col gap-3">
        <p className="text-sm text-muted">
          A CSV file from a distributor, at most 2 MB and 5,000 rows. The first row names the columns: <strong>barcode</strong> and{' '}
          <strong>name</strong> are needed; brand, size, mrp, category, pack and unit are used when there. Each good row&apos;s barcode is trusted for
          every shop. A barcode the catalogue has as a different product goes to Catalogue reviews.
        </p>
        <label htmlFor="import-file" className="text-sm font-medium text-muted">
          CSV file
        </label>
        <input
          ref={input}
          id="import-file"
          type="file"
          accept=".csv,text/csv"
          disabled={busy}
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? 'import-file-error' : undefined}
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null)
            setError(null)
          }}
          className="min-h-12 rounded-xl border border-line bg-surface px-4 py-3 text-sm text-ink file:mr-3 file:rounded-lg file:border-0 file:bg-raised file:px-3 file:py-1 file:text-ink"
        />
        {file && !problem && (
          <p className="text-sm [overflow-wrap:anywhere]">
            {file.name} · {fileSize(file.size)}
          </p>
        )}
        {problem && (
          <p id="import-file-error" role="alert" className="text-sm text-bad [overflow-wrap:anywhere]">
            {problem}
          </p>
        )}
        {error !== null && (
          <Banner tone="bad">
            {explain(error)}
            {isNetwork(error) &&
              ' If you are not sure it went through, import the same file again: rows already imported are only confirmed again, never added twice.'}
          </Banner>
        )}
        <Button busy={busy} disabled={!file || problem !== null} onClick={() => void send()}>
          {busy ? 'Importing…' : 'Import'}
        </Button>
      </Card>

      {result && <ImportResultCard name={result.name} r={result.r} />}
    </Page>
  )
}

function ImportResultCard({ name, r }: { name: string; r: KiranaImportResult }) {
  const listed = r.problems.length
  return (
    <section aria-label="Import result" className="flex flex-col gap-3">
      <Banner tone={r.problemCount > 0 ? 'warn' : 'good'}>
        Imported {name}: {r.rows} {r.rows === 1 ? 'row' : 'rows'} read.
      </Banner>
      <Card>
        <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm">
          <dt>New barcodes added</dt>
          <dd className="text-right tabular-nums">{r.added}</dd>
          <dt>Barcodes shops had, now trusted</dt>
          <dd className="text-right tabular-nums">{r.confirmed}</dd>
          <dt>Sent to Catalogue reviews</dt>
          <dd className="text-right tabular-nums">{r.reviews}</dd>
          <dt>Rows left out</dt>
          <dd className="text-right tabular-nums">{r.problemCount}</dd>
        </dl>
        {r.reviews > 0 && (
          <Link to="/kirana/reviews" className="mt-2 inline-block text-sm text-link underline">
            Decide the reviews
          </Link>
        )}
      </Card>
      {r.problemCount > 0 && (
        <Card className="flex flex-col gap-2">
          <h2 className="font-semibold">Rows left out</h2>
          {r.problemCount > listed && (
            <p className="text-sm text-warn">
              Showing the first {listed} of {r.problemCount} rows left out (the server lists at most {listed}). Fix these, then import the file
              again to see the rest: good rows are only confirmed again.
            </p>
          )}
          <ul aria-label="Rows left out" className="flex flex-col gap-1 text-sm">
            {r.problems.map((p, i) => (
              <li key={`${p.line}-${i}`} className="[overflow-wrap:anywhere]">
                <span className="font-semibold tabular-nums">Line {p.line}:</span> {p.problem}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </section>
  )
}
