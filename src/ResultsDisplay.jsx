import { useEffect, useMemo, useRef, useState } from 'react'
import { auth, db } from './firebase.js'
import { onAuthStateChanged } from 'firebase/auth'
import { collection, doc, onSnapshot } from 'firebase/firestore'
import { Maximize, Minimize, Sun, Moon, EyeOff, Eye, PartyPopper } from 'lucide-react'

const DONUT_COLORS = ['#5b8a63', '#7972a5', '#d58869', '#66869b', '#a48a4a', '#905e74', '#4b7855', '#b97e57', '#54778d', '#675b88', '#6b815e', '#8d9289']
const AVATAR_COLORS = ['peach', 'lavender', 'blue', 'mint', 'sand', 'pink']

// Màn hình phụ trình chiếu kết quả bầu cử (route độc lập: #/display).
// Đọc realtime từ Firebase và đồng bộ vòng/chế độ qua BroadcastChannel 'election_display'.
export default function ResultsDisplay({ electionId = 'current' }) {
  const [election, setElection] = useState(null)
  const [candidates, setCandidates] = useState([])
  const [tallies, setTallies] = useState({})
  const [round, setRound] = useState(1)
  const [waiting, setWaiting] = useState(false)
  const [authReady, setAuthReady] = useState(false)
  const [error, setError] = useState('')
  const [theme, setTheme] = useState('light')
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [clock, setClock] = useState(() => new Date())
  const [announce, setAnnounce] = useState(0)
  const channelRef = useRef(null)

  useEffect(() => {
    const saved = localStorage.getItem('election-display-theme')
    if (saved === 'dark' || saved === 'light') setTheme(saved)
  }, [])
  useEffect(() => {
    if (theme === 'dark') localStorage.setItem('election-display-theme', 'dark')
    else localStorage.removeItem('election-display-theme')
  }, [theme])

  // Đồng bộ vòng bầu và chế độ Màn hình chờ với màn hình chính (BroadcastChannel).
  useEffect(() => {
    if (!('BroadcastChannel' in window)) return
    const channel = new BroadcastChannel('election_display')
    channelRef.current = channel
    const post = message => { try { channel.postMessage(message) } catch { /* channel đã đóng */ } }
    channel.onmessage = event => {
      const data = event.data || {}
      if (data.type === 'SET_ROUND' && Number.isInteger(data.round)) setRound(data.round)
      else if (data.type === 'SET_WAITING' || data.type === 'TOGGLE_RESULTS') setWaiting(Boolean(data.waiting ?? data.show ?? true))
      else if (data.type === 'ANNOUNCE_WINNERS') setAnnounce(value => value + 1)
    }
    post({ type: 'DISPLAY_READY' })
    post({ type: 'STATE_SYNC', round, waiting })
    const onUnload = () => post({ type: 'DISPLAY_CLOSE' })
    window.addEventListener('beforeunload', onUnload)
    return () => {
      window.removeEventListener('beforeunload', onUnload)
      try { channel.close() } catch { /* ignore */ }
    }
  }, [])

  useEffect(() => {
    if (channelRef.current) channelRef.current.postMessage({ type: 'STATE_SYNC', round, waiting })
  }, [round, waiting])

  // Đồng hồ hệ thống realtime.
  useEffect(() => {
    const tick = () => setClock(new Date())
    tick()
    const id = window.setInterval(tick, 1000)
    return () => window.clearInterval(id)
  }, [])

  // Chế độ fullscreen.
  useEffect(() => {
    const onChange = () => setIsFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])
  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen?.()
    else document.documentElement.requestFullscreen?.()
  }

  // Chờ Firebase auth (cửa sổ popup dùng đăng nhập cùng session).
  useEffect(() => {
    if (!auth) { setAuthReady(true); return }
    return onAuthStateChanged(auth, () => setAuthReady(true))
  }, [auth])

  // Lắng nghe dữ liệu realtime từ Firebase.
  useEffect(() => {
    if (!db) return
    const unsubs = []
    unsubs.push(onSnapshot(doc(db, 'elections', electionId), snap => {
      const data = snap.exists() ? snap.data() : null
      setElection(data)
      if (data?.activeRound) setRound(data.activeRound)
    }, error => setError(`Không đọc được kỳ bầu cử: ${error.message}`)))
    unsubs.push(onSnapshot(collection(db, 'elections', electionId, 'candidates'), snap => {
      setCandidates(snap.docs.map((item, index) => {
        const data = item.data()
        const initials = data.initials || (data.name || '?').trim().split(/\s+/).slice(-2).map(part => part[0]).join('').toUpperCase()
        return { ...data, id: item.id, elected: data.electedRound1 === true, initials, color: data.color || AVATAR_COLORS[index % AVATAR_COLORS.length], sector: data.sector || '' }
      }))
    }, error => setError(`Không đọc được danh sách ứng viên: ${error.message}`)))
    return () => unsubs.forEach(unsubscribe => unsubscribe())
  }, [db, authReady, electionId])

  useEffect(() => {
    if (!db || !authReady) return
    return onSnapshot(collection(db, 'elections', electionId, 'tallies', `round${round}`, 'candidates'), snap => {
      const result = {}
      snap.docs.forEach(item => { result[item.id] = item.data().votes || 0 })
      setTallies(result)
    }, error => setError(`Không đọc được số phiếu vòng ${round}: ${error.message}`))
  }, [db, authReady, electionId, round])

  // Xếp hạng theo số phiếu của vòng đang chiếu.
  // Tính tổng số phiếu để tính %
  const totalVotes = useMemo(() => {
    return Object.values(tallies).reduce((sum, v) => sum + v, 0);
  }, [tallies]);
  const maxVotes = useMemo(() => {
    return Math.max(...Object.values(tallies), 1);
  }, [tallies]);

  const seats = round === 1 ? Number(election?.round1Seats) || 11 : Number(election?.round2Seats) || 5;
  const finalized = round === 1 ? election?.round1Finalized : election?.round2Finalized;
  const finalizedIds = round === 1 ? election?.round1WinnerIds : election?.round2WinnerIds;

  const winnerIds = useMemo(() => {
    if (finalized && finalizedIds && finalizedIds.length) return finalizedIds;
    return candidates
      .filter(person => person.active !== false)
      .sort((a, b) => {
        const votesA = tallies[a.id] || 0;
        const votesB = tallies[b.id] || 0;
        if (votesB !== votesA) return votesB - votesA;
        return String(a.name || '').localeCompare(String(b.name || ''), 'vi');
      })
      .slice(0, seats)
      .map(person => person.id);
  }, [candidates, tallies, seats, finalized, finalizedIds]);

  const ranked = useMemo(() => candidates
    .filter(person => person.active !== false && (round === 1 || person.elected))
    .map(person => ({ ...person, votes: tallies[person.id] || 0 }))
    .sort((a, b) => {
      const aWinner = winnerIds.includes(a.id);
      const bWinner = winnerIds.includes(b.id);

      if (aWinner !== bWinner) return aWinner ? -1 : 1;
      if (b.votes !== a.votes) return b.votes - a.votes;
      return String(a.name || '').localeCompare(String(b.name || ''), 'vi');
    }), [candidates, tallies, round, winnerIds]);
  const thresholdVotes = useMemo(() => {
    if (!winnerIds.length) return 0
    return Math.min(...winnerIds.map(id => (ranked.find(person => person.id === id)?.votes) || 0))
  }, [winnerIds, ranked])
  const tieIds = useMemo(() => ranked
    .filter(person => !winnerIds.includes(person.id) && person.votes === thresholdVotes && thresholdVotes > 0)
    .map(person => person.id), [ranked, winnerIds, thresholdVotes])

  // Hiệu ứng công bố người trúng cử (vòng tối đa 5 giây).
  useEffect(() => {
    if (!announce) return
    const id = window.setTimeout(() => setAnnounce(0), 5000)
    return () => window.clearTimeout(id)
  }, [announce])

  if (!db) return <div className="display-screen light">Cần cấu hình Firebase.</div>

  const statusText = election?.completed ? 'ĐÃ HOÀN TẤT' : election?.status === 'open' ? 'ĐANG BỎ PHIẾU' : 'ĐÃ ĐÓNG'

  return (
    <div className={`display-screen ${theme}${announce > 0 ? ' announcing' : ''}`}>
      <header className="display-header">
        <div className="display-title">
          <span className="display-eyebrow">KỲ BẦU CỬ</span>
          <b>{election?.name || 'Kỳ bầu cử'}</b>
          <small>{election?.term || '—'}</small>
        </div>
        <div className="display-round">Vòng {round}</div>
        <div className="display-status">{statusText}</div>
        <div className="display-clock">{clock.toLocaleTimeString('vi-VN', { hour12: false })} · {clock.toLocaleDateString('vi-VN')}</div>
        <div className="display-controls">
          <button className={`display-tool ${theme === 'dark' ? 'active' : ''}`} onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} title="Chuyển đổi Theme Sáng/Tối">
            {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
          </button>
          <button className="display-tool" onClick={toggleFullscreen} title={isFullscreen ? 'Thoát Fullscreen' : 'Fullscreen'}>
            {isFullscreen ? <Minimize size={16} /> : <Maximize size={16} />}
          </button>
        </div>
      </header>
      <div className="display-toolbar">
        <div className="display-round-switch">
          {[1, 2].map(value => <button key={value} className={round === value ? 'selected' : ''} onClick={() => setRound(value)}>Vòng {value}</button>)}
        </div>
        <button className={`display-tool ${waiting ? 'active' : ''}`} onClick={() => setWaiting(value => !value)}>
          {waiting ? <EyeOff size={15} /> : <Eye size={15} />}
          {waiting ? 'Đang chờ công bố' : 'Màn hình chờ'}
        </button>
        <button className="display-tool" onClick={() => setAnnounce(value => value + 1)}><PartyPopper size={15} /> Hiệu ứng công bố</button>
        <span className="display-toolbar-hint">Đồng bộ vòng/chế độ với màn hình chính qua BroadcastChannel.</span>
      </div>
      {error && <div className="display-error">{error}</div>}
      {authReady && !error && (
        <div className="display-main">
          <section className="display-left">
            <div className="display-panel panel">
              <div className="display-panel-title">Xếp hạng số phiếu &amp; tỷ lệ (%)</div>
              <div className="dbar-chart">
                {ranked.map((person, index) => {
                  const winner = winnerIds.includes(person.id)
                  const tie = tieIds.includes(person.id)
                  const widthPct = Math.max(2, Math.round((person.votes / maxVotes) * 100))
                  return (
                    <div className="dbar-row" key={person.id}>
                      <span className="dbar-rank">{index + 1}</span>
                      <span className="dbar-name" title={person.name}>{person.name}</span>
                      <div className="dbar-track">
                        <i className={`dbar-fill ${winner ? 'winner' : tie ? 'tie' : ''}`} style={{ width: `${widthPct}%` }} />
                        {thresholdVotes > 0 && !winner && person.votes === thresholdVotes && <i className="dbar-threshold" style={{ left: `${(thresholdVotes / maxVotes) * 100}%`, opacity: waiting ? 0 : 1 }} />}
                        <span className="dbar-label">{waiting ? '——' : `${person.votes} phiếu · ${totalVotes ? Math.round((person.votes / totalVotes) * 100) : 0}%`}</span>
                      </div>
                    </div>
                  )
                })}
              </div>
              <div className="display-legend">
                <span><i className="swatch winner" /> Nhóm trúng cử theo chỉ tiêu vòng</span>
                <span><i className="swatch tie" /> Hòa phiếu ở ranh giới ngưỡng</span>
                <span><i className="swatch other" /> Ứng viên khác</span>
              </div>
            </div>
            <div className="display-panel panel">
              <div className="display-panel-title">Phân bổ tỷ trọng phiếu bầu</div>
              <Donut rows={ranked} totalVotes={totalVotes} waiting={waiting} />
            </div>
          </section>
          <section className="display-right">
            <div className="display-panel panel">
              <div className="display-panel-title">Chi tiết từng ứng viên</div>
              {ranked.map((person, index) => {
                const winner = winnerIds.includes(person.id)
                const tie = tieIds.includes(person.id)
                return (
                  <div className={`dcard ${winner ? 'winner' : ''} ${tie ? 'tie' : ''}`} key={person.id}>
                    <div className="dcard-head"><span className="dcard-rank">#{index + 1}</span><span className={`status-chip ${winner ? 'elected' : 'pending'}`}>{winner ? 'Trúng cử' : 'Chưa trúng cử'}</span></div>
                    <div className="dcard-person">
                      <div className="dcard-avatar" style={{ background: AVATAR_COLORS[index % AVATAR_COLORS.length] }}>{person.initials}</div>
                      <div><b>{person.name}</b><small>{person.sector || '—'}</small></div>
                    </div>
                    <div className="dcard-stats"><b>{waiting ? '——' : `${person.votes} phiếu`}</b><span>{waiting ? '——' : `${totalVotes ? Math.round((person.votes / totalVotes) * 100) : 0}%`}</span></div>
                  </div>
                )
              })}
            </div>
          </section>
        </div>
      )}
      {!authReady && <div className="display-waiting">Đang kiểm tra đăng nhập…</div>}
      {waiting && authReady && !error && <div className="display-waiting">Đang chờ công bố kết quả…</div>}
    </div>
  )
}

function Donut({ rows, totalVotes, waiting }) {
  const size = 190
  const radius = 78
  const circumference = 2 * Math.PI * radius
  let accumulated = 0
  const segments = rows.map((person, index) => {
    const fraction = totalVotes > 0 ? person.votes / totalVotes : 0
    const start = accumulated * circumference
    accumulated += fraction
    return { id: person.id, fraction, start }
  })
  return (
    <div className="display-donut">
      <svg viewBox={`0 0 ${size} ${size}`} className="display-donut-svg">
        <g transform={`rotate(-90 ${size / 2} ${size / 2})`}>
          <circle cx={size / 2} cy={size / 2} r={radius} fill="none" strokeWidth={26} stroke={DONUT_COLORS[0]} strokeDasharray={`${circumference} ${circumference}`} strokeDashoffset={0} opacity={0.15} />
          {segments.map(segment => segment.fraction > 0 && (
            <circle key={segment.id} cx={size / 2} cy={size / 2} r={radius} fill="none" strokeWidth={26} stroke={DONUT_COLORS[segment.id % DONUT_COLORS.length]} strokeDasharray={`${Math.max(0, segment.fraction * circumference - 0.5)} ${Math.max(0.5, circumference - Math.max(0, segment.fraction * circumference - 0.5))}`} strokeDashoffset={-segment.start} />
          ))}
        </g>
        <text x="50%" y="47%" textAnchor="middle" className="display-donut-total">{waiting ? '——' : totalVotes}</text>
        <text x="50%" y="60%" textAnchor="middle" className="display-donut-caption">phiếu</text>
      </svg>
      <div className="display-donut-legend">
        {rows.map((person, index) => <span key={person.id}><i style={{ background: DONUT_COLORS[index % DONUT_COLORS.length] }} /> {person.name} · {totalVotes > 0 ? Math.round((person.votes / totalVotes) * 100) : 0}%</span>)}
      </div>
    </div>
  )
}
