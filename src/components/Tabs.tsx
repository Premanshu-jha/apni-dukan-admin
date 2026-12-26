/** A row of two or more tabs (Kirana / Salon). */
export function Tabs<T extends string>({
  label,
  value,
  options,
  onChange,
  columns,
}: {
  label: string
  value: T
  options: Array<{ value: T; label: string }>
  onChange: (v: T) => void
  /** Tabs in a row, when they don't all fit in one. */
  columns?: number
}) {
  return (
    <div role="tablist" aria-label={label} className="grid gap-1 rounded-2xl bg-surface p-1" style={{ gridTemplateColumns: `repeat(${columns ?? options.length}, minmax(0, 1fr))` }}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={o.value === value}
          onClick={() => onChange(o.value)}
          className={`min-h-11 rounded-xl text-sm font-semibold transition ${o.value === value ? 'border border-brand bg-brand-deep text-brand-deep-ink' : 'text-muted hover:bg-raised'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}
