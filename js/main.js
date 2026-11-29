import { APP, RUNTIME, DEVICE, UPDATE } from './config.js';
import { initSupabase, loadReadings, teardown } from './supabase-client.js';
import { subscribe, getState, setUpdate } from './store.js';
import { bindUI, render } from './ui.js';
import { initNeuralViz, pushPulse } from './neural-viz.js';
import { checkForUpdate, applyUpdate, repairAppCache, registerSW } from './software-center.js';
import { initCommandCenter, shouldRefreshDashboard, getOperatingMode } from './command-center.js';
import { initDeviceControl } from './device-control.js';

function downloadCsv(filename, rows) {
  const header = ['id','created_at','sensor_name','sensor_type','sensor_value','unit'];
  const escape = v => '"' + String(v ?? '').replace(/"/g,'""') + '"';
  const lines = [header.join(',')].concat(rows.map(r => header.map(h => escape(r[h])).join(',')));
  const blob = new Blob([lines.join('\\n')], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = filename; a.click();
  URL.revokeObjectURL(a.href);
}
async function doCheckUpdate() {
  setUpdate({ status:'checking', message:'Checking for updates...' });
  try {
    const info = await checkForUpdate();
    setUpdate({ status:info.available?'available':'current', message:info.available?'Update '+info.latest+' available.':'You are on the latest approved version.', latest:info.manifest });
    render();
  } catch (e) {
    setUpdate({ status:'error', message:e.message||'Update check failed.' });
    render();
  }
}
const actions = {
  refresh:()=>loadReadings(true),
  checkUpdate:()=>doCheckUpdate(),
  applyUpdate:async()=>{
    if(getOperatingMode()==='SAFE'){
      alert('SAFE profile is active. Switch to NORMAL mode before applying an approved software update.');
      return;
    }
    if(!confirm('Apply the approved update? The new version will activate and reload the dashboard.'))return;
    try{await applyUpdate();}catch(error){setUpdate({status:'error',message:error.message||'Update could not be applied.'});render();}
  },
  repairCache:()=>{if(confirm('Repair the local app cache and reload? This does not roll back the deployed release.'))repairAppCache();},
  exportCsv:()=>{
    const rows=getState().rows;
    if(!rows.length){alert('No real readings to export.');return;}
    downloadCsv('neural-core-'+DEVICE.name+'-'+new Date().toISOString().slice(0,10)+'.csv',rows);
  }
};
async function boot(){
  document.getElementById('appVersion')?.replaceChildren(document.createTextNode(APP.version));
  initCommandCenter();
  bindUI(actions);
  subscribe(()=>{if(shouldRefreshDashboard())render();});
  render();
  const canvas=document.getElementById('neuralCanvas');if(canvas)initNeuralViz(canvas);
  await initSupabase();
  await initDeviceControl();
  let lastId=null;
  subscribe(s=>{const id=s.rows[0]?.id;if(id&&id!==lastId){lastId=id;pushPulse();}});
  setInterval(()=>{if(shouldRefreshDashboard())render();},RUNTIME.statusTickMs);
  registerSW().then(r=>{if(r.supported)console.log('SW registered');});
  doCheckUpdate();
  setInterval(doCheckUpdate,UPDATE.checkIntervalMs);
  window.addEventListener('beforeunload',teardown);
}
boot().catch(err=>{console.error(err);const el=document.getElementById('fatalError');if(el){el.hidden=false;el.textContent='Startup error: '+(err.message||err);}});
