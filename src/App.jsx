import { useState, useEffect } from 'react'
import { supabase } from './lib/supabase'

// ─── Config ────────────────────────────────────────────────────────────────
const ADMIN_PIN = import.meta.env.VITE_ADMIN_PIN || '1234'
const SLOT_DURATION_MINS = 45

// ─── Slot Generation ───────────────────────────────────────────────────────
// Returns array of { value: "HH:MM", label: "9:00am" } for a given day-of-week
function getSlotsForDay(dayOfWeek) {
  // 0=Sun,1=Mon,...,6=Sat
  const isWeekend = dayOfWeek === 0 || dayOfWeek === 6
  const [startH, startM] = isWeekend ? [9, 0]   : [16, 30]
  const [endH,   endM]   = isWeekend ? [17, 0]  : [18, 30]

  const slots = []
  let h = startH, m = startM
  while (h * 60 + m + SLOT_DURATION_MINS <= endH * 60 + endM) {
    const totalMins = h * 60 + m
    const displayH = h > 12 ? h - 12 : h === 0 ? 12 : h
    const ampm = h < 12 ? 'am' : 'pm'
    const pad = n => String(n).padStart(2, '0')
    slots.push({
      value: `${pad(h)}:${pad(m)}`,
      label: `${displayH}:${pad(m)}${ampm}`,
    })
    m += SLOT_DURATION_MINS
    h += Math.floor(m / 60)
    m = m % 60
  }
  return slots
}

// Next 21 days (Mon–Sun all included, but show different hours per day)
function getAvailableDates() {
  const dates = []
  const today = new Date()
  for (let i = 0; i < 21; i++) {
    const d = new Date(today)
    d.setDate(today.getDate() + i)
    const dow = d.getDay()
    // Weekdays only open 4:30–6:30 → skip if that produces 0 slots
    // (All days produce at least 1 slot with these hours so we include all)
    dates.push({
      value: d.toISOString().split('T')[0],
      label: d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }),
      dayOfWeek: dow,
    })
  }
  return dates
}

// ─── Calendar Link Helpers ─────────────────────────────────────────────────
function toICSDateTime(dateStr, timeStr) {
  // dateStr: "2025-07-05", timeStr: "09:00"
  const [y, mo, d] = dateStr.split('-')
  const [h, m] = timeStr.split(':')
  return `${y}${mo}${d}T${h}${m}00`
}

function addMinutes(timeStr, mins) {
  const [h, m] = timeStr.split(':').map(Number)
  const total = h * 60 + m + mins
  const nh = Math.floor(total / 60)
  const nm = total % 60
  return `${String(nh).padStart(2,'0')}:${String(nm).padStart(2,'0')}`
}

function buildGoogleCalLink(booking) {
  const start = toICSDateTime(booking.date, booking.time)
  const endTime = addMinutes(booking.time, SLOT_DURATION_MINS)
  const end = toICSDateTime(booking.date, endTime)
  const title = encodeURIComponent(`Car Wash – The Saints Shine`)
  const details = encodeURIComponent(`Service: ${serviceLabel(booking.service)}\nBooked by: ${booking.name}\nPay £${servicePrice(booking.service)} cash on completion.\n📞 07479 657705`)
  const loc = encodeURIComponent(booking.address || 'The Saints Neighbourhood')
  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${title}&dates=${start}/${end}&details=${details}&location=${loc}`
}

function buildICSBlob(booking) {
  const start = toICSDateTime(booking.date, booking.time)
  const endTime = addMinutes(booking.time, SLOT_DURATION_MINS)
  const end = toICSDateTime(booking.date, endTime)
  const uid = booking.id + '@saintsshine'
  const now = toICSDateTime(new Date().toISOString().split('T')[0], new Date().toTimeString().slice(0,5))
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Saints Shine//Car Wash//EN',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${now}Z`,
    `DTSTART:${start}`,
    `DTEND:${end}`,
    `SUMMARY:Car Wash – The Saints Shine`,
    `DESCRIPTION:Service: ${serviceLabel(booking.service)}\\nPay £${servicePrice(booking.service)} cash on completion.\\n📞 07479 657705`,
    `LOCATION:${booking.address || 'The Saints Neighbourhood'}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n')
  return new Blob([ics], { type: 'text/calendar' })
}

function buildOutlookLink(booking) {
  // Outlook.com web link
  const start = booking.date + 'T' + booking.time + ':00'
  const endTime = addMinutes(booking.time, SLOT_DURATION_MINS)
  const end = booking.date + 'T' + endTime + ':00'
  const subject = encodeURIComponent('Car Wash – The Saints Shine')
  const body = encodeURIComponent(`Service: ${serviceLabel(booking.service)}\nPay £${servicePrice(booking.service)} cash on completion.\n📞 07479 657705`)
  const loc = encodeURIComponent(booking.address || 'The Saints Neighbourhood')
  return `https://outlook.live.com/calendar/0/deeplink/compose?subject=${subject}&startdt=${start}&enddt=${end}&body=${body}&location=${loc}&path=%2Fcalendar%2Faction%2Fcompose&rru=addevent`
}

// ─── Service helpers ───────────────────────────────────────────────────────
const serviceLabel = s => ({ exterior: 'Exterior Wash', interior: 'Interior Clean', both: 'Full Valet' }[s] || s)
const servicePrice = s => ({ exterior: '10', interior: '10', both: '20' }[s] || '10')
const serviceTagCls = s => ({ exterior: 'tag-exterior', interior: 'tag-interior', both: 'tag-both' }[s] || '')

// ─── Supabase / localStorage helpers ──────────────────────────────────────
async function saveBooking(booking) {
  if (supabase) {
    const { data, error } = await supabase.from('bookings').insert([booking]).select().single()
    if (error) throw error
    return data
  }
  const all = JSON.parse(localStorage.getItem('saints_bookings') || '[]')
  all.push(booking)
  localStorage.setItem('saints_bookings', JSON.stringify(all))
  return booking
}

async function fetchBookings() {
  if (supabase) {
    const { data, error } = await supabase.from('bookings').select('*')
      .order('date', { ascending: true }).order('time', { ascending: true })
    if (error) throw error
    return data
  }
  return JSON.parse(localStorage.getItem('saints_bookings') || '[]')
    .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time))
}

async function fetchBookingsForDate(date) {
  if (supabase) {
    const { data, error } = await supabase.from('bookings').select('time').eq('date', date)
    if (error) throw error
    return data.map(b => b.time)
  }
  const all = JSON.parse(localStorage.getItem('saints_bookings') || '[]')
  return all.filter(b => b.date === date).map(b => b.time)
}

async function updateBookingStatus(id, status) {
  if (supabase) {
    const { error } = await supabase.from('bookings').update({ status }).eq('id', id)
    if (error) throw error
    return
  }
  const all = JSON.parse(localStorage.getItem('saints_bookings') || '[]')
  const idx = all.findIndex(b => b.id === id)
  if (idx !== -1) { all[idx].status = status; localStorage.setItem('saints_bookings', JSON.stringify(all)) }
}

// ─── Visual: Bubbles ───────────────────────────────────────────────────────
function Bubbles() {
  const [bubbles] = useState(() =>
    Array.from({ length: 12 }, (_, i) => ({
      id: i, size: 20 + Math.random() * 60, left: Math.random() * 100,
      delay: Math.random() * 15, duration: 10 + Math.random() * 15,
    }))
  )
  return (
    <>
      {bubbles.map(b => (
        <div key={b.id} className="bubble" style={{
          width: b.size, height: b.size, left: `${b.left}%`, bottom: `-${b.size}px`,
          animationDelay: `${b.delay}s`, animationDuration: `${b.duration}s`,
        }} />
      ))}
    </>
  )
}

function Shield() {
  return (
    <svg className="shield" viewBox="0 0 54 60" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M27 2L4 12v20c0 13 10 23 23 26 13-3 23-13 23-26V12L27 2z" fill="#0a2463" stroke="#ffd700" strokeWidth="2.5"/>
      <text x="27" y="36" textAnchor="middle" fill="white" fontSize="22" fontFamily="Bangers" letterSpacing="1">SS</text>
    </svg>
  )
}

// ─── Booking Form ──────────────────────────────────────────────────────────
const EMPTY_FORM = { name: '', phone: '', email: '', address: '', service: 'exterior', date: '', time: '', notes: '' }

function BookingForm({ onSuccess }) {
  const [form, setForm] = useState(EMPTY_FORM)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [availableSlots, setAvailableSlots] = useState([])
  const [loadingSlots, setLoadingSlots] = useState(false)

  const dates = getAvailableDates()
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }))

  // When date changes, load available slots
  useEffect(() => {
    if (!form.date) { setAvailableSlots([]); return }
    const dateObj = dates.find(d => d.value === form.date)
    if (!dateObj) return
    const allSlots = getSlotsForDay(dateObj.dayOfWeek)

    setLoadingSlots(true)
    set('time', '') // reset time on date change
    fetchBookingsForDate(form.date).then(bookedTimes => {
      const free = allSlots.filter(s => !bookedTimes.includes(s.value))
      setAvailableSlots(free)
      setLoadingSlots(false)
    }).catch(() => {
      setAvailableSlots(allSlots)
      setLoadingSlots(false)
    })
  }, [form.date])

  const handleSubmit = async () => {
    if (!form.name.trim() || !form.phone.trim() || !form.date || !form.time) {
      setError('Please fill in your name, phone number, date and time.')
      return
    }
    setError('')
    setLoading(true)
    try {
      const id = crypto.randomUUID ? crypto.randomUUID() : String(Date.now())
      const booking = {
        id,
        name: form.name.trim(),
        phone: form.phone.trim(),
        email: form.email.trim(),
        address: form.address.trim(),
        service: form.service,
        date: form.date,
        time: form.time,
        notes: form.notes.trim(),
        status: 'confirmed',
        created_at: new Date().toISOString(),
      }
      await saveBooking(booking)
      onSuccess(booking)
    } catch (e) {
      setError('Could not save booking. Please try again or call us directly.')
      console.error(e)
    } finally {
      setLoading(false)
    }
  }

  const selectedDateObj = dates.find(d => d.value === form.date)
  const isWeekend = selectedDateObj && (selectedDateObj.dayOfWeek === 0 || selectedDateObj.dayOfWeek === 6)

  return (
    <>
      <div className="form-row">
        <div className="form-group">
          <label>Your Name *</label>
          <input value={form.name} onChange={e => set('name', e.target.value)} placeholder="Jane Smith" />
        </div>
        <div className="form-group">
          <label>Phone *</label>
          <input value={form.phone} onChange={e => set('phone', e.target.value)} placeholder="07700 900000" type="tel" />
        </div>
      </div>

      <div className="form-group">
        <label>Email <span style={{fontWeight:400,opacity:0.6}}>(for booking confirmation)</span></label>
        <input value={form.email} onChange={e => set('email', e.target.value)} placeholder="jane@example.com" type="email" />
      </div>

      <div className="form-group">
        <label>Address / Where we'll find your car</label>
        <input value={form.address} onChange={e => set('address', e.target.value)} placeholder="12 Saints Road…" />
      </div>

      <div className="form-group">
        <label>Service</label>
        <select value={form.service} onChange={e => set('service', e.target.value)}>
          <option value="exterior">Exterior Wash – £10</option>
          <option value="interior">Interior Clean – £10</option>
          <option value="both">Full Valet (Both) – £20</option>
        </select>
      </div>

      <div className="form-row">
        <div className="form-group">
          <label>Date *</label>
          <select value={form.date} onChange={e => set('date', e.target.value)}>
            <option value="">Pick a date…</option>
            {dates.map(d => <option key={d.value} value={d.value}>{d.label}</option>)}
          </select>
        </div>
        <div className="form-group">
          <label>Time *
            {form.date && <span style={{fontWeight:400,fontSize:'0.75rem',marginLeft:'0.4rem',opacity:0.65}}>
              ({isWeekend ? '9am–5pm' : '4:30–6:30pm'})
            </span>}
          </label>
          <select value={form.time} onChange={e => set('time', e.target.value)} disabled={!form.date || loadingSlots}>
            <option value="">{loadingSlots ? 'Checking availability…' : form.date ? 'Pick a time…' : 'Pick a date first'}</option>
            {availableSlots.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
          {form.date && !loadingSlots && availableSlots.length === 0 && (
            <p style={{color:'#c62828',fontSize:'0.8rem',marginTop:'0.3rem',fontWeight:700}}>
              No slots left on this day — try another date!
            </p>
          )}
        </div>
      </div>

      <div className="info-box">
        💰 <strong>Cash on completion</strong> — the boys collect payment after the wash. No card needed!
      </div>

      <div className="form-group">
        <label>Notes <span style={{fontWeight:400,opacity:0.6}}>(number of cars, special requests)</span></label>
        <textarea value={form.notes} onChange={e => set('notes', e.target.value)} rows={2}
          placeholder="e.g. 2 cars – blue Astra and red Golf" style={{resize:'vertical'}} />
      </div>

      {error && <p style={{color:'#c62828',fontWeight:700,fontSize:'0.88rem',marginBottom:'0.5rem'}}>{error}</p>}

      <button className="btn-book" onClick={handleSubmit} disabled={loading || !form.time}>
        {loading ? '⏳ Booking…' : '🚗 Confirm Booking'}
      </button>
    </>
  )
}

// ─── Add to Calendar buttons ───────────────────────────────────────────────
function AddToCalendar({ booking }) {
  const downloadICS = () => {
    const blob = buildICSBlob(booking)
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'car-wash-booking.ics'
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="cal-buttons">
      <p style={{fontWeight:700,fontSize:'0.88rem',marginBottom:'0.5rem',color:'#0a2463'}}>📅 Add to your calendar:</p>
      <div style={{display:'flex',gap:'0.5rem',flexWrap:'wrap'}}>
        <a className="btn-cal btn-google" href={buildGoogleCalLink(booking)} target="_blank" rel="noopener noreferrer">
          Google Calendar
        </a>
        <a className="btn-cal btn-outlook" href={buildOutlookLink(booking)} target="_blank" rel="noopener noreferrer">
          Outlook
        </a>
        <button className="btn-cal btn-apple" onClick={downloadICS}>
          Apple / iCal
        </button>
      </div>
    </div>
  )
}

// ─── Success Screen ────────────────────────────────────────────────────────
function SuccessScreen({ booking, onReset }) {
  const endTime = addMinutes(booking.time, SLOT_DURATION_MINS)
  const dateObj = new Date(booking.date + 'T12:00:00')
  const friendlyDate = dateObj.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })

  // Format display time
  const [h, m] = booking.time.split(':').map(Number)
  const displayH = h > 12 ? h - 12 : h === 0 ? 12 : h
  const ampm = h < 12 ? 'am' : 'pm'
  const startLabel = `${displayH}:${m === 0 ? '00' : m}${ampm}`

  const [eh, em] = endTime.split(':').map(Number)
  const endDisplayH = eh > 12 ? eh - 12 : eh === 0 ? 12 : eh
  const endAmpm = eh < 12 ? 'am' : 'pm'
  const endLabel = `${endDisplayH}:${em === 0 ? '00' : em}${endAmpm}`

  return (
    <div className="success-box">
      <div className="success-tick">✓</div>
      <h3>Booking Confirmed!</h3>
      <div className="booking-summary">
        <div className="summary-row"><span>👤</span><span>{booking.name}</span></div>
        <div className="summary-row"><span>📅</span><span>{friendlyDate}</span></div>
        <div className="summary-row"><span>🕐</span><span>{startLabel} – {endLabel}</span></div>
        <div className="summary-row"><span>🚗</span><span>{serviceLabel(booking.service)}</span></div>
        <div className="summary-row"><span>💰</span><span>£{servicePrice(booking.service)} cash on completion</span></div>
        {booking.address && <div className="summary-row"><span>📍</span><span>{booking.address}</span></div>}
      </div>

      <AddToCalendar booking={booking} />

      <p style={{fontSize:'0.82rem',color:'#555',marginTop:'1rem',lineHeight:1.5}}>
        Questions? Call or text <strong>07479 657705</strong> or <strong>07900 816528</strong>
      </p>

      <button className="btn-book" style={{marginTop:'1rem',fontSize:'1.1rem'}} onClick={onReset}>
        Book Another Wash
      </button>
    </div>
  )
}

// ─── Admin Panel ───────────────────────────────────────────────────────────
function AdminPanel() {
  const [pin, setPin] = useState('')
  const [unlocked, setUnlocked] = useState(false)
  const [bookings, setBookings] = useState([])
  const [pinError, setPinError] = useState('')
  const [fetching, setFetching] = useState(false)
  const [loadError, setLoadError] = useState('')

  const unlock = async () => {
    if (pin !== ADMIN_PIN) { setPinError('Wrong PIN.'); return }
    setUnlocked(true)
    load()
  }

  const load = async () => {
    setFetching(true)
    try { setBookings(await fetchBookings()) }
    catch (e) { setLoadError(e.message) }
    finally { setFetching(false) }
  }

  const markComplete = async (id) => {
    try {
      await updateBookingStatus(id, 'complete')
      setBookings(bs => bs.map(b => b.id === id ? { ...b, status: 'complete' } : b))
    } catch (e) { alert('Error: ' + e.message) }
  }

  const statusInfo = (b) => {
    if (b.status === 'complete') return { label: '✅ Complete', cls: 'tag-complete' }
    return { label: '⏳ Upcoming', cls: 'tag-oncompletion' }
  }

  const grouped = bookings.reduce((acc, b) => { acc[b.date] = acc[b.date] || []; acc[b.date].push(b); return acc }, {})
  const today = new Date().toISOString().split('T')[0]
  const earnings = bookings.filter(b => b.status === 'complete').reduce((s, b) => s + Number(servicePrice(b.service)), 0)
  const upcoming = bookings.filter(b => b.status !== 'complete').length

  return (
    <div className="admin-panel" style={{marginLeft:'1rem',marginRight:'1rem'}}>
      <h2>⚙️ Admin</h2>
      {!unlocked ? (
        <div className="admin-pin-form">
          <input type="password" placeholder="Enter PIN" value={pin}
            onChange={e => setPin(e.target.value)} onKeyDown={e => e.key === 'Enter' && unlock()} />
          <button className="btn-small" onClick={unlock}>Unlock</button>
          {pinError && <p style={{color:'#ffb3b3',fontSize:'0.85rem',width:'100%'}}>{pinError}</p>}
        </div>
      ) : (
        <>
          <div className="admin-stats">
            <div className="stat"><span className="stat-n">{upcoming}</span><span>Upcoming</span></div>
            <div className="stat"><span className="stat-n">{bookings.filter(b=>b.date===today).length}</span><span>Today</span></div>
            <div className="stat"><span className="stat-n">£{earnings}</span><span>Earned</span></div>
          </div>

          <div style={{display:'flex',gap:'0.5rem',marginBottom:'1rem',alignItems:'center',flexWrap:'wrap'}}>
            <button className="btn-small" onClick={load} disabled={fetching}>{fetching ? '…' : '🔄 Refresh'}</button>
            <span style={{fontSize:'0.78rem',opacity:0.6}}>{supabase ? '🟢 Supabase' : '🟡 localStorage'}</span>
          </div>

          {loadError && <p style={{color:'#ffb3b3',fontSize:'0.85rem',marginBottom:'0.5rem'}}>{loadError}</p>}

          {bookings.length === 0
            ? <p className="no-bookings">No bookings yet — share the link! 🧼</p>
            : Object.entries(grouped).map(([date, dayBookings]) => {
                const d = new Date(date + 'T12:00:00')
                const isToday = date === today
                const isFuture = date > today
                return (
                  <div key={date} style={{marginBottom:'1.25rem'}}>
                    <div className={`day-header ${isToday ? 'today' : ''}`}>
                      {isToday ? '📅 TODAY — ' : ''}{d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}
                      <span style={{opacity:0.7,fontWeight:400,fontSize:'0.85em'}}> · {dayBookings.length} booking{dayBookings.length!==1?'s':''}</span>
                    </div>
                    <div className="booking-list">
                      {dayBookings.map(b => {
                        const st = statusInfo(b)
                        return (
                          <div key={b.id} className="booking-item">
                            <div style={{display:'flex',justifyContent:'space-between',flexWrap:'wrap',gap:'0.3rem'}}>
                              <strong>{b.name}</strong>
                              <span style={{color:'#ffd700',fontWeight:700}}>{b.time}</span>
                            </div>
                            <div style={{display:'flex',gap:'0.3rem',flexWrap:'wrap',margin:'0.25rem 0'}}>
                              <span className={`tag ${serviceTagCls(b.service)}`}>{serviceLabel(b.service)}</span>
                              <span className={`tag ${st.cls}`}>{st.label}</span>
                              <span className="tag" style={{background:'rgba(255,255,255,0.15)'}}>💰 £{servicePrice(b.service)} cash</span>
                            </div>
                            <div style={{fontSize:'0.84rem',opacity:0.9}}>
                              📞 <a href={`tel:${b.phone}`} style={{color:'#90caf9'}}>{b.phone}</a>
                              {b.address && <> · 📍 {b.address}</>}
                            </div>
                            {b.notes && <div style={{fontSize:'0.8rem',opacity:0.7,marginTop:'0.2rem'}}>💬 {b.notes}</div>}
                            {b.status !== 'complete' && (
                              <button className="btn-action btn-green" style={{marginTop:'0.4rem'}} onClick={() => markComplete(b.id)}>
                                🏁 Mark complete
                              </button>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )
              })
          }
        </>
      )}
    </div>
  )
}

// ─── Services Display ──────────────────────────────────────────────────────
const SERVICES = [
  { id:'exterior', name:'Exterior Wash',  price:'£10', priceNote:'per car',          features:['Jet wash','Snow foam & soap wash','Hand-finished clean'] },
  { id:'interior', name:'Interior Clean', price:'£10', priceNote:'per car',          features:['Vacuum','Wipe down','Tidy-up'] },
  { id:'both',     name:'Full Valet',     price:'£20', priceNote:'exterior + interior', features:['Everything above','Best value','Multi-car discount!'] },
]

// ─── App Root ──────────────────────────────────────────────────────────────
export default function App() {
  const [view, setView] = useState('form')
  const [confirmedBooking, setConfirmedBooking] = useState(null)
  const [showAdmin, setShowAdmin] = useState(false)

  return (
    <>
      <Bubbles />

      <div className="hero">
        <Shield />
        <h1 className="hero-title">
          <span className="the">THE</span>
          <span className="saints">SAINTS</span>
          <span className="shine">SHINE</span>
        </h1>
        <p className="hero-sub">LOCAL CAR WASH BY HARRY, SEB, JAKE &amp; TOBY</p>
      </div>

      <div className="discount-banner">
        🚗 MULTI-CAR DISCOUNT AVAILABLE — mention it in your notes!
      </div>

      <div className="services">
        {SERVICES.map(s => (
          <div className="service-card" key={s.id}>
            <h3>{s.name}</h3>
            <div className="service-price">{s.price}<span><br/>{s.priceNote}</span></div>
            <ul>{s.features.map(f => <li key={f}>{f}</li>)}</ul>
          </div>
        ))}
      </div>

      <div className="booking-section">
        <div className="booking-card">
          <h2>📅 Book Your Wash</h2>
          {view === 'form'
            ? <BookingForm onSuccess={b => { setConfirmedBooking(b); setView('success') }} />
            : <SuccessScreen booking={confirmedBooking} onReset={() => { setView('form'); setConfirmedBooking(null) }} />
          }
        </div>
      </div>

      <div className="hours-note">
        <strong>Opening hours:</strong> Mon–Fri 4:30pm–6:30pm &nbsp;·&nbsp; Sat–Sun 9am–5pm<br/>
        <span style={{opacity:0.75,fontSize:'0.85em'}}>45-minute slots · Cash payment on completion</span>
      </div>

      <div className="footer">
        <div className="footer-phones">
          <a href="tel:07479657705">07479 657705</a>&nbsp;|&nbsp;<a href="tel:07900816528">07900 816528</a>
        </div>
        <div className="footer-tagline">FRIENDLY · RELIABLE · HARDWORKING · GREAT VALUE</div>
        <p className="footer-note">Thanks for supporting local young entrepreneurs! ❤️</p>
      </div>

      <div className="admin-toggle">
        <button className="btn-admin" onClick={() => setShowAdmin(s => !s)}>
          {showAdmin ? '▲ Hide admin' : '▼ Admin / view bookings'}
        </button>
      </div>
      {showAdmin && <AdminPanel />}
      <div style={{height:'2rem'}} />
    </>
  )
}
