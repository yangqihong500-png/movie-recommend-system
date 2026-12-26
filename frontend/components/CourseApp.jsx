'use client';
import {useEffect, useState} from 'react';

async function api(url, options = {}) {
  const response = await fetch(`/api${url}`, {credentials: 'same-origin', ...options, headers: {'Content-Type': 'application/json', ...options.headers}});
  const data = await response.json().catch(() => ({error: '服务暂时不可用，请稍后重试。'}));
  if (!response.ok) throw new Error(data.error || '请求失败。');
  return data;
}

const PAGE_SIZE = 20;

/* Minimal line icons (24×24, stroke-based) */
const ICONS = {
  logo: <><path d="M20.2 6 3 11l-.9-2.4c-.3-1.1.3-2.2 1.3-2.5l13.5-4c1.1-.3 2.2.3 2.5 1.3Z"/><path d="m6.2 5.3 3.1 3.9"/><path d="m12.4 3.4 3.1 4"/><path d="M3 11h18v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/></>,
  compass: <><circle cx="12" cy="12" r="10"/><path d="m16.24 7.76-2.12 6.36-6.36 2.12 2.12-6.36z"/></>,
  activity: <path d="M22 12h-4l-3 9L9 3l-3 9H2"/>,
  chart: <><path d="M3 3v18h18"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/></>,
  users: <><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></>,
  star: <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01z"/>,
  heart: <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>,
  search: <><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></>,
  shuffle: <><path d="M2 18h1.4c1.3 0 2.5-.6 3.3-1.7l6.1-8.6c.7-1.1 2-1.7 3.3-1.7H22"/><path d="m18 2 4 4-4 4"/><path d="M2 6h1.9c1.5 0 2.9.9 3.6 2.2"/><path d="M22 18h-5.9c-1.3 0-2.6-.7-3.3-1.8l-.5-.8"/><path d="m18 14 4 4-4 4"/></>,
  refresh: <><path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/></>,
  x: <><path d="M18 6 6 18"/><path d="m6 6 12 12"/></>,
  left: <path d="m15 18-6-6 6-6"/>,
  right: <path d="m9 18 6-6-6-6"/>,
  logout: <><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/></>,
  user: <><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></>,
  external: <><path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></>,
  arrow: <><path d="M7 17 17 7"/><path d="M7 7h10v10"/></>,
  check: <path d="M20 6 9 17l-5-5"/>,
  trash: <><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></>,
  flame: <path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>,
  play: <polygon points="6 4 20 12 6 20 6 4"/>,
  pause: <><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></>,
  spark: <path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3L12 3Z"/>,
  sliders: <><line x1="4" x2="4" y1="21" y2="14"/><line x1="4" x2="4" y1="10" y2="3"/><line x1="12" x2="12" y1="21" y2="12"/><line x1="12" x2="12" y1="8" y2="3"/><line x1="20" x2="20" y1="21" y2="16"/><line x1="20" x2="20" y1="12" y2="3"/><line x1="2" x2="6" y1="14" y2="14"/><line x1="10" x2="14" y1="8" y2="8"/><line x1="18" x2="22" y1="16" y2="16"/></>,
  terminal: <><polyline points="4 17 10 11 4 5"/><line x1="12" x2="20" y1="19" y2="19"/></>,
};

function Icon({name, size = 20, fill = false, className = ''}) {
  return <svg className={`icon ${className}`} width={size} height={size} viewBox="0 0 24 24" fill={fill ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICONS[name]}</svg>;
}

function IconButton({icon, label, className = '', size = 20, ...props}) {
  return <button type="button" className={`icon-btn ${className}`} aria-label={label} title={label} {...props}><Icon name={icon} size={size}/></button>;
}

const PRIMARY_NAV = [
  ['discover', '发现', 'compass'],
  ['personal', '为你推荐', 'heart'],
  ['history', '我的评分', 'star'],
];

const LAB_VIEWS = [
  ['stream', '实时流监控', 'activity'],
  ['eval', '算法评估', 'chart'],
  ['demo', '历史用户', 'users'],
];

const GENRES = [
  ['', '全部'],
  ['Action', '动作'],
  ['Sci-Fi', '科幻'],
  ['Drama', '剧情'],
  ['Comedy', '喜剧'],
  ['Crime', '犯罪'],
  ['Thriller', '惊悚'],
  ['Mystery', '悬疑'],
  ['Romance', '爱情'],
  ['Animation', '动画'],
  ['Adventure', '冒险'],
  ['Fantasy', '奇幻'],
  ['Horror', '恐怖'],
  ['War', '战争'],
  ['Documentary', '纪录片'],
];

const GENRE_LABELS = Object.fromEntries(GENRES);

function splitTitle(title = '') {
  const year = title.match(/\((\d{4})\)\s*$/)?.[1] || '';
  return {name: title.replace(/\s*\(\d{4}\)\s*$/, ''), year};
}
const displayName = movie => movie.titleZh || splitTitle(movie.title).name;
const genreText = (genres, count = 2) => genres && genres !== '(no genres listed)'
  ? genres.split('|').slice(0, count).map(item => GENRE_LABELS[item] || item).join(' · ')
  : '';
const formatTime = ts => new Date(ts).toLocaleTimeString('zh-CN', {hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit'});

function Cover({movie}) {
  const [failed, setFailed] = useState(false);
  const {year} = splitTitle(movie.title);
  const title = displayName(movie);
  useEffect(() => { setFailed(false); }, [movie.posterUrl, movie.movieId]);
  if (movie.posterUrl && !failed) {
    return <div className="cover"><img src={movie.posterUrl} alt={`${title} 海报`} loading="lazy" onError={() => setFailed(true)}/></div>;
  }
  return <div className="cover cover-text" style={{'--hue': (movie.movieId * 47) % 360}}>
    <strong>{title}</strong>
    {year && <span>{year}</span>}
  </div>;
}

function Stars({value, onChange, label, allowToggleClear = true}) {
  const [hover, setHover] = useState(null);
  const current = value === undefined || value === null || value === '' ? 0 : Number(value);
  const shown = hover ?? current;
  return <div className="stars" role="group" aria-label={label} onMouseLeave={() => setHover(null)}>
    {[1, 2, 3, 4, 5].map(i => <span key={i} className={`star ${shown >= i ? 'full' : shown >= i - 0.5 ? 'half' : ''}`}>
      {[i - 0.5, i].map(score => <button key={score} type="button" aria-label={`${score} 分`} aria-pressed={current === score}
        onMouseEnter={() => setHover(score)} onFocus={() => setHover(score)} onBlur={() => setHover(null)}
        onClick={() => onChange(allowToggleClear && current === score ? undefined : score)}/>)}
    </span>)}
    <span className="stars-value">{shown ? shown.toFixed(1) : ''}</span>
  </div>;
}

function MovieCard({movie, rank, editable, value, myRating, onRate, onRemove, onDetail, predicted = false}) {
  const {year} = splitTitle(movie.title);
  const title = displayName(movie);
  const reasonAnchor = movie.reason ? (movie.reason.titleZh || splitTitle(movie.reason.title).name) : '';
  return <article className="card">
    <button className="card-cover" onClick={() => onDetail(movie)} aria-label={`查看 ${title}`}>
      <Cover movie={movie}/>
      {rank && <span className={`rank ${rank <= 3 ? 'top' : ''}`}>{rank}</span>}
      {myRating !== undefined && !editable && <span className="rated-badge" title={`我已评分 ${Number(myRating).toFixed(1)}`}><Icon name="star" size={11} fill/>{Number(myRating).toFixed(1)}</span>}
      <span className="card-fab"><Icon name="arrow" size={18}/></span>
    </button>
    <button className="card-title" onClick={() => onDetail(movie)} title={movie.title}>{title}</button>
    <p className="card-meta">{[year, genreText(movie.genres)].filter(Boolean).join(' · ') || '—'}</p>
    <p className="card-score">
      {predicted
        ? <><Icon name="heart" size={12} fill/><b>{Number(movie.rating).toFixed(2)}</b><span>预测</span></>
        : movie.averageRating
          ? <><Icon name="star" size={12} fill/><b>{Number(movie.averageRating).toFixed(1)}</b><span>{movie.ratingCount} 人</span></>
          : <span>暂无评分</span>}
    </p>
    {movie.reason && <p className="card-reason" title={`因为你给《${reasonAnchor}》打了 ${Number(movie.reason.userRating).toFixed(1)} 分（隐向量相似度 ${Math.round(movie.reason.similarity * 100)}%）`}>
      <Icon name="spark" size={11}/>因《{reasonAnchor}》{Number(movie.reason.userRating).toFixed(1)}分
    </p>}
    {editable && <div className="rate-row">
      <Stars value={value} label={`为 ${title} 评分`} onChange={score => onRate(movie.movieId, score)} allowToggleClear={!onRemove}/>
      {onRemove && <IconButton icon="trash" label={`撤销对 ${title} 的评分`} size={15} className="rate-del" onClick={() => onRemove(movie)}/>}
    </div>}
  </article>;
}

function Skeleton({count = 10}) {
  return <div className="grid" aria-hidden="true">
    {Array.from({length: count}, (_, i) => <div key={i} className="card skeleton"><div className="cover"/><i/><i/></div>)}
  </div>;
}

function Modal({onClose, label, className = '', children}) {
  useEffect(() => {
    const onKey = event => {if (event.key === 'Escape') onClose();};
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return <div className="backdrop" onMouseDown={event => {if (event.target === event.currentTarget) onClose();}}>
    <section className={`modal ${className}`} role="dialog" aria-modal="true" aria-labelledby={label}>
      <IconButton icon="x" label="关闭" className="modal-close" onClick={onClose}/>
      {children}
    </section>
  </div>;
}

/* ============ Pure SVG Charts ============ */
function RadarChart({genres = []}) {
  const count = genres.length;
  if (count < 3) {
    return <div className="radar-empty">至少评分 3 部不同类型电影后生成画像雷达图</div>;
  }
  const size = 220;
  const cx = size / 2;
  const cy = size / 2;
  const r = 72;
  const point = (index, ratio) => {
    const angle = (Math.PI * 2 * index) / count - Math.PI / 2;
    return [cx + Math.cos(angle) * r * ratio, cy + Math.sin(angle) * r * ratio];
  };
  const rings = [0.33, 0.66, 1].map(ratio =>
    genres.map((_, i) => point(i, ratio).join(',')).join(' ')
  );
  const dataPoints = genres.map((g, i) => point(i, Math.max(0.15, g.score)).join(',')).join(' ');
  return <svg className="radar-svg" viewBox={`0 0 ${size} ${size}`} role="img" aria-label="个人观影类型偏好雷达图">
    {rings.map((pts, i) => <polygon key={i} points={pts} fill="none" stroke="rgba(255,255,255,.12)" strokeWidth="1"/>)}
    {genres.map((_, i) => {
      const [x, y] = point(i, 1);
      return <line key={i} x1={cx} y1={cy} x2={x} y2={y} stroke="rgba(255,255,255,.1)" strokeWidth="1"/>;
    })}
    <polygon points={dataPoints} fill="color-mix(in srgb, var(--accent) 28%, transparent)" stroke="var(--accent)" strokeWidth="2"/>
    {genres.map((g, i) => {
      const [x, y] = point(i, Math.max(0.15, g.score));
      const [lx, ly] = point(i, 1.24);
      return <g key={g.genre}>
        <circle cx={x} cy={y} r="3" fill="var(--accent)"/>
        <text x={lx} y={ly} textAnchor="middle" dominantBaseline="central" className="svg-label">{g.label}</text>
      </g>;
    })}
  </svg>;
}

function ThroughputChart({series = []}) {
  const w = 520;
  const h = 150;
  const pad = {top: 12, right: 12, bottom: 22, left: 28};
  const innerW = w - pad.left - pad.right;
  const innerH = h - pad.top - pad.bottom;
  const maxVal = Math.max(5, ...series.map(d => d.count));
  const stepX = series.length > 1 ? innerW / (series.length - 1) : innerW;
  const coords = series.map((d, i) => [
    pad.left + i * stepX,
    pad.top + innerH - (d.count / maxVal) * innerH,
  ]);
  const linePath = coords.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
  const areaPath = coords.length
    ? `${linePath} L${coords[coords.length - 1][0].toFixed(1)},${(pad.top + innerH).toFixed(1)} L${pad.left},${(pad.top + innerH).toFixed(1)} Z`
    : '';
  return <svg className="chart-svg" viewBox={`0 0 ${w} ${h}`} role="img" aria-label="近 60 秒实时吞吐量趋势">
    {[0, 0.5, 1].map(t => {
      const y = pad.top + innerH * (1 - t);
      return <g key={t}>
        <line x1={pad.left} y1={y} x2={w - pad.right} y2={y} stroke="rgba(255,255,255,.08)" strokeDasharray="3 3"/>
        <text x={pad.left - 6} y={y} textAnchor="end" dominantBaseline="central" className="svg-axis">{Math.round(maxVal * t)}</text>
      </g>;
    })}
    {areaPath && <path d={areaPath} fill="color-mix(in srgb, var(--accent) 22%, transparent)"/>}
    {linePath && <path d={linePath} fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinejoin="round"/>}
    <text x={pad.left} y={h - 6} className="svg-axis">-60s</text>
    <text x={w - pad.right} y={h - 6} textAnchor="end" className="svg-axis">现在</text>
  </svg>;
}

function HyperparamChart({grid = []}) {
  if (!grid.length) return null;
  const w = 480;
  const h = 230;
  const pad = {top: 22, right: 20, bottom: 34, left: 46};
  const innerW = w - pad.left - pad.right;
  const innerH = h - pad.top - pad.bottom;
  const regs = [...new Set(grid.map(d => d.regParam))].sort((a, b) => a - b);
  const ranks = [...new Set(grid.map(d => d.rank))].sort((a, b) => a - b);
  const minR = Math.floor(Math.min(...grid.map(d => d.rmse)) * 50) / 50 - 0.01;
  const maxR = Math.ceil(Math.max(...grid.map(d => d.rmse)) * 50) / 50 + 0.01;
  const colors = ['#38bdf8', '#ff4d5e', '#a78bfa'];
  const xOf = idx => pad.left + (innerW * idx) / Math.max(1, regs.length - 1);
  const yOf = val => pad.top + innerH - ((val - minR) / Math.max(0.01, maxR - minR)) * innerH;

  return <svg className="chart-svg" viewBox={`0 0 ${w} ${h}`} role="img" aria-label="超参数网格 RMSE 折线图">
    {[0, 0.25, 0.5, 0.75, 1].map(t => {
      const val = minR + (maxR - minR) * t;
      const y = yOf(val);
      return <g key={t}>
        <line x1={pad.left} y1={y} x2={w - pad.right} y2={y} stroke="rgba(255,255,255,.08)" strokeDasharray="3 3"/>
        <text x={pad.left - 8} y={y} textAnchor="end" dominantBaseline="central" className="svg-axis">{val.toFixed(2)}</text>
      </g>;
    })}
    {regs.map((reg, i) => <text key={reg} x={xOf(i)} y={h - 10} textAnchor="middle" className="svg-axis">λ={reg}</text>)}
    {ranks.map((rank, ri) => {
      const pts = regs.map((reg, i) => {
        const hit = grid.find(g => g.rank === rank && g.regParam === reg);
        return hit ? {...hit, x: xOf(i), y: yOf(hit.rmse)} : null;
      }).filter(Boolean);
      const pathD = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
      const color = colors[ri % colors.length];
      return <g key={rank}>
        <path d={pathD} fill="none" stroke={color} strokeWidth="2.2"/>
        {pts.map(p => <g key={`${rank}-${p.regParam}`}>
          <circle cx={p.x} cy={p.y} r={p.selected ? 5.5 : 3.5} fill={p.selected ? '#fff' : color} stroke={color} strokeWidth={p.selected ? 2.5 : 0}/>
          {p.selected && <text x={p.x - 10} y={p.y + 18} textAnchor="end" className="svg-highlight">线上配置 ({p.rmse.toFixed(4)})</text>}
        </g>)}
      </g>;
    })}
    <g transform={`translate(${pad.left}, 8)`}>
      {ranks.map((rank, ri) => <g key={rank} transform={`translate(${ri * 84}, 0)`}>
        <rect width="12" height="3" y="4" rx="1.5" fill={colors[ri % colors.length]}/>
        <text x="17" y="9" className="svg-axis">rank={rank}</text>
      </g>)}
    </g>
  </svg>;
}

function ScoreCurveChart({curve = []}) {
  if (!curve.length) return null;
  const w = 480;
  const h = 230;
  const pad = {top: 22, right: 20, bottom: 34, left: 40};
  const innerW = w - pad.left - pad.right;
  const innerH = h - pad.top - pad.bottom;
  const xOf = val => pad.left + (val / 7) * innerW;
  const yOf = val => pad.top + innerH - ((val - 0) / 5.5) * innerH;
  const hardPath = curve.map((p, i) => `${i === 0 ? 'M' : 'L'}${xOf(p.x).toFixed(1)},${yOf(p.hardClip).toFixed(1)}`).join(' ');
  const smoothPath = curve.map((p, i) => `${i === 0 ? 'M' : 'L'}${xOf(p.x).toFixed(1)},${yOf(p.smoothTanh).toFixed(1)}`).join(' ');

  return <svg className="chart-svg" viewBox={`0 0 ${w} ${h}`} role="img" aria-label="硬截断与分段平滑 tanh 曲线对比">
    {[1, 2, 3, 4, 5].map(v => <g key={v}>
      <line x1={pad.left} y1={yOf(v)} x2={w - pad.right} y2={yOf(v)} stroke="rgba(255,255,255,.08)" strokeDasharray="3 3"/>
      <text x={pad.left - 8} y={yOf(v)} textAnchor="end" dominantBaseline="central" className="svg-axis">{v}.0</text>
    </g>)}
    {[0, 1, 2, 3, 4, 5, 6, 7].map(v => <text key={v} x={xOf(v)} y={h - 10} textAnchor="middle" className="svg-axis">{v}</text>)}
    <path d={hardPath} fill="none" stroke="rgba(255,255,255,.4)" strokeWidth="2" strokeDasharray="6 4"/>
    <path d={smoothPath} fill="none" stroke="var(--accent)" strokeWidth="2.5"/>
    <g transform={`translate(${pad.left}, 8)`}>
      <line x1="0" y1="6" x2="18" y2="6" stroke="rgba(255,255,255,.45)" strokeWidth="2" strokeDasharray="5 3"/>
      <text x="24" y="10" className="svg-axis">硬截断 clip(0.5, 5.0)</text>
      <line x1="168" y1="6" x2="186" y2="6" stroke="var(--accent)" strokeWidth="2.5"/>
      <text x="192" y="10" className="svg-axis">分段 C¹ 平滑 tanh</text>
    </g>
  </svg>;
}

export default function CourseApp() {
  const [user, setUser] = useState(null);
  const [tab, setTab] = useState('discover'); // 'discover' | 'personal' | 'history' | 'lab'
  const [labView, setLabView] = useState('stream'); // 'stream' | 'eval' | 'demo'
  const [movies, setMovies] = useState([]);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [genre, setGenre] = useState('');
  const [sort, setSort] = useState('popular');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [ratings, setRatings] = useState([]);
  const [userRatingMap, setUserRatingMap] = useState({});
  const [tuneMovies, setTuneMovies] = useState([]);
  const [showTune, setShowTune] = useState(false);
  const [draft, setDraft] = useState({});
  const [recommendations, setRecommendations] = useState([]);
  const [profile, setProfile] = useState(null);
  const [stale, setStale] = useState(false);
  const [job, setJob] = useState(null);
  const [demoId, setDemoId] = useState('1');
  const [demo, setDemo] = useState(null);
  const [liveData, setLiveData] = useState(null);
  const [simRate, setSimRate] = useState(3);
  const [evalData, setEvalData] = useState(null);
  const [similarMovies, setSimilarMovies] = useState([]);
  const [auth, setAuth] = useState(null);
  const [credentials, setCredentials] = useState({username: '', password: ''});
  const [detail, setDetail] = useState(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [tuneLoading, setTuneLoading] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  const running = job && ['queued', 'running'].includes(job.status);
  const failedJob = job && job.status === 'failed';
  const pages = Math.ceil(total / PAGE_SIZE);
  const userRatingCount = Object.keys(userRatingMap).length;
  const needColdStart = !!user && userRatingCount < 3 && !recommendations.length;

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, {passive: true});
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Hidden shortcut: Shift + D toggles the defense / experiment lab console
  useEffect(() => {
    function onKeyDown(event) {
      const tag = event.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (event.shiftKey && (event.key === 'D' || event.key === 'd') && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault();
        setTab(curr => curr === 'lab' ? 'discover' : 'lab');
        setNotice('');
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    api('/auth/me').then(data => setUser(data.user)).catch(() => {});
    const id = new URLSearchParams(window.location.search).get('userId');
    if (id) {
      setTab('lab');
      setLabView('demo');
      setDemoId(id);
      loadDemo(id);
    }
  }, []);

  // Keep a lightweight map of all movies the logged-in user has rated
  async function syncRatingsAndProfile() {
    const [rData, pData] = await Promise.all([
      api('/ratings'),
      api('/me/profile').catch(() => null),
    ]);
    const list = rData.ratings || [];
    setRatings(list);
    setUserRatingMap(Object.fromEntries(list.map(item => [item.movieId, Number(item.rating)])));
    if (pData) setProfile(pData);
    return list;
  }

  useEffect(() => {
    if (!user) {
      setRatings([]);
      setUserRatingMap({});
      setProfile(null);
      setTuneMovies([]);
      setShowTune(false);
      return;
    }
    syncRatingsAndProfile().catch(() => {});
  }, [user?.userId]);

  useEffect(() => {
    setDraft({});
  }, [tab, user?.userId]);

  // Main data loader
  useEffect(() => {
    if (tab === 'lab' && labView === 'stream') return;
    let cancelled = false;
    setNotice('');
    setLoading(true);
    async function load() {
      if (tab === 'discover') {
        const params = new URLSearchParams({search: query, page: String(page), sort});
        if (genre) params.set('genre', genre);
        const data = await api(`/movies?${params.toString()}`);
        if (!cancelled) {setMovies(data.movies);setTotal(data.total);}
      } else if (tab === 'history' && user) {
        const [rData, pData] = await Promise.all([
          api('/ratings'),
          api('/me/profile').catch(() => null),
        ]);
        if (!cancelled) {
          const list = rData.ratings || [];
          setRatings(list);
          setUserRatingMap(Object.fromEntries(list.map(item => [item.movieId, Number(item.rating)])));
          setProfile(pData);
        }
      } else if (tab === 'personal' && user) {
        const data = await api('/me/recommendations');
        if (!cancelled) {
          setRecommendations(data.recommendations);
          setJob(data.job);
          setStale(data.stale);
        }
      } else if (tab === 'lab' && labView === 'eval') {
        const data = await api('/analytics/evaluation');
        if (!cancelled) setEvalData(data);
      } else if (tab === 'lab' && labView === 'demo' && !demo && demoId.trim()) {
        const data = await api(`/recommendations?userId=${encodeURIComponent(demoId.trim())}`);
        if (!cancelled) setDemo(data);
      }
    }
    load().catch(error => {if (!cancelled) setNotice(error.message);}).finally(() => {if (!cancelled) setLoading(false);});
    return () => {cancelled = true;};
  }, [tab, labView, user?.userId, page, query, genre, sort]);

  // Load random movies when cold-start or when "调教口味" drawer opens
  useEffect(() => {
    if (tab !== 'personal' || !user) return;
    if (!needColdStart && !showTune) return;
    if (tuneMovies.length) return;
    loadTuneMovies();
  }, [tab, user?.userId, needColdStart, showTune]);

  // Subscribe to SSE real-time stream on Discover (for Trending strip) and Lab Stream view
  const wantsStream = tab === 'discover' || (tab === 'lab' && labView === 'stream');
  useEffect(() => {
    if (!wantsStream) return;
    let active = true;
    api('/stream/snapshot')
      .then(data => { if (active) setLiveData(data); })
      .catch(() => {});

    const source = new EventSource('/api/stream/events');
    source.onmessage = event => {
      if (!active) return;
      try {
        setLiveData(JSON.parse(event.data));
      } catch {
        // ignore malformed chunk
      }
    };
    source.onerror = () => {};
    return () => {
      active = false;
      source.close();
    };
  }, [wantsStream]);

  // Item-to-Item similar movies in detail modal
  useEffect(() => {
    if (!detail?.movieId) {
      setSimilarMovies([]);
      return;
    }
    let cancelled = false;
    setSimilarMovies([]);
    api(`/movies/${detail.movieId}/similar?limit=4`)
      .then(data => { if (!cancelled) setSimilarMovies(data.similar || []); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [detail?.movieId]);

  // Poll active Fold-in / Spark recommendation job
  useEffect(() => {
    if (!running || !user) return;
    let cancelled = false;
    let timer;
    let attempt = 0;

    async function pollJob() {
      try {
        const {job: currentJob} = await api(`/jobs/${job.jobId}`);
        if (cancelled) return;

        if (currentJob.status === 'succeeded') {
          const result = await api('/me/recommendations');
          if (cancelled) return;
          setRecommendations(result.recommendations);
          setStale(result.stale);
          setShowTune(false);
          setNotice('专属推荐已更新');
          setJob(currentJob);
          return;
        }

        setJob(currentJob);
        if (currentJob.status === 'failed') {
          setNotice(currentJob.error || '推荐生成失败，请重试。');
          return;
        }
      } catch (error) {
        if (!cancelled) setNotice(error.message);
      }

      attempt++;
      const delay = attempt <= 2 ? 500 : attempt <= 5 ? 1500 : 3000;
      if (!cancelled) timer = setTimeout(pollJob, delay);
    }

    timer = setTimeout(pollJob, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [job?.jobId, running, user?.userId]);

  // Toast auto-dismiss
  useEffect(() => {
    if (!notice || auth) return;
    const timer = setTimeout(() => setNotice(''), 5000);
    return () => clearTimeout(timer);
  }, [notice, auth]);

  async function loadTuneMovies() {
    setTuneLoading(true);
    try {
      const data = await api('/movies/random');
      setTuneMovies(data.movies || []);
    } catch (error) {
      setNotice(error.message);
    } finally {
      setTuneLoading(false);
    }
  }

  async function authenticate(event) {
    event.preventDefault();setBusy(true);setNotice('');
    try {
      const data = await api(`/auth/${auth}`, {method: 'POST', body: JSON.stringify(credentials)});
      setUser(data.user);
      setAuth(null);
      setCredentials({username: '', password: ''});
      setTab('personal');
    } catch (error) {setNotice(error.message);} finally {setBusy(false);}
  }

  async function logout() {
    try {
      await api('/auth/logout', {method: 'POST'});
      setUser(null);
      setTab('discover');
      setRecommendations([]);
      setJob(null);
      setStale(false);
    } catch (error) {setNotice(error.message);}
  }

  // Instant single-movie rating (used in detail modal & My Ratings page)
  async function rateSingleMovie(movie, score) {
    if (!user) { openAuth('login'); return; }
    if (score === undefined) {
      await removeRating(movie);
      return;
    }
    setBusy(true);
    setNotice('');
    try {
      await api('/ratings', {method: 'POST', body: JSON.stringify({ratings: [{movieId: movie.movieId, rating: Number(score)}]})});
      setUserRatingMap(curr => ({...curr, [movie.movieId]: Number(score)}));
      setStale(true);
      await syncRatingsAndProfile();
      setNotice(`已评分《${displayName(movie)}》 ${Number(score).toFixed(1)} 分`);
    } catch (error) {
      setNotice(error.message);
    } finally {
      setBusy(false);
    }
  }

  // Batch save ratings from the "调教口味" drawer and immediately refresh recommendations if >= 3
  async function saveTuneRatings() {
    const entries = Object.entries(draft)
      .filter(([, value]) => value !== undefined && value !== '')
      .map(([movieId, rating]) => ({movieId: Number(movieId), rating: Number(rating)}));
    if (!entries.length) { setNotice('请先为至少一部电影评分'); return; }
    setBusy(true);
    setNotice('');
    try {
      await api('/ratings', {method: 'POST', body: JSON.stringify({ratings: entries})});
      setDraft({});
      const list = await syncRatingsAndProfile();
      setStale(true);
      if (list.length >= 3) {
        const jobData = await api('/me/recommendations/refresh', {method: 'POST'});
        setJob(jobData);
        setNotice(`已保存 ${entries.length} 条评分，正在更新专属推荐…`);
      } else {
        setNotice(`已保存 ${entries.length} 条评分，再评 ${3 - list.length} 部即可生成推荐`);
      }
      setTuneMovies([]);
    } catch (error) {
      setNotice(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function removeRating(movie) {
    setBusy(true);
    setNotice('');
    try {
      await api(`/ratings/${movie.movieId}`, {method: 'DELETE'});
      setUserRatingMap(curr => {
        const next = {...curr};
        delete next[movie.movieId];
        return next;
      });
      setRatings(curr => curr.filter(item => item.movieId !== movie.movieId));
      setStale(true);
      syncRatingsAndProfile().catch(() => {});
      setNotice(`已撤销评分：${displayName(movie)}`);
    } catch (error) {
      setNotice(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function refresh() {
    setBusy(true);
    setNotice('');
    try {
      const data = await api('/me/recommendations/refresh', {method: 'POST'});
      setJob(data);
    } catch (error) {
      setNotice(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function loadDemo(value) {
    setBusy(true);
    setNotice('');
    setDemo(null);
    try {
      const data = await api(`/recommendations?userId=${encodeURIComponent(value)}`);
      setDemo(data);
      window.history.replaceState(null, '', `/recommend?userId=${encodeURIComponent(value)}`);
    } catch (error) {
      setNotice(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function toggleSimulator(nextAction, nextRate = simRate) {
    setBusy(true);
    try {
      const data = await api('/stream/simulator', {method: 'POST', body: JSON.stringify({action: nextAction, rate: nextRate})});
      setLiveData(curr => curr ? {...curr, stats: {...curr.stats, ...data.stats}} : curr);
      setSimRate(nextRate);
    } catch (error) {
      setNotice(error.message);
    } finally {
      setBusy(false);
    }
  }

  function navigate(next) {
    setTab(next);
    setNotice('');
    if (next !== 'lab') window.history.replaceState(null, '', '/');
  }
  function openLab(view = 'stream') {
    setTab('lab');
    setLabView(view);
    setNotice('');
    if (view !== 'demo') window.history.replaceState(null, '', '/');
  }
  function goPage(next) {
    setPage(next);
    window.scrollTo({top: 0, behavior: 'smooth'});
  }
  function selectGenre(next) { setGenre(next); setPage(1); }
  function selectSort(next) { setSort(next); setPage(1); }
  function submitSearch(event) {
    event.preventDefault();
    setPage(1);
    setQuery(search.trim());
    if (tab !== 'discover') navigate('discover');
  }
  function clearSearch() { setSearch(''); setQuery(''); setPage(1); }
  function openAuth(mode) { setAuth(mode); setNotice(''); }
  const changeDraft = (movieId, value) => setDraft(current => {
    const next = {...current};
    if (value === undefined) delete next[movieId]; else next[movieId] = value;
    return next;
  });

  const draftCount = Object.values(draft).filter(value => value !== undefined && value !== '').length;
  const protectedTab = ['history', 'personal'].includes(tab);
  const jobLabel = running
    ? (job.status === 'queued' ? '排队中' : '计算中…')
    : failedJob
      ? '上次生成失败，请重试'
      : stale
        ? '评分有更新，可重新生成'
        : recommendations.length
          ? '已是最新'
          : userRatingCount >= 3
            ? '已就绪，可生成推荐'
            : `再评 ${Math.max(0, 3 - userRatingCount)} 部解锁专属推荐`;

  const sortLabel = sort === 'rating' ? '按高分排序' : '按热度排序';
  const discoverSub = [
    query && `“${query}”`,
    genre && GENRE_LABELS[genre],
    `${total.toLocaleString()} 部电影`,
    sortLabel,
  ].filter(Boolean).join(' · ');

  const liveStats = liveData?.stats;
  const showTrendingStrip = tab === 'discover' && !query && !genre && page === 1;
  const topTrendingFive = (liveData?.trendingMovies || []).slice(0, 5);
  const detailTitle = detail ? displayName(detail) : '';
  const detailOrig = detail ? splitTitle(detail.title).name : '';
  const detailMyRating = detail ? userRatingMap[detail.movieId] : undefined;

  return <div className="app">
    <aside className="side">
      <a href="/" className="brand" aria-label="片刻 首页"><span className="brand-mark"><Icon name="logo" size={18}/></span><span className="brand-name">片刻</span></a>
      <nav aria-label="主导航">
        {PRIMARY_NAV.map(([value, label, icon]) => <button key={value} className={`nav-item ${tab === value ? 'active' : ''}`} aria-current={tab === value ? 'page' : undefined} onClick={() => navigate(value)}>
          <Icon name={icon} size={22} fill={tab === value && ['star', 'heart'].includes(icon)}/>
          <span>{label}</span>
        </button>)}
      </nav>
      <button
        type="button"
        className={`side-lab-btn ${tab === 'lab' ? 'active' : ''}`}
        title="系统与实验 (Shift+D)"
        onClick={() => tab === 'lab' ? navigate('discover') : openLab('stream')}
      >
        <Icon name="terminal" size={13}/>
        <span>MovieLens · Spark ALS</span>
      </button>
    </aside>

    <div className={`main ${tab === 'personal' && user ? 'has-hero' : ''} ${scrolled ? 'scrolled' : ''}`}>
      <header className="topbar">
        <a href="/" className="brand brand-mobile" aria-label="片刻 首页"><span className="brand-mark"><Icon name="logo" size={18}/></span></a>
        <form className="searchbox" role="search" onSubmit={submitSearch}>
          <Icon name="search" size={18}/>
          <input type="search" aria-label="搜索电影" placeholder="搜索电影" value={search} onChange={event => setSearch(event.target.value)}/>
          {search && <IconButton icon="x" label="清除" size={16} onClick={clearSearch}/>}
        </form>
        <div className="account">
          {user
            ? <><span className="avatar" title={user.username}>{user.username.slice(0, 1).toUpperCase()}</span><IconButton icon="logout" label="退出登录" onClick={logout}/></>
            : <><button className="pill pill-ghost" onClick={() => openAuth('login')}>登录</button><button className="pill" onClick={() => openAuth('register')}>注册</button></>}
        </div>
      </header>

      <main className="content">
        {/* ========= Discover ========= */}
        {tab === 'discover' && <>
          <div className="page-head">
            <div>
              <h1>发现</h1>
              <p>{discoverSub}</p>
            </div>
            {query && <button className="chip" onClick={clearSearch}>{query}<Icon name="x" size={14}/></button>}
          </div>

          {showTrendingStrip && (topTrendingFive.length > 0 ? <section className="trending-strip">
            <div className="strip-head">
              <div className="strip-title">
                <i className={`live-dot ${liveStats?.simulatorRunning || liveStats?.sparkConnected ? 'on' : ''}`}/>
                <h2>实时飙升</h2>
                <span className="strip-meta">{liveStats?.windowEvents || 0} 次近期评分 · {liveStats?.eps || 0}/s</span>
              </div>
              <button className="strip-action" disabled={busy} onClick={() => toggleSimulator(liveStats?.simulatorRunning ? 'stop' : 'start', simRate)}>
                <Icon name={liveStats?.simulatorRunning ? 'pause' : 'play'} size={12}/>
                {liveStats?.simulatorRunning ? '暂停' : '继续模拟'}
              </button>
            </div>
            <div className="strip-grid">
              {topTrendingFive.map(item => <button key={item.movieId} className="strip-card" onClick={() => setDetail(item)}>
                <div className="strip-cover">
                  <Cover movie={item}/>
                  <span className={`rank ${item.rank <= 3 ? 'top' : ''}`}>{item.rank}</span>
                  <span className={`strip-delta ${item.rankDelta === null ? 'new' : item.rankDelta > 0 ? 'up' : ''}`}>
                    {item.rankDelta === null ? 'NEW' : item.rankDelta > 0 ? `▲${item.rankDelta}` : item.rankDelta < 0 ? `▼${Math.abs(item.rankDelta)}` : '—'}
                  </span>
                </div>
                <strong>{displayName(item)}</strong>
                <small>{item.eventCount} 次 · ★ {Number(item.avgRating).toFixed(1)}</small>
              </button>)}
            </div>
          </section> : <div className="trending-bar-empty">
            <span className="strip-title"><i className="live-dot"/><b>实时飙升</b><span className="strip-meta">当前暂无实时评分事件</span></span>
            <button className="strip-action" disabled={busy} onClick={() => toggleSimulator('start', 3)}>
              <Icon name="play" size={12}/>开启实时流
            </button>
          </div>)}

          <div className="filterbar">
            <div className="chips" role="group" aria-label="按类型筛选">
              {GENRES.map(([value, label]) => <button key={value || 'all'} type="button" className={`filter-chip ${genre === value ? 'active' : ''}`} aria-pressed={genre === value} onClick={() => selectGenre(value)}>{label}</button>)}
            </div>
            <div className="sort-toggle" role="group" aria-label="排序方式">
              <button type="button" className={sort === 'popular' ? 'active' : ''} aria-pressed={sort === 'popular'} onClick={() => selectSort('popular')}><Icon name="flame" size={14}/>热度</button>
              <button type="button" className={sort === 'rating' ? 'active' : ''} aria-pressed={sort === 'rating'} onClick={() => selectSort('rating')}><Icon name="star" size={14}/>高分</button>
            </div>
          </div>

          {loading ? <Skeleton/> : movies.length
            ? <div className="grid">{movies.map(movie => <MovieCard key={movie.movieId} movie={movie} myRating={userRatingMap[movie.movieId]} onDetail={setDetail}/>)}</div>
            : <p className="placeholder">没有找到相关电影</p>}

          {pages > 1 && !loading && <nav className="pager" aria-label="分页">
            <IconButton icon="left" label="上一页" className="round" disabled={page === 1} onClick={() => goPage(page - 1)}/>
            <span>{page} / {pages}</span>
            <IconButton icon="right" label="下一页" className="round" disabled={page >= pages} onClick={() => goPage(page + 1)}/>
          </nav>}
        </>}

        {/* ========= Personal Recommendations ========= */}
        {tab === 'personal' && (!user ? <>
          <div className="page-head"><div><h1>为你推荐</h1></div></div>
          <section className="empty">
            <span className="empty-icon"><Icon name="heart" size={32}/></span>
            <h2>登录后解锁专属推荐</h2>
            <p>给看过的 3 部电影打分，系统会实时计算最合你口味的片单</p>
            <div className="empty-actions">
              <button className="pill" onClick={() => openAuth('register')}>注册</button>
              <button className="pill pill-ghost" onClick={() => openAuth('login')}>登录</button>
            </div>
          </section>
        </> : <>
          <section className="hero">
            <div className="hero-art"><Icon name="heart" size={64} fill/></div>
            <div className="hero-text">
              <span className="hero-tag">为你定制</span>
              <h1>为你推荐</h1>
              <p>基于你的观影评分实时计算，每条推荐都会说明为什么适合你</p>
            </div>
          </section>

          <div className="action-row">
            <button className={`play ${running ? 'spinning' : ''}`} aria-label={recommendations.length ? '重新生成推荐' : '生成推荐'} title={recommendations.length ? '重新生成' : '生成推荐'} disabled={running || busy || userRatingCount < 3} onClick={refresh}>
              <Icon name="refresh" size={24}/>
            </button>
            <div className="action-text">
              <strong className={(stale || failedJob) && !running ? 'warn' : ''}>{jobLabel}</strong>
              <span>{running ? '正在为你匹配电影，马上就好' : failedJob ? (job.error || '请稍后重试') : recommendations.length ? `已基于你的 ${userRatingCount} 部评分生成 ${recommendations.length} 部推荐` : `已完成 ${userRatingCount} / 3 部评分`}</span>
            </div>
            {!needColdStart && <button className={`pill pill-ghost tune-btn ${showTune ? 'active' : ''}`} onClick={() => setShowTune(curr => !curr)}>
              <Icon name="sliders" size={15}/>
              {showTune ? '收起' : '调教口味'}
            </button>}
          </div>

          {(needColdStart || showTune) && <section className="tune-panel">
            <div className="tune-head">
              <div>
                <h2>{needColdStart ? '先给 3 部看过的电影打分，解锁专属推荐' : '再评几部电影，让推荐更懂你'}</h2>
                <p>跳过没看过的点「换一批」，已选星级不会丢失</p>
              </div>
              <div className="tune-actions">
                <IconButton icon="shuffle" label="换一批" className="round" onClick={loadTuneMovies} disabled={tuneLoading || busy}/>
              </div>
            </div>
            {needColdStart && <div className="progress-track"><i style={{width: `${Math.min(100, ((userRatingCount + draftCount) / 3) * 100)}%`}}/></div>}
            {tuneLoading ? <Skeleton count={5}/> : <div className="grid">
              {tuneMovies.map(movie => <MovieCard key={movie.movieId} movie={movie} editable value={draft[movie.movieId]} onRate={changeDraft} onDetail={setDetail}/>)}
            </div>}
          </section>}

          {loading ? <Skeleton count={5}/> : recommendations.length > 0 && <>
            {showTune && <h2 className="section-label">当前推荐结果</h2>}
            <div className="grid">{recommendations.map((movie, index) => <MovieCard key={movie.movieId} movie={movie} rank={index + 1} predicted onDetail={setDetail}/>)}</div>
          </>}

          {draftCount > 0 && <div className="savebar">
            <span>已选 <b>{draftCount}</b> 部</span>
            <IconButton icon="trash" label="清空" size={18} onClick={() => setDraft({})} disabled={busy}/>
            <button className="pill" disabled={busy} onClick={saveTuneRatings}>
              <Icon name="check" size={16}/>{busy ? '处理中' : (userRatingCount + draftCount >= 3 ? '保存并生成推荐' : '保存评分')}
            </button>
          </div>}
        </>)}

        {/* ========= My Ratings & Taste Profile ========= */}
        {tab === 'history' && <>
          <div className="page-head">
            <div>
              <h1>我的评分</h1>
              <p>{user ? (ratings.length ? `已评价 ${ratings.length} 部电影 · 点击星级即时修改，点垃圾桶撤销` : '逛「发现」点开电影，或在「为你推荐」里快速打分') : '管理你的观影记录与口味画像'}</p>
            </div>
          </div>

          {!user ? <section className="empty">
            <span className="empty-icon"><Icon name="star" size={32}/></span>
            <h2>登录后查看观影记录</h2>
            <p>所有你打过分的电影都会沉淀在这里，并生成你的专属口味画像</p>
            <div className="empty-actions">
              <button className="pill" onClick={() => openAuth('register')}>注册</button>
              <button className="pill pill-ghost" onClick={() => openAuth('login')}>登录</button>
            </div>
          </section> : <>
            {profile && profile.totalRatings > 0 && <section className="profile-strip">
              <div className="profile-radar"><RadarChart genres={profile.topGenres}/></div>
              <div className="profile-summary">
                <h3>观影口味画像</h3>
                <div className="profile-kpis">
                  <div><b>{profile.totalRatings}</b><span>已评分电影</span></div>
                  <div><b>{profile.averageRating?.toFixed(2) ?? '—'}</b><span>个人均分</span></div>
                  <div><b>{profile.topGenres.slice(0, 3).map(g => g.label).join(' · ') || '—'}</b><span>最偏爱类型</span></div>
                </div>
                <div className="dist-bars">
                  {[5, 4, 3, 2, 1].map(star => {
                    const cnt = profile.distribution[star - 1] || 0;
                    const pct = profile.totalRatings ? (cnt / profile.totalRatings) * 100 : 0;
                    return <div key={star} className="dist-row">
                      <span>{star}★</span>
                      <div className="bar-track"><i style={{width: `${pct}%`}}/></div>
                      <em>{cnt}</em>
                    </div>;
                  })}
                </div>
              </div>
            </section>}

            {loading ? <Skeleton count={5}/> : ratings.length
              ? <div className="grid">{ratings.map(movie => <MovieCard key={movie.movieId} movie={movie} editable value={movie.rating} onRate={(id, score) => rateSingleMovie(movie, score)} onRemove={removeRating} onDetail={setDetail}/>)}</div>
              : <div className="placeholder"><button className="pill" onClick={() => navigate('personal')}><Icon name="heart" size={16}/>去调教推荐口味</button></div>}
          </>}
        </>}

        {/* ========= Hidden Lab / Defense Console (Shift+D or bottom-left footer button) ========= */}
        {tab === 'lab' && <>
          <div className="page-head">
            <div>
              <h1>系统与实验</h1>
              <p>实时流计算监控、模型消融评估与 MovieLens 历史用户对照</p>
            </div>
            <div className="lab-bar">
              <div className="sort-toggle" role="tablist" aria-label="实验视图切换">
                {LAB_VIEWS.map(([key, label, icon]) => <button key={key} type="button" role="tab" aria-selected={labView === key} className={labView === key ? 'active' : ''} onClick={() => openLab(key)}>
                  <Icon name={icon} size={13}/>{label}
                </button>)}
              </div>
              <IconButton icon="x" label="退出控制台" className="round" onClick={() => navigate('discover')}/>
            </div>
          </div>

          {labView === 'stream' && liveData && <div className="live-wrap">
            <div className="lab-subhead">
              <span className={`live-badge ${liveStats?.simulatorRunning || liveStats?.sparkConnected ? 'on' : ''}`}>
                <i className="dot"/>{liveStats?.sparkConnected ? 'Spark 流在线' : liveStats?.simulatorRunning ? '流模拟运行中' : '等待实时事件'} · {liveStats?.engineLabel}
              </span>
              <div className="live-controls">
                <div className="sort-toggle" role="group" aria-label="模拟速率">
                  {[2, 5].map(r => <button key={r} type="button" className={simRate === r ? 'active' : ''} onClick={() => liveStats?.simulatorRunning ? toggleSimulator('start', r) : setSimRate(r)}>{r}/s</button>)}
                </div>
                <button className={`pill ${liveStats?.simulatorRunning ? 'pill-ghost' : ''}`} disabled={busy} onClick={() => toggleSimulator(liveStats?.simulatorRunning ? 'stop' : 'start', simRate)}>
                  <Icon name={liveStats?.simulatorRunning ? 'pause' : 'play'} size={15}/>
                  {liveStats?.simulatorRunning ? '暂停模拟' : '开启模拟流'}
                </button>
              </div>
            </div>

            <div className="kpi-grid">
              <div className="kpi-card"><span>实时吞吐</span><b>{liveStats.eps}</b><small>事件 / 秒</small></div>
              <div className="kpi-card"><span>窗口事件数</span><b>{liveStats.windowEvents.toLocaleString()}</b><small>5 分钟滑动窗口</small></div>
              <div className="kpi-card"><span>活跃电影</span><b>{liveStats.activeMovies.toLocaleString()}</b><small>累计 {liveStats.totalEvents} 条</small></div>
              <div className="kpi-card"><span>在线 SGD 微调 Q</span><b>{liveStats.foldIn?.sgd?.updates ?? 0} 次</b><small>微调 {liveStats.foldIn?.sgd?.updatedMovies ?? 0} 部 · Fold-in {liveStats.foldIn?.lastMs ?? liveStats.foldIn?.avgMs ?? 0.85} ms</small></div>
            </div>

            <div className="panel-grid">
              <section className="panel">
                <div className="panel-head"><h2>吞吐量趋势（近 60 秒）</h2><span>SSE 实时推送</span></div>
                <ThroughputChart series={liveData.throughput}/>
              </section>
              <section className="panel">
                <div className="panel-head"><h2>类型热度分布</h2><span>滑动窗口占比</span></div>
                {liveData.genreHeat.length ? <div className="heat-list">
                  {liveData.genreHeat.map(g => <div key={g.genre} className="heat-row">
                    <span className="heat-label">{g.label}</span>
                    <div className="bar-track"><i style={{width: `${Math.max(4, g.share * 100)}%`}}/></div>
                    <em>{g.eventCount}</em>
                  </div>)}
                </div> : <p className="panel-empty">点击「开启模拟流」或给电影打分即可实时统计</p>}
              </section>
            </div>

            <div className="panel-grid live-bottom">
              <section className="panel">
                <div className="panel-head"><h2>实时飙升榜 Top 10</h2><span>按窗口评分数与均分排序</span></div>
                {liveData.trendingMovies.length ? <div className="trend-list">
                  {liveData.trendingMovies.map(item => <button key={item.movieId} className="trend-item" onClick={() => setDetail(item)}>
                    <span className={`trend-rank ${item.rank <= 3 ? 'top' : ''}`}>{item.rank}</span>
                    <div className="trend-thumb"><Cover movie={item}/></div>
                    <div className="trend-info">
                      <strong>{displayName(item)}</strong>
                      <small>{genreText(item.genres) || '—'} · 均分 {Number(item.avgRating).toFixed(2)}</small>
                    </div>
                    <div className="trend-meta">
                      <b>{item.eventCount} 次</b>
                      <span className={`delta ${item.rankDelta === null ? 'new' : item.rankDelta > 0 ? 'up' : item.rankDelta < 0 ? 'down' : ''}`}>
                        {item.rankDelta === null ? 'NEW' : item.rankDelta > 0 ? `▲ ${item.rankDelta}` : item.rankDelta < 0 ? `▼ ${Math.abs(item.rankDelta)}` : '—'}
                      </span>
                    </div>
                  </button>)}
                </div> : <p className="panel-empty">暂无窗口事件</p>}
              </section>
              <section className="panel">
                <div className="panel-head"><h2>事件流日志</h2><span>最新 20 条评分</span></div>
                {liveData.recentEvents.length ? <div className="event-log">
                  {liveData.recentEvents.map(ev => <button key={ev.id} className={`event-row ${ev.source === 'web' ? 'is-web' : ''}`} onClick={() => setDetail(ev)}>
                    <span className="event-time">{formatTime(ev.eventTime)}</span>
                    <span className={`event-tag ${ev.source === 'web' ? 'web' : ''}`}>{ev.source === 'web' ? '实时评分' : '回放'}</span>
                    <span className="event-title">{displayName(ev)}</span>
                    <b className="event-score"><Icon name="star" size={11} fill/>{Number(ev.rating).toFixed(1)}</b>
                  </button>)}
                </div> : <p className="panel-empty">等待评分事件流入…</p>}
              </section>
            </div>
          </div>}

          {labView === 'eval' && (loading || !evalData ? <Skeleton count={4}/> : <div className="eval-wrap">
            <div className="kpi-grid">
              <div className="kpi-card"><span>Spark ALS RMSE</span><b>{evalData.highlights.sparkRmse}</b><small>{evalData.dataset.split}</small></div>
              <div className="kpi-card"><span>冷门推荐占比</span><b>{(evalData.highlights.rawNicheRatio * 100).toFixed(1)}% → 0%</b><small>过滤 ratingCount &lt; 10</small></div>
              <div className="kpi-card"><span>Fold-in 平均耗时</span><b>{evalData.highlights.foldInAvgMs} ms</b><small>相比 Spark 重训提速 {evalData.highlights.speedupRatio.toLocaleString()}×</small></div>
              <div className="kpi-card"><span>Top-10 一致度</span><b>{(evalData.highlights.foldInOverlap * 100).toFixed(1)}%</b><small>全量重训 vs 在线 Fold-in</small></div>
            </div>

            <section className="panel">
              <div className="panel-head"><h2>模型消融实验对比</h2><span>{evalData.dataset.ratings.toLocaleString()} 条评分 / {evalData.dataset.movies.toLocaleString()} 部电影</span></div>
              <div className="table-wrap">
                <table className="eval-table">
                  <thead>
                    <tr>
                      <th>方案</th>
                      <th>RMSE ↓</th>
                      <th>Precision@10 ↑</th>
                      <th>Recall@10 ↑</th>
                      <th>NDCG@10 ↑</th>
                      <th>覆盖率 ↑</th>
                      <th>冷门占比 ↓</th>
                      <th>单次延迟 ↓</th>
                    </tr>
                  </thead>
                  <tbody>
                    {evalData.ablation.map(row => <tr key={row.model} className={row.model === 'Online Fold-in' ? 'highlight' : ''}>
                      <td><strong>{row.label}</strong></td>
                      <td>{row.rmse.toFixed(4)}</td>
                      <td>{row.precisionAt10.toFixed(4)}</td>
                      <td>{row.recallAt10.toFixed(4)}</td>
                      <td>{row.ndcgAt10.toFixed(4)}</td>
                      <td>{(row.coverage * 100).toFixed(1)}%</td>
                      <td>{(row.nicheRatio * 100).toFixed(1)}%</td>
                      <td>{row.avgLatencyMs >= 1000 ? `${(row.avgLatencyMs / 1000).toFixed(1)} s` : `${row.avgLatencyMs} ms`}</td>
                    </tr>)}
                  </tbody>
                </table>
              </div>
              <p className="panel-note">注：原版 ALS 直接在未过滤冷门片上硬截断，实测 {(evalData.highlights.hardClipAtFiveRatio * 100).toFixed(1)}% 的 Top-10 预测值达到或超过 5.0；过滤冷门后推荐多样性（覆盖率）显著提升且冷门过拟合降至 0%。</p>
            </section>

            <div className="panel-grid">
              <section className="panel">
                <div className="panel-head"><h2>超参数网格调优（RMSE）</h2><span>rank × regParam</span></div>
                <HyperparamChart grid={evalData.hyperparamGrid}/>
              </section>
              <section className="panel">
                <div className="panel-head"><h2>平滑分数映射函数对比</h2><span>保持排名严格单调</span></div>
                <ScoreCurveChart curve={evalData.scoreCurve}/>
              </section>
            </div>
          </div>)}

          {labView === 'demo' && <>
            <div className="demo-bar">
              <form className="searchbox compact" onSubmit={event => {event.preventDefault();loadDemo(demoId.trim());}}>
                <Icon name="user" size={16}/>
                <input inputMode="numeric" aria-label="历史用户 ID" placeholder="输入 1–610" value={demoId} onChange={event => setDemoId(event.target.value)}/>
                <IconButton icon="right" label="查看" className="accent-sm" size={16} type="submit" disabled={busy}/>
              </form>
              <span className="strip-meta">MovieLens 历史用户离线 ALS 推荐对照（ID 1–610）</span>
            </div>
            {loading || busy ? <Skeleton count={5}/> : demo && <>
              <p className="caption">用户 {demo.userId} · 前 {demo.recommendations.length} 部离线推荐</p>
              <div className="grid">{demo.recommendations.map((movie, index) => <MovieCard key={movie.movieId} movie={movie} rank={index + 1} predicted onDetail={setDetail}/>)}</div>
            </>}
          </>}
        </>}
      </main>
    </div>

    <nav className="tabbar" aria-label="底部导航">
      {PRIMARY_NAV.map(([value, label, icon]) => <button key={value} className={tab === value ? 'active' : ''} onClick={() => navigate(value)}>
        <Icon name={icon} size={22} fill={tab === value && ['star', 'heart'].includes(icon)}/><span>{label}</span>
      </button>)}
    </nav>

    {notice && !auth && <div className="toast" role="status"><span>{notice}</span><IconButton icon="x" label="关闭提示" size={16} onClick={() => setNotice('')}/></div>}

    {auth && <Modal label="auth-heading" className="auth" onClose={() => {setAuth(null);setNotice('');}}>
      <span className="brand-mark big"><Icon name="logo" size={26}/></span>
      <h2 id="auth-heading">{auth === 'register' ? '注册片刻' : '登录片刻'}</h2>
      <form onSubmit={authenticate}>
        <label>用户名
          <input name="username" autoComplete="username" autoFocus value={credentials.username} onChange={event => setCredentials({...credentials, username: event.target.value})} required minLength={3} maxLength={32}/>
        </label>
        <label>密码{auth === 'register' && <small>至少 8 位</small>}
          <input name="password" type="password" autoComplete={auth === 'register' ? 'new-password' : 'current-password'} value={credentials.password} onChange={event => setCredentials({...credentials, password: event.target.value})} required minLength={auth === 'register' ? 8 : 1} maxLength={128}/>
        </label>
        {notice && <p className="form-error" role="alert">{notice}</p>}
        <button className="pill pill-block" disabled={busy}>{busy ? '请稍候…' : auth === 'register' ? '注册' : '登录'}</button>
      </form>
      <p className="switch">
        {auth === 'register' ? '已有账号？' : '没有账号？'}
        <button className="link" onClick={() => openAuth(auth === 'register' ? 'login' : 'register')}>{auth === 'register' ? '登录' : '注册'}</button>
      </p>
    </Modal>}

    {detail && <Modal label="movie-heading" className="detail" onClose={() => setDetail(null)}>
      <div className="detail-top">
        <Cover movie={detail}/>
        <div className="detail-body">
          <h2 id="movie-heading">{detailTitle}</h2>
          {detail.titleZh && detailOrig !== detailTitle && <p className="detail-orig">{detailOrig}</p>}
          <p className="detail-sub">{[splitTitle(detail.title).year, genreText(detail.genres, 5)].filter(Boolean).join(' · ')}</p>
          {detail.reason && <p className="detail-reason">
            <Icon name="spark" size={14}/>
            因为你给《{detail.reason.titleZh || splitTitle(detail.reason.title).name}》打了 <b>{Number(detail.reason.userRating).toFixed(1)}</b> 分（隐向量相似度 {Math.round(detail.reason.similarity * 100)}%）
          </p>}
          {detail.overview && <p className="detail-overview">{detail.overview}</p>}
          <div className="stats">
            <div><Icon name="star" size={16} fill/><b>{detail.averageRating ? Number(detail.averageRating).toFixed(2) : detail.avgRating ? Number(detail.avgRating).toFixed(2) : '—'}</b><span>均分</span></div>
            <div><Icon name="users" size={16}/><b>{detail.ratingCount ?? detail.eventCount ?? 0}</b><span>{detail.ratingCount !== undefined ? '评分人数' : '窗口评次'}</span></div>
            {detail.rating !== undefined && detail.rating !== null && !detail.updatedAt && <div><Icon name="heart" size={16} fill/><b>{Number(detail.rating).toFixed(2)}</b><span>预测</span></div>}
          </div>

          <div className="detail-rate">
            {user ? <>
              <span className="detail-rate-label">我的评分</span>
              <Stars value={detailMyRating} label={`为 ${detailTitle} 评分`} onChange={score => rateSingleMovie(detail, score)} allowToggleClear={false}/>
              {detailMyRating !== undefined && <IconButton icon="trash" label="撤销评分" size={15} className="rate-del" onClick={() => removeRating(detail)} disabled={busy}/>}
            </> : <button type="button" className="detail-login-hint" onClick={() => { setDetail(null); openAuth('login'); }}>
              <Icon name="star" size={13}/>登录后为此片评分
            </button>}
          </div>

          <div className="detail-links">
            {detail.imdbId && <a className="pill pill-ghost" href={`https://www.imdb.com/title/tt${detail.imdbId}/`} target="_blank" rel="noreferrer">IMDb<Icon name="external" size={14}/></a>}
            {detail.tmdbId && <a className="pill pill-ghost" href={`https://www.themoviedb.org/movie/${detail.tmdbId}`} target="_blank" rel="noreferrer">TMDB<Icon name="external" size={14}/></a>}
          </div>
        </div>
      </div>

      {similarMovies.length > 0 && <div className="similar-section">
        <h3>喜欢这部的人也喜欢</h3>
        <div className="similar-grid">
          {similarMovies.map(item => <button key={item.movieId} className="similar-card" onClick={() => setDetail(item)}>
            <Cover movie={item}/>
            <strong>{displayName(item)}</strong>
            <span>相似度 {Math.round(item.similarity * 100)}%</span>
          </button>)}
        </div>
      </div>}
    </Modal>}
  </div>;
}
