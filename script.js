// ============================================
//  DERIV MARKET INTELLIGENCE — Advanced Engine
//  ============================================

const WS_URL = "wss://api.derivws.com/trading/v1/options/ws/public";

const MARKETS = [
  { symbol: "R_10",     name: "Volatility 10",       short: "V10",     decimals: 3 },
  { symbol: "R_25",     name: "Volatility 25",       short: "V25",     decimals: 3 },
  { symbol: "R_50",     name: "Volatility 50",       short: "V50",     decimals: 4 },
  { symbol: "R_75",     name: "Volatility 75",       short: "V75",     decimals: 4 },
  { symbol: "R_100",    name: "Volatility 100",      short: "V100",    decimals: 2 },
  { symbol: "1HZ10V",   name: "Volatility 10 (1s)",  short: "V10 1s",  decimals: 2 },
  { symbol: "1HZ25V",   name: "Volatility 25 (1s)",  short: "V25 1s",  decimals: 2 },
  { symbol: "1HZ50V",   name: "Volatility 50 (1s)",  short: "V50 1s",  decimals: 2 },
  { symbol: "1HZ75V",   name: "Volatility 75 (1s)",  short: "V75 1s",  decimals: 2 },
  { symbol: "1HZ100V",  name: "Volatility 100 (1s)", short: "V100 1s", decimals: 2 }
];

const TICK_WINDOW = 100;   // sparkline window
const MOMENTUM_WINDOW = 20;
const MIN_TICKS = 20;      // minimum ticks before analysis

const state = {};
MARKETS.forEach(m => {
  state[m.symbol] = {
    digits: new Array(10).fill(0),
    ticks: [],
    prices: [],
    total: 0,
    lastQuote: null,
    lastDigit: null,
    decimals: m.decimals,
    prevScore: null
  };
});

let ws = null;
let reqId = 1;
let totalTicksAll = 0;

// ---- DOM ----
const statusDot    = document.getElementById("statusDot");
const statusText   = document.getElementById("statusText");
const marketGrid   = document.getElementById("marketGrid");
const totalTicksEl = document.getElementById("totalTicks");
const tickerEl     = document.getElementById("ticker");

const topBullEl    = document.getElementById("topBullSignal");
const topBearEl    = document.getElementById("topBearSignal");
const rankingEl    = document.getElementById("rankingList");
const riskEl       = document.getElementById("riskList");
const regimeEl     = document.getElementById("regimeList");

// ---- BUILD CARDS ----
function buildCards() {
  marketGrid.innerHTML = MARKETS.map(m => `
    <div class="market-card" id="card-${m.symbol}">
      <div class="card-header">
        <div>
          <div class="card-symbol">${m.short}</div>
          <span class="card-sub">${m.name}</span>
        </div>
        <div class="card-ticks" id="ticks-${m.symbol}">0</div>
      </div>

      <div class="card-score-row">
        <span class="score-label">Signal</span>
        <span class="score-value weak" id="score-${m.symbol}">0</span>
      </div>

      <div class="card-price-row">
        <div class="card-price" id="price-${m.symbol}">—</div>
        <div class="card-digit" id="digit-${m.symbol}">—</div>
      </div>

      <div class="sparkline-wrap">
        <canvas class="sparkline-canvas" id="spark-${m.symbol}"></canvas>
      </div>

      <div class="digit-table">
        <div class="digit-col hot">
          <div class="digit-label">🔥 Hot</div>
          <div class="digit-values" id="hot-${m.symbol}">
            <span class="digit-empty">collecting…</span>
          </div>
        </div>
        <div class="digit-col cold">
          <div class="digit-label">❄️ Cold</div>
          <div class="digit-values" id="cold-${m.symbol}">
            <span class="digit-empty">collecting…</span>
          </div>
        </div>
      </div>
    </div>
  `).join("");
}

// ---- WEBSOCKET ----
function connect() {
  setStatus("connecting", "Connecting...");
  ws = new WebSocket(WS_URL);

  ws.onopen = () => {
    setStatus("connected", "Live");
    MARKETS.forEach(m => {
      ws.send(JSON.stringify({ ticks: m.symbol, subscribe: 1, req_id: reqId++ }));
    });
  };

  ws.onmessage = (event) => {
    let data;
    try { data = JSON.parse(event.data); } catch { return; }
    if (data.error) { console.warn("Deriv:", data.error.message); return; }
    if (data.msg_type === "tick" && data.tick) handleTick(data.tick);
  };

  ws.onerror = () => setStatus("error", "Error");
  ws.onclose = () => {
    setStatus("error", "Disconnected — retrying...");
    setTimeout(connect, 3000);
  };
}

// ---- TICK HANDLER ----
function handleTick(tick) {
  const symbol = tick.symbol;
  const s = state[symbol];
  if (!s) return;

  const quoteNum = parseFloat(tick.quote);
  if (!Number.isFinite(quoteNum)) return;

  const quoteStr = quoteNum.toFixed(s.decimals);
  const lastDigit = parseInt(quoteStr.slice(-1), 10);
  if (!Number.isInteger(lastDigit)) return;

  s.digits[lastDigit]++;
  s.total++;
  s.lastQuote = quoteStr;
  s.lastDigit = lastDigit;
  totalTicksAll++;

  s.ticks.push(quoteNum);
  if (s.ticks.length > TICK_WINDOW) s.ticks.shift();

  s.prices.push(quoteNum);
  if (s.prices.length > MOMENTUM_WINDOW) s.prices.shift();

  renderCard(symbol);
  renderGlobal();
  renderSidebar();
}

// ============================================
//  ANALYSIS HELPERS
// ============================================

// Momentum % change over window
function momentumPct(s) {
  if (s.prices.length < 10) return 0;
  const first = s.prices[0];
  const last  = s.prices[s.prices.length - 1];
  if (!first) return 0;
  return ((last - first) / first) * 100;
}

// Digit bias: how far the hottest digit is from 10%
function digitBias(s) {
  if (s.total < MIN_TICKS) return { hotDigit: null, hotPct: 0, coldDigit: null, coldPct: 0, bias: 0 };
  const pcts = s.digits.map(c => (c / s.total) * 100);
  const hotPct = Math.max(...pcts);
  const coldPct = Math.min(...pcts);
  const hotDigit = pcts.indexOf(hotPct);
  const coldDigit = pcts.indexOf(coldPct);
  // bias = max deviation from 10 (0..90)
  const bias = Math.max(hotPct - 10, 10 - coldPct);
  return { hotDigit, hotPct, coldDigit, coldPct, bias };
}

// Volatility: stddev of digit distribution (0..~)
function digitStdDev(s) {
  if (s.total < MIN_TICKS) return 0;
  const pcts = s.digits.map(c => (c / s.total) * 100);
  const variance = pcts.reduce((sum, p) => sum + Math.pow(p - 10, 2), 0) / 10;
  return Math.sqrt(variance);
}

// Price volatility (relative range)
function priceVolatility(s) {
  if (s.ticks.length < MIN_TICKS) return 0;
  const min = Math.min(...s.ticks);
  const max = Math.max(...s.ticks);
  if (!min) return 0;
  return ((max - min) / min) * 100;
}

// Combined signal score (-100..+100)
function signalScore(s) {
  if (s.total < MIN_TICKS) return { score: 0, label: "weak" };
  const mom = momentumPct(s);
  const bias = digitBias(s);
  const std = digitStdDev(s);

  // Momentum contribution (-60..+60)
  const momScore = Math.max(-60, Math.min(60, mom * 20));

  // Digit bias contribution: if hot digit is high digit (5-9) => bullish, low digit (0-4) => bearish
  let biasScore = 0;
  if (bias.hotDigit !== null) {
    const dir = bias.hotDigit >= 5 ? 1 : -1;
    biasScore = dir * Math.min(30, bias.bias * 6);
  }

  // Volatility dampener: high volatility reduces confidence
  const dampen = std > 3 ? 0.6 : std > 2 ? 0.8 : 1;

  let score = (momScore + biasScore) * dampen;
  score = Math.max(-100, Math.min(100, score));

  let label = "weak";
  if (score >= 40) label = "strong-bull";
  else if (score >= 15) label = "bull";
  else if (score <= -40) label = "strong-bear";
  else if (score <= -15) label = "bear";

  return { score: Math.round(score), label };
}

// Volatility regime label
function volatilityRegime(s) {
  if (s.total < MIN_TICKS) return "medium";
  const pv = priceVolatility(s);
  const std = digitStdDev(s);
  const combined = pv * 0.5 + std * 5;
  if (combined < 1.5) return "low";
  if (combined < 4) return "medium";
  return "high";
}

// ============================================
//  RENDER CARD
// ============================================
function renderCard(symbol) {
  const s = state[symbol];
  const card = document.getElementById(`card-${symbol}`);
  if (!card) return;

  document.getElementById(`ticks-${symbol}`).textContent = s.total;

  const priceEl = document.getElementById(`price-${symbol}`);
  const digitEl = document.getElementById(`digit-${symbol}`);

  if (s.lastQuote !== null) {
    priceEl.textContent = s.lastQuote;
    digitEl.textContent = s.lastDigit;

    if (s.total >= MIN_TICKS) {
      const pct = (s.digits[s.lastDigit] / s.total) * 100;
      digitEl.className = "card-digit";
      if (pct > 13) digitEl.classList.add("hot");
      else if (pct < 7) digitEl.classList.add("cold");
    }
  }

  drawSparkline(symbol);

  // ---- Signal score ----
  const scoreEl = document.getElementById(`score-${symbol}`);
  if (scoreEl) {
    const { score, label } = signalScore(s);
    scoreEl.textContent = (score > 0 ? "+" : "") + score;
    scoreEl.className = "score-value";
    if (label === "strong-bull") scoreEl.classList.add("strong-bull");
    else if (label === "strong-bear") scoreEl.classList.add("strong-bear");
    else if (label === "bull") scoreEl.classList.add("strong-bull");
    else if (label === "bear") scoreEl.classList.add("strong-bear");
    else scoreEl.classList.add("weak");

    // Card border tint
    card.classList.remove("bull", "bear", "anomaly");
    if (label.includes("bull")) card.classList.add("bull");
    else if (label.includes("bear")) card.classList.add("bear");
  }

  // ---- Hot/Cold digits ----
  if (s.total < MIN_TICKS) {
    const remain = MIN_TICKS - s.total;
    document.getElementById(`hot-${symbol}`).innerHTML  = `<span class="digit-empty">${remain} more ticks…</span>`;
    document.getElementById(`cold-${symbol}`).innerHTML = `<span class="digit-empty">${remain} more ticks…</span>`;
    return;
  }

  const sorted = s.digits
    .map((count, digit) => ({ digit, pct: (count / s.total) * 100 }))
    .sort((a, b) => b.pct - a.pct);

  const hot  = sorted.slice(0, 3);
  const cold = sorted.slice(-3).reverse();

  document.getElementById(`hot-${symbol}`).innerHTML =
    hot.map(h => `<span class="digit-pill">${h.digit} · ${h.pct.toFixed(0)}%</span>`).join("");
  document.getElementById(`cold-${symbol}`).innerHTML =
    cold.map(c => `<span class="digit-pill">${c.digit} · ${c.pct.toFixed(0)}%</span>`).join("");

  // Anomaly flag
  const maxPct = sorted[0].pct;
  const minPct = sorted[sorted.length - 1].pct;
  if (maxPct > 15 || minPct < 5) card.classList.add("anomaly");
}

// ---- SPARKLINE ----
function drawSparkline(symbol) {
  const s = state[symbol];
  const canvas = document.getElementById(`spark-${symbol}`);
  if (!canvas || s.ticks.length < 2) return;

  const ctx = canvas.getContext("2d");
  const rect = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;

  if (canvas.width !== Math.floor(rect.width * dpr) || canvas.height !== Math.floor(rect.height * dpr)) {
    canvas.width  = Math.floor(rect.width * dpr);
    canvas.height = Math.floor(rect.height * dpr);
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const w = rect.width, h = rect.height;
  ctx.clearRect(0, 0, w, h);

  const min = Math.min(...s.ticks);
  const max = Math.max(...s.ticks);
  const range = max - min || 1;

  const pad = 2;
  const chartW = w - pad * 2;
  const chartH = h - pad * 2;

  const xAt = i => pad + (i / (s.ticks.length - 1)) * chartW;
  const yAt = p => pad + (1 - (p - min) / range) * chartH;

  // Area
  ctx.beginPath();
  ctx.moveTo(pad, h - pad);
  s.ticks.forEach((p, i) => ctx.lineTo(xAt(i), yAt(p)));
  ctx.lineTo(pad + chartW, h - pad);
  ctx.closePath();
  ctx.fillStyle = "rgba(34, 211, 238, 0.08)";
  ctx.fill();

  // Line
  ctx.beginPath();
  s.ticks.forEach((p, i) => {
    if (i === 0) ctx.moveTo(xAt(i), yAt(p));
    else ctx.lineTo(xAt(i), yAt(p));
  });
  ctx.strokeStyle = "#22d3ee";
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

// ============================================
//  GLOBAL STATS  (summary tiles)
// ============================================
function renderGlobal() {
  totalTicksEl.textContent = totalTicksAll.toLocaleString();

  let bestBull = { score: 0, sym: null };
  let bestBear = { score: 0, sym: null };

  MARKETS.forEach(m => {
    const s = state[m.symbol];
    if (s.total < MIN_TICKS) return;
    const { score } = signalScore(s);
    if (score > bestBull.score) bestBull = { score, sym: m.short };
    if (score < bestBear.score) bestBear = { score, sym: m.short };
  });

  topBullEl.textContent = bestBull.sym
    ? `${bestBull.sym} (+${bestBull.score})`
    : "—";
  topBearEl.textContent = bestBear.sym
    ? `${bestBear.sym} (${bestBear.score})`
    : "—";
}

// ============================================
//  SIDEBAR RENDERING
// ============================================
function renderSidebar() {
  renderRanking();
  renderRisk();
  renderRegimes();
  renderTicker();
}

// 🏆 CONFLUENCE RANKING
function renderRanking() {
  const ranked = MARKETS
    .map(m => {
      const s = state[m.symbol];
      if (s.total < MIN_TICKS) return null;
      const { score } = signalScore(s);
      return { sym: m.short, score };
    })
    .filter(Boolean)
    .sort((a, b) => Math.abs(b.score) - Math.abs(a.score))
    .slice(0, 5);

  if (ranked.length === 0) {
    rankingEl.innerHTML = `<div class="rank-empty">Collecting data…</div>`;
    return;
  }

  rankingEl.innerHTML = ranked.map((item, i) => {
    const cls = item.score >= 15 ? "bull" : item.score <= -15 ? "bear" : "neutral";
    return `
      <div class="rank-item">
        <div class="rank-num">${i + 1}</div>
        <div class="rank-sym">${item.sym}</div>
        <div class="rank-score ${cls}">${item.score > 0 ? "+" : ""}${item.score}</div>
      </div>
    `;
  }).join("");
}

// ⚠️ RISK & ANOMALY ALERTS
function renderRisk() {
  const alerts = [];
  MARKETS.forEach(m => {
    const s = state[m.symbol];
    if (s.total < MIN_TICKS) return;
    const b = digitBias(s);
    if (b.hotPct > 15) {
      alerts.push({ sym: m.short, detail: `Digit ${b.hotDigit} at ${b.hotPct.toFixed(0)}%`, level: "danger" });
    } else if (b.coldPct < 5) {
      alerts.push({ sym: m.short, detail: `Digit ${b.coldDigit} at ${b.coldPct.toFixed(0)}%`, level: "danger" });
    } else if (b.hotPct > 13 || b.coldPct < 7) {
      alerts.push({ sym: m.short, detail: `Digit ${b.hotDigit} skew ${b.hotPct.toFixed(0)}%`, level: "warn" });
    }
  });

  // Sort: danger first
  alerts.sort((a, b) => (a.level === b.level ? 0 : a.level === "danger" ? -1 : 1));

  if (alerts.length === 0) {
    riskEl.innerHTML = `<div class="risk-empty">No warnings. All markets look healthy.</div>`;
    return;
  }

  riskEl.innerHTML = alerts.slice(0, 6).map(a => `
    <div class="risk-item ${a.level === "warn" ? "warn" : ""}">
      <span class="risk-sym">${a.sym}</span>
      <span class="risk-detail">${a.detail}</span>
    </div>
  `).join("");
}

// 🌪️ VOLATILITY REGIMES
function renderRegimes() {
  const items = MARKETS.map(m => {
    const s = state[m.symbol];
    if (s.total < MIN_TICKS) return null;
    return { sym: m.short, regime: volatilityRegime(s) };
  }).filter(Boolean);

  if (items.length === 0) {
    regimeEl.innerHTML = `<div class="regime-empty">Collecting data…</div>`;
    return;
  }

  regimeEl.innerHTML = items.map(item => `
    <div class="regime-item">
      <span class="regime-sym">${item.sym}</span>
      <span class="regime-badge ${item.regime}">${item.regime}</span>
    </div>
  `).join("");
}

// Ticker
function renderTicker() {
  if (totalTicksAll === 0) return;
  const items = MARKETS.map(m => {
    const s = state[m.symbol];
    if (!s.lastQuote) return "";
    const dir = s.lastDigit >= 5 ? "up" : "down";
    return `
      <span class="ticker-item">
        <span class="symbol">${m.short}</span>
        <span class="price">${s.lastQuote}</span>
        <span class="change ${dir}">${dir === "up" ? "▲" : "▼"}</span>
      </span>
    `;
  }).join("");
  tickerEl.innerHTML = items + items;
}

// ---- STATUS ----
function setStatus(state, text) {
  statusText.textContent = text;
  statusDot.classList.remove("connected", "error");
  if (state === "connected") statusDot.classList.add("connected");
  if (state === "error") statusDot.classList.add("error");
}

// ---- BOOT ----
buildCards();
connect();

// Resize handler
let resizeTimer;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    MARKETS.forEach(m => drawSparkline(m.symbol));
  }, 200);
});