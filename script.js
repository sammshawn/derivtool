// ============================================
//  DERIV MARKET INTELLIGENCE — Advanced Engine
//  ============================================

const WS_URL = "wss://api.derivws.com/trading/v1/options/ws/public";

const MARKETS = [
  { symbol: "R_10",     name: "Volatility 10",      short: "V10",      decimals: 3 },
  { symbol: "R_25",     name: "Volatility 25",      short: "V25",      decimals: 3 },
  { symbol: "R_50",     name: "Volatility 50",      short: "V50",      decimals: 4 },
  { symbol: "R_75",     name: "Volatility 75",      short: "V75",      decimals: 4 },
  { symbol: "R_100",    name: "Volatility 100",     short: "V100",     decimals: 2 },
  { symbol: "1HZ10V",   name: "Volatility 10 (1s)", short: "V10 1s",   decimals: 2 },
  { symbol: "1HZ25V",   name: "Volatility 25 (1s)", short: "V25 1s",   decimals: 2 },
  { symbol: "1HZ50V",   name: "Volatility 50 (1s)", short: "V50 1s",   decimals: 2 },
  { symbol: "1HZ75V",   name: "Volatility 75 (1s)", short: "V75 1s",   decimals: 2 },
  { symbol: "1HZ100V",  name: "Volatility 100 (1s)", short: "V100 1s", decimals: 2 }
];

const TICK_WINDOW = 100; // Analyze last 100 ticks per market

const state = {};
MARKETS.forEach(m => {
  state[m.symbol] = {
    digits: new Array(10).fill(0),
    ticks: [],          // raw prices for sparkline
    prices: [],         // for momentum
    total: 0,
    lastQuote: null,
    lastDigit: null,
    decimals: m.decimals
  };
});

let ws = null;
let reqId = 1;
let totalTicksAll = 0;

// ---- DOM ----
const statusDot = document.getElementById("statusDot");
const statusText = document.getElementById("statusText");
const marketGrid = document.getElementById("marketGrid");
const totalTicksEl = document.getElementById("totalTicks");
const mostVolatileEl = document.getElementById("mostVolatile");
const strongestTrendEl = document.getElementById("strongestTrend");
const tickerEl = document.getElementById("ticker");
const vixBar = document.getElementById("vixBar");
const vixValue = document.getElementById("vixValue");
const momentumList = document.getElementById("momentumList");
const anomalyList = document.getElementById("anomalyList");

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
    const data = JSON.parse(event.data);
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

  // Store for sparkline & momentum
  s.ticks.push(quoteNum);
  if (s.ticks.length > TICK_WINDOW) s.ticks.shift();

  s.prices.push(quoteNum);
  if (s.prices.length > 20) s.prices.shift(); // momentum window

  renderCard(symbol);
  renderGlobal();
  renderSidebar();
}

// ---- RENDER CARD ----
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
    
    // Hot/Cold digit highlight on the main badge
    if (s.total >= 20) {
      const pct = (s.digits[s.lastDigit] / s.total) * 100;
      digitEl.className = "card-digit";
      if (pct > 13) digitEl.classList.add("hot");
      else if (pct < 7) digitEl.classList.add("cold");
    }
  }

  drawSparkline(symbol);

  if (s.total < 20) {
    document.getElementById(`hot-${symbol}`).innerHTML = `<span class="digit-empty">${20 - s.total} more ticks…</span>`;
    document.getElementById(`cold-${symbol}`).innerHTML = `<span class="digit-empty">${20 - s.total} more ticks…</span>`;
    return;
  }

  const sorted = s.digits
    .map((count, digit) => ({ digit, pct: (count / s.total) * 100 }))
    .sort((a, b) => b.pct - a.pct);

  const hot = sorted.slice(0, 3);
  const cold = sorted.slice(-3).reverse();

  document.getElementById(`hot-${symbol}`).innerHTML = hot
    .map(h => `<span class="digit-pill">${h.digit} · ${h.pct.toFixed(0)}%</span>`).join("");
  document.getElementById(`cold-${symbol}`).innerHTML = cold
    .map(c => `<span class="digit-pill">${c.digit} · ${c.pct.toFixed(0)}%</span>`).join("");

  // Anomaly flag
  const maxPct = sorted[0].pct;
  const minPct = sorted[sorted.length - 1].pct;
  if (maxPct > 15 || minPct < 5) card.classList.add("anomaly");
  else card.classList.remove("anomaly");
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
    canvas.width = Math.floor(rect.width * dpr);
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

  // Area fill
  ctx.beginPath();
  ctx.moveTo(pad, h - pad);
  s.ticks.forEach((price, i) => {
    const x = pad + (i / (s.ticks.length - 1)) * chartW;
    const y = pad + (1 - (price - min) / range) * chartH;
    ctx.lineTo(x, y);
  });
  ctx.lineTo(pad + chartW, h - pad);
  ctx.closePath();
  ctx.fillStyle = "rgba(34, 211, 238, 0.08)";
  ctx.fill();

  // Line
  ctx.beginPath();
  s.ticks.forEach((price, i) => {
    const x = pad + (i / (s.ticks.length - 1)) * chartW;
    const y = pad + (1 - (price - min) / range) * chartH;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = "#22d3ee";
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

// ---- GLOBAL STATS ----
function renderGlobal() {
  totalTicksEl.textContent = totalTicksAll.toLocaleString();

  // Most volatile market (highest standard deviation of digit percentages)
  let mostVolatile = "—";
  let maxVol = 0;
  let strongestTrend = "—";
  let maxMomentum = 0;

  MARKETS.forEach(m => {
    const s = state[m.symbol];
    if (s.total >= 20) {
      const pcts = s.digits.map(c => (c / s.total) * 100);
      const mean = 10;
      const variance = pcts.reduce((sum, p) => sum + Math.pow(p - mean, 2), 0) / 10;
      const stdDev = Math.sqrt(variance);
      if (stdDev > maxVol) {
        maxVol = stdDev;
        mostVolatile = m.short;
      }
    }

    // Momentum
    if (s.prices.length >= 10) {
      const first = s.prices[0];
      const last = s.prices[s.prices.length - 1];
      const change = ((last - first) / first) * 100;
      if (Math.abs(change) > Math.abs(maxMomentum)) {
        maxMomentum = change;
        strongestTrend = `${m.short} (${change > 0 ? "+" : ""}${change.toFixed(2)}%)`;
      }
    }
  });

  mostVolatileEl.textContent = mostVolatile;
  strongestTrendEl.textContent = strongestTrend;
  strongestTrendEl.style.color = maxMomentum > 0 ? "var(--green)" : "var(--red)";
}

// ---- SIDEBAR RENDERING ----
function renderSidebar() {
  // 1. VIX (Volatility Index)
  let totalVariance = 0;
  let count = 0;
  MARKETS.forEach(m => {
    const s = state[m.symbol];
    if (s.total >= 20) {
      const pcts = s.digits.map(c => (c / s.total) * 100);
      const variance = pcts.reduce((sum, p) => sum + Math.pow(p - 10, 2), 0) / 10;
      totalVariance += Math.sqrt(variance);
      count++;
    }
  });
  const vix = count > 0 ? (totalVariance / count) : 0;
  const vixPercent = Math.min((vix / 5) * 100, 100); // Scale 0-5 stdDev to 0-100%
  vixBar.style.width = vixPercent + "%";
  vixValue.textContent = vix.toFixed(1);

  // 2. Momentum List
  const momentumItems = MARKETS.map(m => {
    const s = state[m.symbol];
    if (s.prices.length < 10) return null;
    const first = s.prices[0];
    const last = s.prices[s.prices.length - 1];
    const change = ((last - first) / first) * 100;
    let dir = "neutral";
    if (change > 0.01) dir = "bull";
    else if (change < -0.01) dir = "bear";
    return { sym: m.short, change, dir };
  }).filter(Boolean).sort((a, b) => Math.abs(b.change) - Math.abs(a.change)).slice(0, 5);

  momentumList.innerHTML = momentumItems.map(item => `
    <div class="momentum-item">
      <span class="sym">${item.sym}</span>
      <span class="dir ${item.dir}">${item.change > 0 ? "+" : ""}${item.change.toFixed(2)}%</span>
    </div>
  `).join("");

  // 3. Anomaly Detector
  const anomalies = [];
  MARKETS.forEach(m => {
    const s = state[m.symbol];
    if (s.total < 20) return;
    const sorted = s.digits.map((c, d) => ({ d, pct: (c / s.total) * 100 })).sort((a, b) => b.pct - a.pct);
    if (sorted[0].pct > 15) {
      anomalies.push({ sym: m.short, detail: `Digit ${sorted[0].d} at ${sorted[0].pct.toFixed(0)}%` });
    } else if (sorted[sorted.length - 1].pct < 5) {
      anomalies.push({ sym: m.short, detail: `Digit ${sorted[sorted.length - 1].d} at ${sorted[sorted.length - 1].pct.toFixed(0)}%` });
    }
  });

  anomalyList.innerHTML = anomalies.length > 0 
    ? anomalies.map(a => `
        <div class="anomaly-item">
          <span class="sym">${a.sym}</span>
          <span class="detail">${a.detail}</span>
        </div>
      `).join("")
    : `<div class="anomaly-empty">No anomalies detected — all markets look normal.</div>`;

  // 4. Ticker
  if (totalTicksAll > 0) {
    const tickerItems = MARKETS.map(m => {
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
    // Duplicate for seamless loop
    tickerEl.innerHTML = tickerItems + tickerItems;
  }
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

// Resize handler for sparklines
let resizeTimer;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    MARKETS.forEach(m => drawSparkline(m.symbol));
  }, 200);
});