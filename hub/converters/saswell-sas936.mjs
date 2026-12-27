// Saswell SAS936WCHB-7-DFZ (gulvvarme). Ikke i Zigbee2MQTT ennå. Datapunkt 1, 16 og 50 er målt på termostaten. Resten er fra søstermodellen SAS936RHB-7-Z03.
import * as exposes from 'zigbee-herdsman-converters/lib/exposes';
import * as tuya from 'zigbee-herdsman-converters/lib/tuya';

const e = exposes.presets, ea = exposes.access;
const seen = new Map();
// Alle råverdier termostaten sender, så vi kan kontrollere oversettelsen.
const raw = {
  cluster: 'manuSpecificTuya',
  type: ['commandDataReport', 'commandDataResponse', 'commandActiveStatusReport', 'commandActiveStatusReportAlt'],
  convert: (model, msg) => {
    const all = seen.get(msg.device.ieeeAddr) || {};
    for (const d of msg.data.dpValues || []) all[d.dp] = [...d.data].reduce((a, b) => a * 256 + b, 0);
    seen.set(msg.device.ieeeAddr, all);
    return { raw_dp: JSON.stringify(all) };
  },
};

export default {
  fingerprint: tuya.fingerprint('TS0601', ['_TZE284_frcjnied']),
  model: 'SAS936WCHB-7-DFZ',
  vendor: 'Saswell',
  description: 'Gulvvarmetermostat',
  extend: [tuya.modernExtend.tuyaBase({ dp: true })],
  fromZigbee: [raw],
  exposes: [
    e.climate()
      .withLocalTemperature(ea.STATE)
      .withSetpoint('current_heating_setpoint', 5, 30, 0.5, ea.STATE_SET)
      .withSystemMode(['off', 'heat'], ea.STATE_SET),
    e.binary('heating_demand', ea.STATE, 'ON', 'OFF'),
    e.child_lock(),
    e.text('raw_dp', ea.STATE),
  ],
  meta: {
    tuyaDatapoints: [
      // Målt hos bruker: 1 = av/på, 16 = lufttemperatur, 50 = innstilt temperatur.
      [1, 'system_mode', {
        to: async (v, meta) => { await tuya.sendDataPointBool(meta.device.endpoints[0], 1, v === 'heat', 'dataRequest', 1); },
        from: v => (v === true || v === 1 ? 'heat' : 'off'),
      }],
      [16, 'local_temperature', tuya.valueConverter.divideBy10],
      [50, 'current_heating_setpoint', tuya.valueConverter.divideBy10],
      [3, 'heating_demand', { from: v => ((Array.isArray(v) ? v[v.length - 1] : v) === 1 ? 'ON' : 'OFF') }],
      [40, 'child_lock', tuya.valueConverter.lockUnlock],
    ],
  },
};
