export const APP = {
  name: 'Neural Core — StudentIoT4',
  version: '1.1.0',
  build: '2026-11-22',
  channel: 'stable',
  repo: 'https://github.com/zensansford-jpg/Student-iot4',
  pagesUrl: 'https://zensansford-jpg.github.io/Student-iot4/'
};
export const SUPABASE = {
  url: 'https://bbnvfbjkzjexcfyprkbl.supabase.co',
  publishableKey: 'sb_publishable_LVBYcxg9tXCvag0DVPjumQ_uBoGI451',
  table: 'sensor_readings', schema: 'public'
};
export const DEVICE = {
  name: 'ESP32-01', sensorTypes: ['temperature','humidity'],
  sensors: {
    temperature: {label:'Temperature',unit:'°C',icon:'temp',min:-20,max:60},
    humidity: {label:'Humidity',unit:'%',icon:'humidity',min:0,max:100}
  }
};
export const RUNTIME = {
  onlineThresholdMs:30000,pollIntervalMs:15000,statusTickMs:5000,maxRows:500,
  chartRanges:{'1H':3600000,'24H':86400000,'7D':604800000},
  reconnectBaseMs:2000,reconnectMaxMs:30000
};
export const UPDATE = {
  manifestUrl:'./version.json',checkIntervalMs:300000,
  storageKey:'studentiot4-neural-core-update-state',layoutKey:'studentiot4-neural-core-layout',themeKey:'studentiot4-neural-core-theme'
};
