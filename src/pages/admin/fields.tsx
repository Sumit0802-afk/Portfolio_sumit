import React, { useEffect, useMemo, useState } from 'react'
import { useConfirm } from './ui.tsx'

// Form building blocks for the admin editor. Everything is controlled: each
// field gets a value and an onChange that returns the new value.

export const inputCls =
  'w-full rounded-[10px] border border-border bg-bg px-3 py-2 text-[14px] text-ink placeholder:text-muted/50 focus:border-accent/60 focus:outline-none'

export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5 text-[13px] text-muted min-w-0">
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
  maxLength,
}: {
  label: string
  value: string | null | undefined
  onChange: (v: string) => void
  hint?: string
  multiline?: boolean
  placeholder?: string
  maxLength?: number
}) {
  const v = value ?? ''
  const counter = maxLength ? `${v.length}/${maxLength}` : ''
  return (
    <Field label={label} hint={[hint, counter].filter(Boolean).join(' · ') || undefined}>
      {multiline ? (
        <textarea
          className={`${inputCls} min-h-[96px] leading-relaxed`}
          value={v}
          placeholder={placeholder}
          maxLength={maxLength}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <input className={inputCls} value={v} placeholder={placeholder} maxLength={maxLength} onChange={(e) => onChange(e.target.value)} />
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
    <label className="inline-flex items-center gap-2.5 text-[14px] text-ink/90 cursor-pointer select-none">
      <span
        role="switch"
        aria-checked={value}
        tabIndex={0}
        onKeyDown={(e) => (e.key === ' ' || e.key === 'Enter') && (e.preventDefault(), onChange(!value))}
        onClick={(e) => (e.preventDefault(), onChange(!value))}
        className={`relative w-9 h-5 rounded-full border transition-colors ${value ? 'bg-accent/60 border-accent' : 'bg-bg border-border'}`}
      >
        <span className={`absolute top-0.5 w-3.5 h-3.5 rounded-full bg-white transition-all ${value ? 'left-[18px]' : 'left-0.5'}`} />
      </span>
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

export function move<T>(list: T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length || from === to) return list
  const next = [...list]
  const [item] = next.splice(from, 1)
  next.splice(to, 0, item)
  return next
}

// Drag-and-drop reordering for a list. Returns props for each row and its
// handle. Arrow buttons stay as the keyboard / touch fallback.
export function useDragSort(length: number, onMove: (from: number, to: number) => void) {
  const [dragging, setDragging] = useState<number | null>(null)
  const [over, setOver] = useState<number | null>(null)
  const rowProps = (i: number) => ({
    onDragOver: (e: React.DragEvent) => {
      if (dragging === null) return
      e.preventDefault()
      if (over !== i) setOver(i)
    },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault()
      if (dragging !== null && dragging !== i) onMove(dragging, i)
      setDragging(null)
      setOver(null)
    },
    'data-drop': over === i && dragging !== null && dragging !== i ? 'true' : undefined,
  })
  const handleProps = (i: number) => ({
    draggable: length > 1,
    onDragStart: (e: React.DragEvent) => {
      setDragging(i)
      e.dataTransfer.effectAllowed = 'move'
      e.dataTransfer.setData('text/plain', String(i))
    },
    onDragEnd: () => {
      setDragging(null)
      setOver(null)
    },
  })
  return { rowProps, handleProps, dragging }
}

const iconBtn =
  'h-8 min-w-8 px-2 rounded-[8px] border border-border text-muted text-[13px] hover:text-ink hover:border-accent/50 disabled:opacity-30 disabled:pointer-events-none'

export function DragHandle(props: React.HTMLAttributes<HTMLSpanElement> & { draggable?: boolean }) {
  return (
    <span
      {...props}
      title="Drag to reorder"
      aria-hidden="true"
      className="hidden sm:inline-flex h-8 w-6 items-center justify-center text-muted/60 hover:text-accent cursor-grab active:cursor-grabbing select-none"
    >
      ⋮⋮
    </span>
  )
}

function RowButtons({
  index,
  total,
  onMove,
  onRemove,
  itemName,
}: {
  index: number
  total: number
  onMove: (to: number) => void
  onRemove: () => void
  itemName: string
}) {
  const confirm = useConfirm()
  return (
    <div className="flex items-center gap-1.5 shrink-0">
      <button type="button" className={iconBtn} disabled={index === 0} onClick={() => onMove(index - 1)} title="Move up" aria-label="Move up">
        ↑
      </button>
      <button
        type="button"
        className={iconBtn}
        disabled={index === total - 1}
        onClick={() => onMove(index + 1)}
        title="Move down"
        aria-label="Move down"
      >
        ↓
      </button>
      <button
        type="button"
        className={`${iconBtn} hover:!border-red-500/60 hover:!text-red-300`}
        onClick={async () => {
          if (await confirm({ title: 'Delete item?', text: `Remove "${itemName || 'this item'}"? It is removed from the site when you publish.`, confirmLabel: 'Delete', danger: true }))
            onRemove()
        }}
        title="Delete"
        aria-label="Delete"
      >
        ✕
      </button>
    </div>
  )
}

const dropCls = 'data-[drop=true]:border-accent data-[drop=true]:bg-accent/[0.06]'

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
  const { rowProps, handleProps } = useDragSort(value.length, (from, to) => onChange(move(value, from, to)))
  return (
    <div className="flex flex-col gap-2">
      <span className="text-[13px] font-medium text-ink/90">{label}</span>
      {value.length === 0 && <span className="text-[12.5px] text-muted/70">Nothing here yet.</span>}
      {value.map((item, i) => (
        <div key={i} {...rowProps(i)} className={`flex items-start gap-1.5 rounded-[10px] border border-transparent ${dropCls}`}>
          <DragHandle {...handleProps(i)} />
          {multiline ? (
            <textarea
              className={`${inputCls} min-h-[88px] leading-relaxed`}
              value={item}
              onChange={(e) => onChange(value.map((v, j) => (j === i ? e.target.value : v)))}
            />
          ) : (
            <input className={inputCls} value={item} onChange={(e) => onChange(value.map((v, j) => (j === i ? e.target.value : v)))} />
          )}
          <RowButtons
            index={i}
            total={value.length}
            itemName={item.slice(0, 60)}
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

// List of objects shown as collapsible cards, with drag-and-drop, search and
// delete confirmation.
export function ObjectList<T>({
  items,
  onChange,
  titleOf,
  subtitleOf,
  newItem,
  addLabel,
  render,
  searchable = true,
}: {
  items: T[]
  onChange: (v: T[]) => void
  titleOf: (item: T) => string
  subtitleOf?: (item: T) => string
  newItem: () => T
  addLabel: string
  render: (item: T, update: (patch: Partial<T>) => void) => React.ReactNode
  searchable?: boolean
}) {
  const [open, setOpen] = useState<number | null>(null)
  const [query, setQuery] = useState('')
  const { rowProps, handleProps } = useDragSort(items.length, (from, to) => {
    onChange(move(items, from, to))
    setOpen(null)
  })
  const q = query.trim().toLowerCase()
  const visible = useMemo(
    () =>
      items
        .map((item, i) => ({ item, i }))
        .filter(({ item }) => !q || `${titleOf(item)} ${subtitleOf?.(item) ?? ''}`.toLowerCase().includes(q)),
    [items, q, titleOf, subtitleOf],
  )
  return (
    <div className="flex flex-col gap-3">
      {searchable && items.length > 5 && (
        <input className={inputCls} placeholder={`Search ${items.length} items…`} value={query} onChange={(e) => setQuery(e.target.value)} />
      )}
      {items.length === 0 && <span className="text-[13px] text-muted/70">Nothing here yet. Add the first one below.</span>}
      {q && visible.length === 0 && <span className="text-[13px] text-muted/70">No items match “{query}”.</span>}
      {visible.map(({ item, i }) => (
        <div key={i} {...(q ? {} : rowProps(i))} className={`rounded-[14px] border border-border bg-bg/60 ${dropCls}`}>
          <div className="flex items-center gap-2 px-2.5 sm:px-3 py-2.5">
            {!q && <DragHandle {...handleProps(i)} />}
            <button
              type="button"
              className="flex-1 min-w-0 text-left hover:text-accent"
              onClick={() => setOpen(open === i ? null : i)}
              aria-expanded={open === i}
            >
              <span className="flex items-center gap-2 text-[14.5px] text-ink">
                <span className="text-muted font-mono text-[12px] shrink-0">{open === i ? '▾' : '▸'}</span>
                <span className="truncate">{titleOf(item) || <span className="text-muted italic">(untitled)</span>}</span>
              </span>
              {subtitleOf && subtitleOf(item) && <span className="block pl-5 text-[12px] text-muted truncate">{subtitleOf(item)}</span>}
            </button>
            <RowButtons
              index={i}
              total={items.length}
              itemName={titleOf(item)}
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
          setQuery('')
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

export function Section({ title, description, children, actions }: { title: string; description?: string; children: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <section className="rounded-[18px] border border-border bg-bg-raised p-4 sm:p-6 flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-[15px] font-semibold text-white">{title}</h3>
          {description && <p className="text-[12.5px] text-muted mt-1">{description}</p>}
        </div>
        {actions}
      </div>
      {children}
    </section>
  )
}
