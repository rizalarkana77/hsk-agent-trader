// Dashboard server: halaman statis + API state + chat PnL (jawaban dari state agent).
// Jalankan: node src/server.js  -> http://localhost:8741
const http = require("http");
const fs = require("fs");
const path = require("path");
const config = require("../config");
const { loadState, saveState } = require("./state");
const { positionPnlUsd } = require("./risk");

const PUBLIC = path.join(__dirname, "..", "public");

function fmt(n, d = 2) {
  return Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
}

/** Jawab pertanyaan chat dari state agent (keyword-based, ID + EN). */
function answerChat(state, text) {
  const q = (text || "").toLowerCase();
  const sig = state.lastSignal;
  const price = sig ? sig.poolPriceUsd : 0;
  const openPnl = positionPnlUsd(state.position, price);
  const today = new Date().toISOString().slice(0, 10);
  const day = state.daily[today] || { realizedPnlUsd: 0, trades: 0 };
  const totalRealized = Object.values(state.daily).reduce((s, d) => s + (d.realizedPnlUsd || 0), 0);

  if (/(pnl|profit|rugi|untung|labah?)/.test(q)) {
    return `PnL terbuka: $${fmt(openPnl)} (posisi ${fmt(state.position.hsk, 4)} HSK @ $${fmt(price, 4)}). PnL terealisasi hari ini: $${fmt(day.realizedPnlUsd)}, total: $${fmt(totalRealized)}. Trade hari ini: ${day.trades}.`;
  }
  if (/(posisi|position|pegang|hold)/.test(q)) {
    if (state.position.hsk <= 0) return "Tidak ada posisi HSK terbuka saat ini.";
    return `Posisi: ${fmt(state.position.hsk, 4)} HSK, entry rata-rata $${fmt(state.position.avgEntryUsd, 4)}, harga pool sekarang $${fmt(price, 4)}, PnL terbuka $${fmt(openPnl)}.`;
  }
  if (/(saldo|balance|wallet)/.test(q)) {
    return `Saldo: ${fmt(state.balances.hsk, 4)} HSK (native), ${fmt(state.balances.whsk, 4)} WHSK, ${fmt(state.balances.usdt)} USDT.`;
  }
  if (/(harga|price|sinyal|signal)/.test(q)) {
    if (!sig) return "Belum ada sinyal — agent belum menjalankan tick pertama.";
    return `Harga pool HSKSwap: $${fmt(sig.poolPriceUsd, 4)}; referensi CoinGecko: $${fmt(sig.refPriceUsd, 4)}; deviasi ${fmt(sig.deviationPct)}%. EMA fast $${fmt(sig.emaFast, 4)} / slow $${fmt(sig.emaSlow, 4)}.`;
  }
  if (/(kenapa|why|keputusan|decision|terakhir|last)/.test(q)) {
    const d = state.lastDecision;
    if (!d) return "Belum ada keputusan tercatat.";
    return `Keputusan terakhir (${d.ts}): ${d.action} — ${d.reason}`;
  }
  if (/(trade|transaksi|riwayat|history)/.test(q)) {
    const last = state.trades.slice(-5).reverse();
    if (!last.length) return "Belum ada trade tercatat.";
    return last.map((t) => `${t.ts} ${t.side} $${fmt(t.sizeUsd)} @ $${fmt(t.priceUsd, 4)} [${t.status}]${t.txHash ? " tx " + t.txHash.slice(0, 14) + "…" : ""}`).join("\n");
  }
  if (/(kill|stop|berhenti|matikan)/.test(q)) {
    return state.killSwitch ? "Kill switch AKTIF — agent tidak trading." : "Kill switch nonaktif. Ketik 'kill on' untuk mengaktifkan, 'kill off' untuk mematikan.";
  }
  if (/kill on/.test(q)) return "__KILL_ON__";
  if (/kill off/.test(q)) return "__KILL_OFF__";
  if (/(status|halo|hai|hello|hi)/.test(q)) {
    return `Agent ${state.killSwitch ? "BERHENTI (kill switch)" : "aktif"}. Posisi ${fmt(state.position.hsk, 4)} HSK, PnL terbuka $${fmt(openPnl)}, ${state.trades.length} trade tercatat. Tanya: pnl / posisi / saldo / harga / keputusan terakhir / riwayat.`;
  }
  return "Saya bisa menjawab soal: pnl, posisi, saldo, harga/sinyal, keputusan terakhir, riwayat trade, dan kill switch.";
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://localhost");
  const send = (code, body, type = "application/json") => {
    res.writeHead(code, { "Content-Type": type });
    res.end(body);
  };

  if (url.pathname === "/api/state") {
    return send(200, JSON.stringify(loadState()));
  }
  if (url.pathname === "/api/chat" && req.method === "POST") {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      try {
        const { message } = JSON.parse(body || "{}");
        const state = loadState();
        let ans = answerChat(state, message);
        if (ans === "__KILL_ON__") {
          state.killSwitch = true;
          saveState(state);
          ans = "Kill switch DIAKTIFKAN. Agent berhenti trading sampai dimatikan.";
        } else if (ans === "__KILL_OFF__") {
          state.killSwitch = false;
          saveState(state);
          ans = "Kill switch dimatikan. Agent boleh trading lagi (file KILL_SWITCH juga harus tidak ada).";
        }
        send(200, JSON.stringify({ answer: ans }));
      } catch (e) {
        send(400, JSON.stringify({ error: e.message }));
      }
    });
    return;
  }
  if (url.pathname === "/" || url.pathname === "/index.html") {
    return send(200, fs.readFileSync(path.join(PUBLIC, "index.html"), "utf8"), "text/html");
  }
  send(404, JSON.stringify({ error: "not found" }));
});

server.listen(config.server.port, () => {
  console.log(`Dashboard: http://localhost:${config.server.port}`);
});
