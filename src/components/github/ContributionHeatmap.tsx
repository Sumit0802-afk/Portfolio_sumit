import React, { useEffect, useMemo, useRef, useState } from 'react'
import type { ContributionDay } from '../../lib/github.ts'
import { useInView } from '../../lib/useInView.ts'

// 5-tier navy -> royal blue -> electric blue intensity palette
const LEVEL_STYLES = [
  {
    bg: '#080F20',
    border: 'rgba(27, 44, 72, 0.85)',
    glow: 'none',
    label: 'No contributions',
  },
  {
    bg: '#0F2E63',
    border: 'rgba(30, 74, 148, 0.75)',
    glow: '0 0 6px rgba(31, 111, 235, 0.28)',
    label: 'Low contributions',
  },
  {
    bg: '#1A56B8',
    border: 'rgba(56, 124, 232, 0.7)',
    glow: '0 0 8px rgba(37, 122, 253, 0.42)',
    label: 'Medium contributions',
  },
  {
    bg: '#257AFD',
    border: 'rgba(96, 165, 250, 0.75)',
    glow: '0 0 11px rgba(59, 130, 246, 0.58)',
    label: 'High contributions',
  },
  {
    bg: '#4DA3FF',
    border: 'rgba(147, 197, 253, 0.9)',
    glow: '0 0 14px rgba(77, 163, 255, 0.78)',
    label: 'Peak contributions',
  },
] as const

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const WEEKDAY_LABELS = ['', 'Mon', '', 'Wed', '', 'Fri', '']

function groupByWeek(days: ContributionDay[]): (ContributionDay | null)[][] {
  if (days.length === 0) return []
  const sorted = [...days].sort((a, b) => a.date.localeCompare(b.date))
  const firstDow = new Date(`${sorted[0].date}T00:00:00Z`).getUTCDay()
  const padded: (ContributionDay | null)[] = [...Array(firstDow).fill(null), ...sorted]

  const weeks: (ContributionDay | null)[][] = []
  for (let i = 0; i < padded.length; i += 7) {
    const slice = padded.slice(i, i + 7)
    while (slice.length < 7) slice.push(null)
    weeks.push(slice)
  }
  return weeks
}

function formatDateLabel(isoDate: string): string {
  const date = new Date(`${isoDate}T00:00:00Z`)
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

interface HoveredCell {
  day: ContributionDay
  weekIndex: number
  dayIndex: number
}

export default function ContributionHeatmap({ days, total }: { days: ContributionDay[]; total: number }) {
  const [hovered, setHovered] = useState<HoveredCell | null>(null)
  const [revealed, setRevealed] = useState(false)

  const gridRef = useRef<HTMLDivElement>(null)
  const inView = useInView(gridRef, { once: true })

  const weeks = useMemo(() => groupByWeek(days), [days])

  const displayTotal = useMemo(() => {
    if (typeof total === 'number' && total > 0) return total
    return days.reduce((sum, d) => sum + d.count, 0)
  }, [days, total])

  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduced || inView) {
      setRevealed(true)
      return
    }
    const fallback = window.setTimeout(() => setRevealed(true), 250)
    return () => window.clearTimeout(fallback)
  }, [inView])

  // Compute non-overlapping month labels positioned at the start of each month across the full year
  const monthLabels = useMemo(() => {
    const labels: { label: string; weekIndex: number }[] = []
    let lastMonth = -1
    let lastPlacedWeek = -4

    weeks.forEach((week, wi) => {
      const firstOfMonth = week.find((d) => d && d.date.endsWith('-01'))
      const anchor = firstOfMonth ?? week.find(Boolean)
      if (!anchor) return

      const month = new Date(`${anchor.date}T00:00:00Z`).getUTCMonth()
      if (month !== lastMonth) {
        // Avoid crowded overlapping labels on the leading partial week
        if (wi - lastPlacedWeek >= 2) {
          labels.push({ label: MONTH_NAMES[month], weekIndex: wi })
          lastPlacedWeek = wi
        } else if (labels.length === 1 && labels[0].weekIndex === 0) {
          labels[0] = { label: MONTH_NAMES[month], weekIndex: wi }
          lastPlacedWeek = wi
        }
        lastMonth = month
      }
    })
    return labels
  }, [weeks])

  const totalColumns = Math.max(weeks.length, 1)

  const getTooltipAlignment = (weekIndex: number) => {
    const pct = (weekIndex + 0.5) / totalColumns
    if (pct < 0.16) return 'left-0 translate-x-0'
    if (pct > 0.84) return 'right-0 translate-x-0'
    return 'left-1/2 -translate-x-1/2'
  }

  return (
    <div ref={gridRef} className="w-full">
      {/* Header: Title + Total contributions above the heatmap */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-4">
        <div className="flex items-center gap-2.5">
          <span
            className="w-2 h-2 rounded-full bg-[#4DA3FF] shadow-[0_0_10px_rgba(77,163,255,0.85)]"
            aria-hidden="true"
          />
          <span className="font-mono text-xs uppercase tracking-[0.12em] text-[#9BB4D8]">
            GitHub Contribution Activity
          </span>
        </div>
        <div className="font-mono text-xs sm:text-[13px] text-[#E6F1FF]">
          <span className="font-semibold text-[#4DA3FF] drop-shadow-[0_0_8px_rgba(77,163,255,0.45)]">
            {displayTotal.toLocaleString()}
          </span>{' '}
          <span className="text-[#8FA6C0]">contributions in the last year</span>
        </div>
      </div>

      {/* Inner Dark Navy (#080F20) Graph Surface */}
      <div className="rounded-[12px] border border-[#1B2C48]/90 bg-[#080F20] p-3.5 sm:p-5 shadow-[inset_0_1px_0_rgba(77,163,255,0.06)]">
        <div className="overflow-x-auto lg:overflow-visible pb-1">
          <div className="min-w-[680px] lg:min-w-0 w-full select-none">
            {/* Month Labels Row */}
            <div className="flex items-center mb-2">
              <div className="w-9 sm:w-10 shrink-0 sticky left-0 z-10 bg-[#080F20]" aria-hidden="true" />
              <div className="relative flex-1 h-4">
                {monthLabels.map((m) => (
                  <span
                    key={`${m.label}-${m.weekIndex}`}
                    className="absolute top-0 font-mono text-[10px] sm:text-[11px] text-[#7E97BA] whitespace-nowrap"
                    style={{ left: `${(m.weekIndex / totalColumns) * 100}%` }}
                  >
                    {m.label}
                  </span>
                ))}
              </div>
            </div>

            {/* Weekday Labels + 52/53-Week Contribution Grid */}
            <div className="flex items-stretch gap-1.5 sm:gap-2">
              {/* Left Sticky Weekday Labels (Mon, Wed, Fri) */}
              <div
                className="w-8 sm:w-9 shrink-0 sticky left-0 z-20 bg-[#080F20] pr-1 grid grid-rows-7 gap-[3px] sm:gap-[4px]"
                aria-hidden="true"
              >
                {WEEKDAY_LABELS.map((label, idx) => (
                  <span
                    key={idx}
                    className="flex items-center justify-end font-mono text-[9.5px] sm:text-[10px] leading-none text-[#7E97BA]"
                  >
                    {label}
                  </span>
                ))}
              </div>

              {/* Contribution Squares Grid */}
              <div
                className="flex-1 grid gap-[3px] sm:gap-[4px]"
                style={{ gridTemplateColumns: `repeat(${totalColumns}, minmax(0, 1fr))` }}
                role="grid"
                aria-label="GitHub contribution calendar"
              >
                {weeks.map((week, wi) => (
                  <div key={wi} className="grid grid-rows-7 gap-[3px] sm:gap-[4px]" role="row">
                    {week.map((day, di) => {
                      if (!day) {
                        return <div key={di} className="w-full aspect-square" aria-hidden="true" />
                      }

                      const level = Math.max(0, Math.min(4, day.level ?? 0))
                      const style = LEVEL_STYLES[level]
                      const isHovered =
                        hovered?.day.date === day.date && hovered.weekIndex === wi && hovered.dayIndex === di
                      const delay = Math.min((wi * 7 + di) * 0.9, 320)
                      const countText = `${day.count} contribution${day.count === 1 ? '' : 's'}`

                      return (
                        <div key={day.date} className="relative w-full aspect-square">
                          <button
                            type="button"
                            aria-label={`${countText} on ${formatDateLabel(day.date)}`}
                            className={`w-full h-full rounded-[2.5px] sm:rounded-[3px] border transition-all duration-200 ease-out hover:scale-125 hover:z-20 focus-visible:scale-125 focus-visible:z-20 focus:outline-none focus-visible:ring-1 focus-visible:ring-[#7cc4ff] ${
                              level >= 1 ? 'hover:brightness-125' : 'hover:border-[#32548A]'
                            }`}
                            style={{
                              backgroundColor: style.bg,
                              borderColor: isHovered ? '#7CC4FF' : style.border,
                              boxShadow: isHovered
                                ? '0 0 14px rgba(77, 163, 255, 0.9)'
                                : style.glow,
                              opacity: revealed ? 1 : 0,
                              transform: revealed ? undefined : 'scale(0.5)',
                              transitionDelay: revealed ? '0ms' : `${delay}ms`,
                            }}
                            onMouseEnter={() => setHovered({ day, weekIndex: wi, dayIndex: di })}
                            onMouseLeave={() => setHovered(null)}
                            onFocus={() => setHovered({ day, weekIndex: wi, dayIndex: di })}
                            onBlur={() => setHovered(null)}
                            onClick={() =>
                              setHovered((prev) =>
                                prev?.day.date === day.date ? null : { day, weekIndex: wi, dayIndex: di },
                              )
                            }
                          />

                          {/* Floating Tooltip */}
                          {isHovered && (
                            <div
                              role="tooltip"
                              className={`pointer-events-none absolute z-30 ${
                                di <= 2 ? 'top-full mt-2' : 'bottom-full mb-2'
                              } ${getTooltipAlignment(
                                wi,
                              )} rounded-lg border border-[#2B4B80] bg-[#060C1A]/95 px-2.5 py-1.5 font-mono text-[10.5px] text-[#E6F1FF] whitespace-nowrap shadow-[0_8px_24px_rgba(0,0,0,0.65),0_0_16px_rgba(77,163,255,0.28)] backdrop-blur-md`}
                            >
                              <span className="font-semibold text-[#4DA3FF]">{countText}</span>{' '}
                              <span className="text-[#9BB4D8]">on {formatDateLabel(day.date)}</span>
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Footer: Active cell detail + Less -> More Legend */}
      <div className="flex items-center justify-between mt-3.5 flex-wrap gap-3">
        <span className="font-mono text-[11px] text-[#8FA6C0] min-h-[16px]">
          {hovered ? (
            <>
              <span className="text-[#4DA3FF] font-medium">
                {hovered.day.count} contribution{hovered.day.count === 1 ? '' : 's'}
              </span>{' '}
              on {formatDateLabel(hovered.day.date)}
            </>
          ) : (
            'Hover or tap any day for details'
          )}
        </span>

        <div className="flex items-center gap-1.5" aria-label="Contribution intensity legend">
          <span className="font-mono text-[10.5px] text-[#7E97BA] mr-0.5">Less</span>
          {LEVEL_STYLES.map((lvl) => (
            <span
              key={lvl.bg}
              title={lvl.label}
              className="w-[11px] h-[11px] rounded-[2.5px] border"
              style={{
                backgroundColor: lvl.bg,
                borderColor: lvl.border,
                boxShadow: lvl.glow,
              }}
            />
          ))}
          <span className="font-mono text-[10.5px] text-[#7E97BA] ml-0.5">More</span>
        </div>
      </div>
    </div>
  )
}
