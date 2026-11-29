import { getState, deviceStatus, latestByType } from './store.js';

const KEY = 'studentiot4-neural-command-state-v1';
const defaults = { mode: 'NORMAL', automation: false, refreshPaused: false, alerts: [], history: [] };
let state = load();
let root;
let monitorTimer = null;

function load() {
  try { return { ...defaults, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; }
  catch { return { ...defaults }; }
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (error) { console.warn('Command Center state could not be persisted.', error); }
  render();
}
function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
function stamp() { return new Date().toLocaleTimeString([], { hour:'2-digit', minute:'2-digit', second:'2-digit' }); }
function makeId() { return globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`; }
function formatReading(row) { return row ? `${row.sensor_value} ${row.unit} · ${new Date(row.created_at).toLocaleString()}` : 'No reading received yet.'; }
function record(title, detail, status='complete') {
  state.history.unshift({ id: makeId(), title, detail, status, time: stamp() });
  state.history = state.history.slice(0, 12);
  save();
}
function addAlert(title, detail, level='warning') {
  if (state.alerts.some(a => !a.acknowledged && a.title === title)) return;
  state.alerts.unshift({ id: crypto.randomUUID?.() || String(Date.now()), title, detail, level, time: stamp(), acknowledged:false });
  state.alerts = state.alerts.slice(0, 20);
  save();
}
function currentSnapshot() {
  const s = getState();
  const d = deviceStatus();
  return { device:d, supabase:s.connection.supabase, realtime:s.connection.realtime, rows:s.rows.length, latest:s.rows[0] || null, byType:latestByType(s.rows), lastSync:s.connection.lastSync };
}
function runDiagnostics() {
  const x = currentSnapshot();
  const checks = [
    ['Supabase connection', x.supabase === 'ok' ? 'Connected' : 'Not healthy'],
    ['Realtime channel', x.realtime === 'ok' ? 'Receiving events' : 'Fallback / reconnect state'],
    ['ESP32 telemetry', x.device.code === 'ONLINE' ? 'Fresh readings received' : x.device.detail],
    ['Reading buffer', x.rows + ' validated real records in memory']
  ];
  const failures = checks.filter(c => !['Connected','Receiving events','Fresh readings received'].includes(c[1]));
  record('System diagnostic scan', checks.map(c => c[0]+': '+c[1]).join(' · '), failures.length ? 'attention' : 'complete');
  if (failures.length) addAlert('Diagnostic attention required', failures.map(c=>c[0]+': '+c[1]).join('; '), 'warning');
  else record('Diagnostics passed', 'All current connection and telemetry checks are healthy.');
}
function execute(raw) {
  const text = raw.trim();
  if (!text) return;
  const q = text.toLowerCase();
  if (q === 'help' || q.includes('what can you do') || q.includes('commands')) {
    return 'Available read-only queries: status, connection status, latest readings, temperature, humidity. Software actions: run diagnostics, enable/disable automation, safe/normal/performance mode, pause/resume dashboard refresh, acknowledge alerts.';
  }
  if (q.includes('latest') || q.includes('temperature') || q.includes('humidity') || q.includes('connection')) {
    const x = currentSnapshot();
    if (q.includes('temperature')) return 'Latest temperature: ' + formatReading(x.byType.temperature);
    if (q.includes('humidity')) return 'Latest humidity: ' + formatReading(x.byType.humidity);
    if (q.includes('connection')) return `Supabase: ${x.supabase}. Realtime: ${x.realtime}. Device: ${x.device.code} — ${x.device.detail}`;
    return `Latest real readings — Temperature: ${formatReading(x.byType.temperature)} | Humidity: ${formatReading(x.byType.humidity)}. These values come from the current Supabase reading buffer.`;
  }
  if (q.includes('status') || q.includes('health') || q.includes('diagnostic') || q.includes('scan')) {
    runDiagnostics();
    return 'I ran a live software diagnostic using the current Supabase, Realtime, and ESP32 telemetry states.';
  }
  if (q.includes('automation on') || q.includes('enable automation')) {
    state.automation = true; save(); record('Automation enabled', 'Local software alerts for stale/offline telemetry are armed.');
    return 'Automation is enabled. It currently handles software-side telemetry alerts only.';
  }
  if (q.includes('automation off') || q.includes('disable automation')) {
    state.automation = false; save(); record('Automation disabled', 'Local software alert rules are paused.');
    return 'Automation is disabled.';
  }
  if (q.includes('safe mode')) {
    state.mode = 'SAFE'; save(); record('Operating mode changed', 'SAFE mode selected.');
    return 'SAFE profile is selected as a software preference. It does not currently enforce update restrictions or send hardware commands.';
  }
  if (q.includes('performance mode')) {
    state.mode = 'PERFORMANCE'; save(); record('Operating mode changed', 'PERFORMANCE mode selected.');
    return 'PERFORMANCE mode is active. This is a software preference; it does not change ESP32 firmware.';
  }
  if (q.includes('normal mode')) {
    state.mode = 'NORMAL'; save(); record('Operating mode changed', 'NORMAL mode selected.');
    return 'NORMAL mode is active.';
  }
  if (q.includes('pause dashboard') || q.includes('pause refresh')) {
    state.refreshPaused = true; save(); record('Dashboard refresh paused', 'Sensor acquisition continues; only periodic dashboard rendering is paused.');
    return 'Dashboard visual refresh is paused. Supabase collection and polling continue in the background.';
  }
  if (q.includes('resume dashboard') || q.includes('resume refresh')) {
    state.refreshPaused = false; save(); record('Dashboard refresh resumed', 'Periodic dashboard rendering is active.');
    return 'Dashboard visual refresh resumed.';
  }
  if (q.includes('acknowledge alerts') || q.includes('clear alerts')) {
    state.alerts = state.alerts.map(a => ({ ...a, acknowledged:true })); save(); record('Alerts acknowledged', 'All current alerts were marked as acknowledged.');
    return 'All current alerts have been acknowledged.';
  }
  return 'I do not recognize that software command yet. Try: help, status, latest readings, temperature, humidity, connection status, run diagnostics, enable automation, safe mode, pause dashboard, or acknowledge alerts.';
}
function assistantReply(message) {
  const result = execute(message);
  const chat = root?.querySelector('[data-chat-log]');
  if (chat) {
    const node = document.createElement('div');
    node.className = 'nc-chat-message assistant';
    node.textContent = result;
    chat.append(node);
    chat.scrollTop = chat.scrollHeight;
  }
}
function render() {
  if (!root) return;
  const snap = currentSnapshot();
  const openAlerts = state.alerts.filter(a=>!a.acknowledged);
  root.querySelector('[data-mode]').textContent = state.mode;
  root.querySelector('[data-automation]').textContent = state.automation ? 'ARMED' : 'OFF';
  root.querySelector('[data-refresh]').textContent = state.refreshPaused ? 'PAUSED' : 'LIVE';
  root.querySelector('[data-alert-count]').textContent = String(openAlerts.length);
  root.querySelector('[data-system-summary]').textContent = snap.device.code + ' · Supabase ' + snap.supabase.toUpperCase() + ' · Realtime ' + snap.realtime.toUpperCase();
  root.querySelector('[data-command-history]').innerHTML = state.history.length ? state.history.map(h => `<div class="nc-history-row"><span class="nc-history-dot ${esc(h.status)}"></span><div><strong>${esc(h.title)}</strong><small>${esc(h.detail)}</small></div><time>${esc(h.time)}</time></div>`).join('') : '<p class="nc-empty">No commands executed in this session.</p>';
  root.querySelector('[data-alert-list]').innerHTML = state.alerts.length ? state.alerts.map(a => `<div class="nc-alert-row ${a.acknowledged?'acknowledged':''}"><div><strong>${esc(a.title)}</strong><small>${esc(a.detail)}</small></div><span>${a.acknowledged?'ACK':'OPEN'}</span></div>`).join('') : '<p class="nc-empty">No software alerts. Live telemetry will be evaluated here.</p>';
  root.querySelector('[data-automation-toggle]').setAttribute('aria-pressed', String(state.automation));
  root.querySelector('[data-refresh-toggle]').setAttribute('aria-pressed', String(state.refreshPaused));
  root.querySelectorAll('[data-mode-choice]').forEach(b=>b.classList.toggle('selected', b.dataset.modeChoice===state.mode));
}
function mount() {
  const nav = document.querySelector('.nav');
  const main = document.querySelector('.main');
  if (!nav || !main) return;
  const link = document.createElement('a');
  link.className = 'nav-link';
  link.href = '#command-center';
  link.textContent = 'Command Center';
  nav.insertBefore(link, nav.querySelector('[href="#analytics"]') || null);

  root = document.createElement('section');
  root.id = 'command-center';
  root.className = 'section nc-section';
  root.innerHTML = `
    <div class="section-head"><div><p class="eyebrow">NEURAL CORE / SOFTWARE OPERATIONS</p><h2>Command Center</h2></div><span class="nc-software-only">SOFTWARE CONTROL · NO HARDWARE COMMANDS</span></div>
    <div class="nc-overview panel">
      <div class="nc-core-orb"><div class="nc-orb-ring"></div><div class="nc-orb-ring ring-two"></div><div class="nc-orb-center">NC</div></div>
      <div class="nc-overview-copy"><span class="kicker">SYSTEM SNAPSHOT</span><h3 data-system-summary>Reading live system state…</h3><p>One control surface for application modes, local automation, diagnostics, alerts, and assistant commands.</p><div class="nc-state-chips"><span>MODE <b data-mode>NORMAL</b></span><span>AUTOMATION <b data-automation>OFF</b></span><span>REFRESH <b data-refresh>LIVE</b></span><span>OPEN ALERTS <b data-alert-count>0</b></span></div></div>
    </div>
    <div class="nc-grid">
      <article class="panel nc-control-panel"><div class="panel-head"><div><span class="kicker">OPERATING MODE</span><h3>Software profiles</h3></div><span class="status-pill info">LOCAL STATE</span></div>
        <div class="nc-mode-grid"><button data-mode-choice="NORMAL" class="nc-mode selected"><strong>Normal</strong><small>Balanced dashboard behavior</small></button><button data-mode-choice="PERFORMANCE" class="nc-mode"><strong>Performance</strong><small>Performance preference</small></button><button data-mode-choice="SAFE" class="nc-mode"><strong>Safe</strong><small>Conservative update posture</small></button></div>
        <div class="nc-toggle-row"><div><strong>Software automation</strong><small>Local stale/offline telemetry alerts</small></div><button class="nc-switch" data-automation-toggle aria-pressed="false">Toggle</button></div>
        <div class="nc-toggle-row"><div><strong>Dashboard auto-refresh</strong><small>Pauses rendering only; data collection continues</small></div><button class="nc-switch" data-refresh-toggle aria-pressed="false">Toggle</button></div>
        <button class="primary-btn nc-wide" data-run-diagnostics>Run system diagnostics <span>↗</span></button>
        <button class="ghost-btn nc-wide" data-ack-alerts>Acknowledge all alerts</button>
      </article>
      <article class="panel nc-assistant-panel"><div class="panel-head"><div><span class="kicker">NEURAL ASSISTANT</span><h3>Software command interface</h3></div><span class="status-pill ok">LOCAL ENGINE</span></div>
        <div class="nc-chat-log" data-chat-log><div class="nc-chat-message assistant">Neural Core is ready. I can inspect system status and change supported software settings. I cannot control physical hardware yet.</div></div>
        <form class="nc-command-form" data-command-form><input data-command-input autocomplete="off" placeholder="Try “run diagnostics” or “safe mode”…" aria-label="Software command"><button class="primary-btn" type="submit">Execute</button></form>
        <div class="nc-suggestions"><button data-suggestion="run diagnostics">Diagnostics</button><button data-suggestion="latest readings">Latest readings</button><button data-suggestion="temperature">Temperature</button><button data-suggestion="humidity">Humidity</button><button data-suggestion="connection status">Connections</button><button data-suggestion="enable automation">Enable automation</button><button data-suggestion="safe mode">Safe mode</button><button data-suggestion="acknowledge alerts">Acknowledge alerts</button></div>
      </article>
      <article class="panel"><div class="panel-head"><div><span class="kicker">EVENT STREAM</span><h3>Command history</h3></div><span class="status-pill info">LAST 12</span></div><div class="nc-history" data-command-history><p class="nc-empty">No commands yet.</p></div></article>
      <article class="panel"><div class="panel-head"><div><span class="kicker">ATTENTION CENTER</span><h3>Software alerts</h3></div><span class="status-pill info">TELEMETRY AWARE</span></div><div class="nc-alert-list" data-alert-list><p class="nc-empty">No alerts.</p></div></article>
    </div>
    <p class="nc-footnote">Safety boundary: all controls in this phase affect the web application only. Sensor acquisition and Supabase integration remain independent and continue operating.</p>
  `;
  const analytics = main.querySelector('#analytics');
  main.insertBefore(root, analytics || main.querySelector('footer'));

  root.addEventListener('click', event => {
    const mode = event.target.closest('[data-mode-choice]');
    if (mode) { state.mode = mode.dataset.modeChoice; record('Operating mode changed', state.mode + ' mode selected.'); }
    if (event.target.closest('[data-automation-toggle]')) { state.automation = !state.automation; record('Automation ' + (state.automation?'enabled':'disabled'), 'Software-only telemetry alert rules.'); }
    if (event.target.closest('[data-refresh-toggle]')) { state.refreshPaused = !state.refreshPaused; record('Dashboard refresh ' + (state.refreshPaused?'paused':'resumed'), 'Sensor acquisition remains active.'); }
    if (event.target.closest('[data-run-diagnostics]')) runDiagnostics();
    if (event.target.closest('[data-ack-alerts]')) { state.alerts = state.alerts.map(a=>({...a,acknowledged:true})); record('Alerts acknowledged','All current alerts marked as acknowledged.'); }
    const suggestion = event.target.closest('[data-suggestion]');
    if (suggestion) { const input=root.querySelector('[data-command-input]'); input.value=suggestion.dataset.suggestion; root.querySelector('[data-command-form]').requestSubmit(); }
  });
  root.querySelector('[data-command-form]').addEventListener('submit', event => {
    event.preventDefault();
    const input = root.querySelector('[data-command-input]');
    const message = input.value.trim();
    if (!message) return;
    const chat = root.querySelector('[data-chat-log]');
    const user = document.createElement('div'); user.className='nc-chat-message user'; user.textContent=message; chat.append(user);
    input.value=''; assistantReply(message);
  });
  render();
}
export function initCommandCenter() {
  mount();
  if (monitorTimer) window.clearInterval(monitorTimer);
  monitorTimer = window.setInterval(() => {
    const d = deviceStatus();
    if (state.automation && d.code === 'OFFLINE') addAlert('ESP32 telemetry is stale', d.detail);
    if (state.automation && d.code === 'ERROR') addAlert('Telemetry runtime error', d.detail, 'error');
    render();
  }, 5000);
}
export function shouldRefreshDashboard() { return !state.refreshPaused; }
export function getOperatingMode() { return state.mode; }
