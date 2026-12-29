import { useEffect, useMemo, useState } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react'

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]
const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']

function parseIso(iso: string): { year: number; month: number; day: number } {
  const [y, m, d] = iso.split('-').map(Number)
  return { year: y, month: m - 1, day: d }
}

export function mondayOf(iso: string): string {
  const { year, month, day } = parseIso(iso)
  const dt = new Date(Date.UTC(year, month, day))
  const offset = (dt.getUTCDay() + 6) % 7
  dt.setUTCDate(dt.getUTCDate() - offset)
  return dt.toISOString().slice(0, 10)
}

export function MonthCalendar({
  selectedDay,
  today,
  loadedDays,
  coverStopDays,
  busy,
  onSelectDate,
}: {
  selectedDay: string
  today: string
  loadedDays: Record<string, string[]>
  coverStopDays?: Set<string>
  busy: boolean
  onSelectDate: (iso: string) => void | Promise<void>
}) {
  const initial = parseIso(selectedDay || today)
  const [viewYear, setViewYear] = useState(initial.year)
  const [viewMonth, setViewMonth] = useState(initial.month)

  // Keep calendar view synced when selectedDay changes externally (e.g. Back to today)
  useEffect(() => {
    if (!selectedDay) return
    const next = parseIso(selectedDay)
    setViewYear(next.year)
    setViewMonth(next.month)
  }, [selectedDay])

  const todayYear = parseIso(today).year
  const minYear = Math.min(todayYear - 3, viewYear)
  const maxYear = Math.max(todayYear + 3, viewYear)
  const years = useMemo(() => {
    const list: number[] = []
    for (let y = minYear; y <= maxYear; y++) list.push(y)
    return list
  }, [minYear, maxYear])

  const cells = useMemo(() => {
    const first = new Date(Date.UTC(viewYear, viewMonth, 1))
    const lead = (first.getUTCDay() + 6) % 7 // Monday = 0 ... Sunday = 6
    const daysInMonth = new Date(Date.UTC(viewYear, viewMonth + 1, 0)).getUTCDate()
    const total = Math.ceil((lead + daysInMonth) / 7) * 7
    const list: { iso: string; dayNum: number; inMonth: boolean }[] = []
    for (let i = 0; i < total; i++) {
      const dt = new Date(Date.UTC(viewYear, viewMonth, 1 - lead + i))
      list.push({
        iso: dt.toISOString().slice(0, 10),
        dayNum: dt.getUTCDate(),
        inMonth: dt.getUTCMonth() === viewMonth && dt.getUTCFullYear() === viewYear,
      })
    }
    return list
  }, [viewYear, viewMonth])

  function stepMonth(delta: number) {
    const dt = new Date(Date.UTC(viewYear, viewMonth + delta, 1))
    setViewYear(dt.getUTCFullYear())
    setViewMonth(dt.getUTCMonth())
  }

  return (
    <div className="month-cal">
      <div className="month-cal-head">
        <CalendarDays className="month-cal-icon" aria-hidden="true" />
        <div className="month-cal-selects">
          <select
            aria-label="Select month"
            value={viewMonth}
            disabled={busy}
            onChange={(e) => setViewMonth(Number(e.currentTarget.value))}
          >
            {MONTHS.map((label, idx) => (
              <option key={label} value={idx}>{label}</option>
            ))}
          </select>
          <select
            aria-label="Select year"
            value={viewYear}
            disabled={busy}
            onChange={(e) => setViewYear(Number(e.currentTarget.value))}
          >
            {years.map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
        </div>
        <div className="month-cal-nav">
          <button
            type="button"
            aria-label="Previous month"
            disabled={busy}
            onClick={() => stepMonth(-1)}
          >
            <ChevronLeft />
          </button>
          <button
            type="button"
            aria-label="Next month"
            disabled={busy}
            onClick={() => stepMonth(1)}
          >
            <ChevronRight />
          </button>
        </div>
      </div>

      <div className="month-cal-weekdays" aria-hidden="true">
        {WEEKDAYS.map((w) => (
          <span key={w}>{w}</span>
        ))}
      </div>

      <div className="month-cal-grid" role="group" aria-label={`${MONTHS[viewMonth]} ${viewYear}`}>
        {cells.map((cell) => {
          const isSelected = cell.iso === selectedDay
          const isToday = cell.iso === today
          const inLoadedWeek = Object.prototype.hasOwnProperty.call(loadedDays, cell.iso)
          const hasStops = (loadedDays[cell.iso]?.length || 0) > 0 || Boolean(coverStopDays?.has(cell.iso))
          const cls = [
            'month-cal-day',
            !cell.inMonth && 'outside',
            inLoadedWeek && 'in-week',
            isToday && 'today',
            isSelected && 'selected',
          ].filter(Boolean).join(' ')
          const label = new Date(cell.iso).toLocaleDateString('en-IN', {
            timeZone: 'Asia/Kolkata',
            weekday: 'long',
            day: 'numeric',
            month: 'long',
            year: 'numeric',
          })
          return (
            <button
              key={cell.iso}
              type="button"
              className={cls}
              disabled={busy}
              aria-label={label+(hasStops?', planned stops':'')}
              aria-current={isToday?'date':undefined}
              aria-pressed={isSelected}
              onClick={() => { void onSelectDate(cell.iso) }}
            >
              <span>{cell.dayNum}</span>
              {hasStops && <i className="cal-dot" aria-hidden="true" />}
            </button>
          )
        })}
      </div>
    </div>
  )
}
