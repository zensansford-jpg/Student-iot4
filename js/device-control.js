import { APP, DEVICE } from './config.js';
import { getClient } from './supabase-client.js';

const COMMAND_TABLE = 'device_commands';
const OPERATOR_TABLE = 'device_control_operators';
const COLUMNS = 'id,target,desired_state,status,created_at,expires_at,acknowledged_at';
let client = null;
let root = null;
let user = null;
let isOperator = false;
let commands = [];
let message = 'Sign in with your email to request operator access.';
let messageLevel = 'info';
let channel = null;
let pollTimer = null;
let busy = false;

const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({
  '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
}[c]));
const time = value => value ? new Date(value).toLocaleString() : '—';

function latestFor(target) {
  return commands.find(row => row.target === target && row.status === 'acknowledged') || null;
}
function pendingFor(target) {
  return commands.some(row => row.target === target && row.status === 'pending' && new Date(row.expires_at).getTime() > Date.now());
}
function cardState(target) {
  const latest = latestFor(target);
  if (pendingFor(target)) return { label:'COMMAND PENDING', detail:'Waiting for ESP32 acknowledgement', on:latest?.desired_state ?? null };
  if (latest) return { label:latest.desired_state ? 'ON' : 'OFF', detail:'Last acknowledged · ' + time(latest.acknowledged_at), on:latest.desired_state };
  return { label:'UNKNOWN', detail:'No acknowledged command yet', on:null };
}
function render() {
  if (!root) return;
  const external = cardState('external_led');
  const onboard = cardState('builtin_led');
  const authMarkup = user
    ? `<div class="nc-led-auth-state"><span class="nc-led-auth-dot ${isOperator?'online':'pending'}"></span><div><strong>${isOperator?'OPERATOR AUTHORIZED':'SIGN-IN COMPLETE · ACCESS PENDING'}</strong><small>${isOperator?'This account may issue LED commands.':'This account is not yet on the device operator allowlist.'}</small></div><button type="button" class="ghost-btn" data-led-signout>Sign out</button></div>
       ${!isOperator ? `<div class="nc-led-uid"><span>Account ID</span><code>${escapeHtml(user.id)}</code><button type="button" class="ghost-btn" data-led-copy>Copy ID</button></div>` : ''}`
    : `<form class="nc-led-login" data-led-login><label for="ncLedEmail">Operator email</label><div><input id="ncLedEmail" name="email" type="email" autocomplete="email" required placeholder="you@example.com"><button class="primary-btn" type="submit" ${busy?'disabled':''}>Send sign-in link</button></div><small>Supabase sends a one-time sign-in link. LED controls stay locked until this account is explicitly authorized.</small></form>`;
  const controlsDisabled = !isOperator || busy;
  root.innerHTML = `
    <div class="section-head"><div><p class="eyebrow">NEURAL CORE / DEVICE CONTROL</p><h2>Hardware Command Link</h2></div><span class="nc-software-only">SUPABASE COMMAND QUEUE</span></div>
    <article class="panel nc-led-auth-panel">
      <div class="panel-head"><div><span class="kicker">OPERATOR ACCESS</span><h3>Secure control session</h3></div><span class="status-pill ${isOperator?'ok':'info'}">${isOperator?'AUTHORIZED':'AUTH REQUIRED'}</span></div>
      ${authMarkup}
      <p class="nc-led-message ${escapeHtml(messageLevel)}" role="status" aria-live="polite">${escapeHtml(message)}</p>
    </article>
    <div class="nc-led-grid">
      <article class="panel nc-led-card">
        <div class="panel-head"><div><span class="kicker">OUTPUT 01</span><h3>External LED</h3></div><span class="status-pill info">GPIO 5</span></div>
        <div class="nc-led-orb ${external.on===true?'is-on':external.on===false?'is-off':''}"><span></span></div>
        <strong class="nc-led-state">${external.label}</strong><small>${escapeHtml(external.detail)}</small>
        <div class="nc-led-actions"><button type="button" class="primary-btn" data-led-command="external_led" data-led-state="true" ${controlsDisabled?'disabled':''}>Turn ON</button><button type="button" class="ghost-btn" data-led-command="external_led" data-led-state="false" ${controlsDisabled?'disabled':''}>Turn OFF</button></div>
      </article>
      <article class="panel nc-led-card">
        <div class="panel-head"><div><span class="kicker">OUTPUT 02</span><h3>Built-in LED</h3></div><span class="status-pill info">GPIO 2 · PROVISIONAL</span></div>
        <div class="nc-led-orb ${onboard.on===true?'is-on':onboard.on===false?'is-off':''}"><span></span></div>
        <strong class="nc-led-state">${onboard.label}</strong><small>${escapeHtml(onboard.detail)}</small>
        <div class="nc-led-actions"><button type="button" class="primary-btn" data-led-command="builtin_led" data-led-state="true" ${controlsDisabled?'disabled':''}>Turn ON</button><button type="button" class="ghost-btn" data-led-command="builtin_led" data-led-state="false" ${controlsDisabled?'disabled':''}>Turn OFF</button></div>
      </article>
    </div>
    <article class="panel nc-led-queue">
      <div class="panel-head"><div><span class="kicker">COMMAND TELEMETRY</span><h3>Recent device commands</h3></div><span class="status-pill info">LAST 12</span></div>
      <div class="nc-led-command-list">${commands.length ? commands.slice(0,12).map(row=>`<div class="nc-led-command-row"><div><strong>${row.target==='external_led'?'External LED':'Built-in LED'} · ${row.desired_state?'ON':'OFF'}</strong><small>${time(row.created_at)} · expires ${time(row.expires_at)}</small></div><span class="status-pill ${row.status==='acknowledged'?'ok':row.status==='failed'?'warn':'info'}">${escapeHtml(row.status.toUpperCase())}</span></div>`).join('') : '<p class="nc-empty">No commands loaded yet.</p>'}</div>
    </article>
    <p class="nc-footnote">Commands are written to Supabase separately from sensor_readings. The ESP32 must acknowledge a command after applying it. GPIO 2 remains provisional until the board's onboard LED is physically verified.</p>
  `;
}

async function loadCommands() {
  if (!client || !user || !isOperator) return;
  const { data, error } = await client.from(COMMAND_TABLE).select(COLUMNS)
    .eq('device_name', DEVICE.name).order('created_at', { ascending:false }).limit(30);
  if (error) {
    message = 'Could not load command history: ' + error.message;
    messageLevel = 'error';
  } else {
    commands = data || [];
  }
  render();
}

async function checkOperator() {
  if (!client || !user) { isOperator=false; commands=[]; render(); return; }
  const { data, error } = await client.from(OPERATOR_TABLE).select('user_id,enabled')
    .eq('user_id', user.id).maybeSingle();
  if (error) {
    isOperator=false;
    message='Operator authorization is not ready yet. Database setup may still be pending: ' + error.message;
    messageLevel='error';
    render();
    return;
  }
  isOperator=Boolean(data?.enabled);
  if (isOperator) {
    message='Operator access verified. Commands will expire after 60 seconds if the ESP32 does not receive them.';
    messageLevel='success';
    await loadCommands();
    subscribeCommands();
  } else {
    message='Signed in successfully, but this account is not authorized to control the device yet. Copy the Account ID below so it can be added to the operator allowlist.';
    messageLevel='info';
    commands=[];
  }
  render();
}

function subscribeCommands() {
  if (!client || channel || !isOperator) return;
  channel=client.channel('studentiot4-device-command-ui')
    .on('postgres_changes',{event:'*',schema:'public',table:COMMAND_TABLE,filter:'device_name=eq.'+DEVICE.name},()=>loadCommands())
    .subscribe();
  if (pollTimer) clearInterval(pollTimer);
  pollTimer=setInterval(loadCommands,5000);
}

async function sendCommand(target, desiredState) {
  if (!client || !user || !isOperator || busy) return;
  if (!['external_led','builtin_led'].includes(target)) return;
  busy=true;
  message='Sending ' + target.replace('_',' ') + ' command to Supabase…';
  messageLevel='info';
  render();
  const { data, error } = await client.from(COMMAND_TABLE).insert({
    device_name:DEVICE.name,
    target,
    desired_state:desiredState,
    requested_by:user.id
  }).select(COLUMNS).single();
  busy=false;
  if (error) {
    message='Command was not queued: ' + error.message;
    messageLevel='error';
  } else {
    commands=[data,...commands.filter(row=>row.id!==data.id)].slice(0,30);
    message=(desiredState?'ON':'OFF')+' command queued in Supabase. Waiting for ESP32 acknowledgement.';
    messageLevel='success';
  }
  render();
}

function mount() {
  const nav=document.querySelector('.nav');
  const main=document.querySelector('.main');
  if (!nav || !main) return;
  if (!nav.querySelector('[href="#hardware-control"]')) {
    const link=document.createElement('a');
    link.className='nav-link';
    link.href='#hardware-control';
    link.textContent='Hardware Control';
    nav.insertBefore(link,nav.querySelector('[href="#device"]')||null);
  }
  root=document.createElement('section');
  root.id='hardware-control';
  root.className='section nc-section';
  main.insertBefore(root,main.querySelector('#device')||main.querySelector('footer'));
  root.addEventListener('submit',async event=>{
    if (!event.target.matches('[data-led-login]')) return;
    event.preventDefault();
    if (!client) return;
    const email=new FormData(event.target).get('email')?.toString().trim();
    if (!email) return;
    busy=true; message='Requesting a secure sign-in link…'; messageLevel='info'; render();
    const { error }=await client.auth.signInWithOtp({
      email,
      options:{emailRedirectTo:APP.pagesUrl,shouldCreateUser:true}
    });
    busy=false;
    message=error ? 'Sign-in link could not be sent: '+error.message : 'Check your email for the Supabase sign-in link, then return to this dashboard.';
    messageLevel=error?'error':'success';
    render();
  });
  root.addEventListener('click',async event=>{
    const command=event.target.closest('[data-led-command]');
    if (command) {
      const approved=confirm('Send '+(command.dataset.ledState==='true'?'ON':'OFF')+' command to '+(command.dataset.ledCommand==='external_led'?'the external LED (GPIO 5)':'the built-in LED (GPIO 2, provisional)')+'?');
      if (approved) await sendCommand(command.dataset.ledCommand,command.dataset.ledState==='true');
      return;
    }
    if (event.target.closest('[data-led-signout]')) {
      await client?.auth.signOut();
      return;
    }
    if (event.target.closest('[data-led-copy]') && user?.id) {
      try { await navigator.clipboard.writeText(user.id); message='Account ID copied.'; messageLevel='success'; }
      catch { message='Copy was blocked by the browser. Select the Account ID text manually.'; messageLevel='warn'; }
      render();
    }
  });
  render();
}

export async function initDeviceControl() {
  mount();
  client=getClient();
  if (!client) {
    message='Supabase client is not initialized. Hardware controls remain locked.';
    messageLevel='error'; render(); return;
  }
  const { data, error }=await client.auth.getSession();
  if (error) {
    message='Could not read the Supabase sign-in session: '+error.message;
    messageLevel='error';
  } else {
    user=data.session?.user || null;
  }
  render();
  if (user) await checkOperator();
  client.auth.onAuthStateChange((_event,session)=>{
    user=session?.user || null;
    isOperator=false;
    commands=[];
    setTimeout(()=>checkOperator(),0);
  });
}
