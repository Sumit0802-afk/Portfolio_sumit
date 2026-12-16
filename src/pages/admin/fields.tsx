import React, { useEffect, useState } from 'react'

// Small form building blocks for the admin editor. Everything is controlled:
// each field gets a value and an onChange that returns the new value.

const inputCls =
  'w-full rounded-[10px] border border-border bg-bg px-3 py-2 text-[14px] text-ink placeholder:text-muted/50 focus:border-accent/60 focus:outline-none'

export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5 text-[13px] text-muted">
      <span className="font-medium text-ink/90">{label}</span>
      {children}
      {hint && <span className="text-[12px] text-muted/70">{hint}</span>}
    </label>
  )
}

export function Text({
  label,
  value,
  onChange,
  hint,
  multiline,
  placeholder,
}: {
  label: string
  value: string | null | undefined
  onChange: (v: string) => void
  hint?: string
  multiline?: boolean
  placeholder?: string
}) {
  return (
    <Field label={label} hint={hint}>
      {multiline ? (
        <textarea
          className={`${inputCls} min-h-[96px] leading-relaxed`}
          value={value ?? ''}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <input className={inputCls} value={value ?? ''} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      )}
    </Field>
  )
}

export function Select({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: string
  options: { value: string; label: string }[]
  onChange: (v: string) => void
}) {
  return (
    <Field label={label}>
      <select className={inputCls} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Field>
  )
}

export function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center gap-2.5 text-[14px] text-ink/90 cursor-pointer select-none">
      <input type="checkbox" className="w-4 h-4 accent-[#4da3ff]" checked={value} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  )
}

// Comma-separated tags. Keeps the raw text while typing so a trailing comma
// or space isn't swallowed, and turns it into a clean array.
export function Tags({
  label,
  value,
  onChange,
  hint,
}: {
  label: string
  value: string[]
  onChange: (v: string[]) => void
  hint?: string
}) {
  const joined = value.join(', ')
  const [raw, setRaw] = useState(joined)
  useEffect(() => {
    const parsed = raw.split(',').map((s) => s.trim()).filter(Boolean).join(', ')
    if (parsed !== joined) setRaw(joined)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [joined])
  return (
    <Field label={label} hint={hint ?? 'Separate with commas, e.g. React, Node.js, SQL'}>
      <textarea
        className={`${inputCls} min-h-[64px]`}
        value={raw}
        onChange={(e) => {
          setRaw(e.target.value)
          onChange(e.target.value.split(',').map((s) => s.trim()).filter(Boolean))
        }}
      />
    </Field>
  )
}

function move<T>(list: T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length) return list
  const next = [...list]
  const [item] = next.splice(from, 1)
  next.splice(to, 0, item)
  return next
}

function RowButtons({
  index,
  total,
  onMove,
  onRemove,
}: {
  index: number
  total: number
  onMove: (to: number) => void
  onRemove: () => void
}) {
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    if (!armed) return
    const t = setTimeout(() => setArmed(false), 2500)
    return () => clearTimeout(t)
  }, [armed])
  const btn = 'h-8 min-w-8 px-2 rounded-[8px] border border-border text-muted text-[13px] hover:text-ink hover:border-accent/50 disabled:opacity-30 disabled:pointer-events-none'
  return (
    <div className="flex items-center gap-1.5 shrink-0">
      <button type="button" className={btn} disabled={index === 0} onClick={() => onMove(index - 1)} title="Move up">
        ↑
      </button>
      <button type="button" className={btn} disabled={index === total - 1} onClick={() => onMove(index + 1)} title="Move down">
        ↓
      </button>
      <button
        type="button"
        className={`${btn} ${armed ? 'border-red-500/70 text-red-400' : ''}`}
        onClick={() => (armed ? onRemove() : setArmed(true))}
        title="Delete"
      >
        {armed ? 'Sure?' : '✕'}
      </button>
    </div>
  )
}

// List of single strings (paragraphs, questions, interests…).
export function StringList({
  label,
  value,
  onChange,
  multiline,
  addLabel = '+ Add',
}: {
  label: string
  value: string[]
  onChange: (v: string[]) => void
  multiline?: boolean
  addLabel?: string
}) {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-[13px] font-medium text-ink/90">{label}</span>
      {value.map((item, i) => (
        <div key={i} className="flex items-start gap-2">
          {multiline ? (
            <textarea
              className={`${inputCls} min-h-[88px] leading-relaxed`}
              value={item}
              onChange={(e) => onChange(value.map((v, j) => (j === i ? e.target.value : v)))}
            />
          ) : (
            <input
              className={inputCls}
              value={item}
              onChange={(e) => onChange(value.map((v, j) => (j === i ? e.target.value : v)))}
            />
          )}
          <RowButtons
            index={i}
            total={value.length}
            onMove={(to) => onChange(move(value, i, to))}
            onRemove={() => onChange(value.filter((_, j) => j !== i))}
          />
        </div>
      ))}
      <button type="button" className="self-start text-[13px] text-accent hover:underline" onClick={() => onChange([...value, ''])}>
        {addLabel}
      </button>
    </div>
  )
}

// List of objects shown as collapsible cards.
export function ObjectList<T>({
  items,
  onChange,
  titleOf,
  newItem,
  addLabel,
  render,
}: {
  items: T[]
  onChange: (v: T[]) => void
  titleOf: (item: T) => string
  newItem: () => T
  addLabel: string
  render: (item: T, update: (patch: Partial<T>) => void) => React.ReactNode
}) {
  const [open, setOpen] = useState<number | null>(null)
  return (
    <div className="flex flex-col gap-3">
      {items.map((item, i) => (
        <div key={i} className="rounded-[14px] border border-border bg-bg/60">
          <div className="flex items-center gap-3 px-4 py-3">
            <button
              type="button"
              className="flex-1 text-left text-[14.5px] text-ink truncate hover:text-accent"
              onClick={() => setOpen(open === i ? null : i)}
            >
              <span className="text-muted mr-2 font-mono text-[12px]">{open === i ? '▾' : '▸'}</span>
              {titleOf(item) || <span className="text-muted italic">(empty)</span>}
            </button>
            <RowButtons
              index={i}
              total={items.length}
              onMove={(to) => {
                onChange(move(items, i, to))
                if (open === i) setOpen(to)
              }}
              onRemove={() => {
                onChange(items.filter((_, j) => j !== i))
                setOpen(null)
              }}
            />
          </div>
          {open === i && (
            <div className="border-t border-border px-4 py-4 flex flex-col gap-4">
              {render(item, (patch) => onChange(items.map((it, j) => (j === i ? { ...it, ...patch } : it))))}
            </div>
          )}
        </div>
      ))}
      <button
        type="button"
        className="self-start btn btn-outline"
        onClick={() => {
          onChange([...items, newItem()])
          setOpen(items.length)
        }}
      >
        {addLabel}
      </button>
    </div>
  )
}

export function Grid({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-1 md:grid-cols-2 gap-4">{children}</div>
}

export function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-[18px] border border-border bg-bg-raised p-5 sm:p-6 flex flex-col gap-4">
      <h3 className="text-[15px] font-semibold text-white">{title}</h3>
      {children}
    </section>
  )
}
