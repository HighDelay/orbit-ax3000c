({
  name: 'OwnerDiagnostics',
  data: function () {
    return { result: {}, errors: {}, busy: false, refreshed: '', timer: null, sensorName: 'tsens_tz_sensor2' };
  },
  created: function () {
    this.refresh();
    this.timer = window.setInterval(this.refresh, 15000);
  },
  beforeDestroy: function () { window.clearInterval(this.timer); },
  methods: {
    refresh: async function () {
      if (this.busy) return;
      this.busy = true;
      var tasks = {
        info: ['system', 'info', {}],
        board: ['system', 'board', {}],
        sensors: ['data_repo.device_info.temperature', 'getSensorStatus', {}],
        temperatureHistory: ['data_repo.device_info.temperature', 'getTemperatureHistory', { name: this.sensorName, limit: 60 }],
        radios: ['network.wireless', 'status', {}],
        bridge: ['network.device', 'status', { name: 'br-lan' }],
        eth0: ['network.device', 'status', { name: 'eth0' }],
        eth1: ['network.device', 'status', { name: 'eth1' }],
        clients24: ['iwinfo', 'assoclist', { device: 'ath0' }],
        clients5: ['iwinfo', 'assoclist', { device: 'ath1' }],
        services: ['service', 'list', {}],
        startup: ['oui.system', 'init_list', {}],
        reboots: ['reboot', 'history', {}],
        upgrades: ['firmware', 'history', {}]
      };
      var that = this;
      await Promise.all(Object.keys(tasks).map(async function (key) {
        try {
          var task = tasks[key];
          var response = await fetch('/ubus', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'call', params: [sessionStorage.getItem('sid') || '00000000000000000000000000000000', task[0], task[1], task[2]] }),
            signal: AbortSignal.timeout(10000)
          });
          var value = await response.json();
          if (!value.result || value.result[0] !== 0) throw new Error(value.error ? value.error.message : 'API status ' + (value.result || ['unknown'])[0]);
          that.$set(that.result, key, value.result[1] || {});
          that.$delete(that.errors, key);
        } catch (error) {
          that.$set(that.errors, key, error.message);
        }
      }));
      this.refreshed = new Date().toLocaleTimeString();
      this.busy = false;
    },
    bytes: function (value) {
      if (typeof value !== 'number') return '—';
      if (value >= 1073741824) return (value / 1073741824).toFixed(2) + ' GiB';
      if (value >= 1048576) return (value / 1048576).toFixed(1) + ' MiB';
      return (value / 1024).toFixed(1) + ' KiB';
    },
    duration: function (value) {
      if (typeof value !== 'number') return '—';
      return Math.floor(value / 86400) + 'd ' + Math.floor(value / 3600) % 24 + 'h ' + Math.floor(value / 60) % 60 + 'm';
    },
    temperature: function (value) {
      return typeof value === 'number' && value >= -40 && value <= 150 ? value + ' °C' : 'Invalid reading';
    },
    time: function (value) {
      if (!value || value.indexOf('0001-') === 0) return '—';
      if (/Z$|[+-]\d\d:\d\d$/.test(value)) return new Date(value).toLocaleString();
      return value.replace('T', ' ');
    }
  },
  render: function (h) {
    var that = this;
    var result = this.result;
    var info = result.info || {};
    var board = result.board || {};
    var memory = info.memory || {};
    var services = result.services || {};
    var startup = (result.startup || {}).initscripts || [];
    var cell = { padding: '10px 12px', textAlign: 'left', borderBottom: '1px solid #e7ebef', verticalAlign: 'top' };
    function table(headers, rows) {
      return h('div', { style: { overflowX: 'auto' } }, [h('table', { style: { width: '100%', borderCollapse: 'collapse', fontSize: '14px' } }, [
        h('thead', [h('tr', headers.map(function (text) { return h('th', { style: Object.assign({}, cell, { background: '#f4f7fa', color: '#475569' }) }, text); }))]),
        h('tbody', rows.map(function (row) { return h('tr', row.map(function (text) { return h('td', { style: cell }, String(text == null ? '—' : text)); })); }))
      ])]);
    }
    function section(title, content, note) {
      return h('section', { style: { marginBottom: '24px', border: '1px solid #e4e9ef', borderRadius: '8px', padding: '18px', background: '#fff' } }, [
        h('h3', { style: { margin: '0 0 14px', fontSize: '18px', color: '#26364a' } }, title),
        content,
        note ? h('p', { style: { color: '#64748b', fontSize: '13px', margin: '12px 0 0', lineHeight: '1.6' } }, note) : null
      ]);
    }
    function state(name) {
      if (!result.services) return 'Loading…';
      var instances = (services[name] || {}).instances || {};
      return Object.keys(instances).some(function (key) { return instances[key].running; }) ? 'Running' : 'Stopped';
    }
    var validSensors = ((result.sensors || {}).status || []).filter(function (sensor) { return typeof sensor.value === 'number' && sensor.value >= -40 && sensor.value <= 150; });
    var invalidSensors = ((result.sensors || {}).status || []).filter(function (sensor) { return !(typeof sensor.value === 'number' && sensor.value >= -40 && sensor.value <= 150); });
    var memoryUsed = memory.total && typeof memory.available === 'number' ? ((memory.total - memory.available) / memory.total * 100).toFixed(0) + '%' : '—';
    var management = [
      ['easycwmpd', 'ISP provisioning / firmware updates (TR-069)'],
      ['fpt_agent', 'FPT cloud command agent'],
      ['bulkdatad', 'TR-069 statistics reporting'],
      ['remotegui', 'Remote support web controller'],
      ['obuspa', 'USP management agent'],
      ['rtty', 'Remote terminal client'],
      ['dropbear', 'SSH server / provider key access']
    ];
    var rebootRecords = (result.reboots || {}).records || [];
    var upgradeRecords = (result.upgrades || {}).records || [];
    var samples = ((result.temperatureHistory || {}).history || []).filter(function (sample) { return sample.name === that.sensorName && sample.temperature >= -40 && sample.temperature <= 150; }).slice().sort(function (a, b) { return a.timestamp - b.timestamp; });
    var historyNodes = [h('label', { style: { display: 'block', marginBottom: '12px' } }, [
      h('span', { style: { marginRight: '12px' } }, 'Temperature history'),
      h('select', { attrs: { 'aria-label': 'Temperature history sensor' }, domProps: { value: this.sensorName }, style: { padding: '7px', border: '1px solid #cbd5e1', borderRadius: '4px' }, on: { change: function (event) { that.sensorName = event.target.value; that.refresh(); } } }, validSensors.map(function (sensor) { return h('option', { domProps: { value: sensor.name } }, sensor.description || sensor.name); }))
    ])];
    if (samples.length > 1) {
      var minimum = Math.min.apply(null, samples.map(function (sample) { return sample.temperature; })) - 2;
      var maximum = Math.max.apply(null, samples.map(function (sample) { return sample.temperature; })) + 2;
      var start = samples[0].timestamp;
      var end = samples[samples.length - 1].timestamp;
      var points = samples.map(function (sample) { return (45 + (sample.timestamp - start) / Math.max(1, end - start) * 800).toFixed(1) + ',' + (150 - (sample.temperature - minimum) / (maximum - minimum) * 125).toFixed(1); }).join(' ');
      historyNodes.push(h('svg', { attrs: { viewBox: '0 0 890 190', role: 'img', 'aria-label': 'Recent temperature history in degrees Celsius' }, style: { display: 'block', width: '100%', height: 'auto', maxHeight: '220px', marginBottom: '14px' } }, [
        h('line', { attrs: { x1: 45, y1: 25, x2: 845, y2: 25, stroke: '#e2e8f0' } }),
        h('line', { attrs: { x1: 45, y1: 150, x2: 845, y2: 150, stroke: '#cbd5e1' } }),
        h('text', { attrs: { x: 0, y: 29, fill: '#64748b', 'font-size': 12 } }, maximum + ' °C'),
        h('text', { attrs: { x: 0, y: 154, fill: '#64748b', 'font-size': 12 } }, minimum + ' °C'),
        h('polyline', { attrs: { points: points, fill: 'none', stroke: '#177caf', 'stroke-width': 2.5 } }),
        h('text', { attrs: { x: 45, y: 177, fill: '#64748b', 'font-size': 12 } }, new Date(start * 1000).toLocaleTimeString()),
        h('text', { attrs: { x: 845, y: 177, fill: '#64748b', 'font-size': 12, 'text-anchor': 'end' } }, new Date(end * 1000).toLocaleTimeString())
      ]));
    }
    var panels = [
      h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap', marginBottom: '16px' } }, [
        h('div', [h('h2', { style: { margin: '0 0 6px', fontSize: '24px' } }, 'Router diagnostics'), h('span', { style: { color: '#64748b', fontSize: '13px' } }, this.refreshed ? 'Updated ' + this.refreshed + ' · refreshes every 15 seconds' : 'Reading device status…')]),
        h('el-button', { props: { size: 'small', loading: this.busy }, on: { click: this.refresh } }, ['Refresh'])
      ]),
      h('div', { style: { padding: '14px 18px', marginBottom: '22px', border: '1px solid #a5d8f3', borderRadius: '8px', background: '#edf8ff', lineHeight: '1.7' } }, [
        h('strong', 'Owner control enabled. '),
        'ISP provisioning and remote support are disabled at startup. These settings and diagnostics survive a restart. Check the live service states below.'
      ]),
      section('System', table(['Item', 'Value'], [
        ['Model', board.model_name || board.model || board.board_name],
        ['Firmware', 'FPT ' + ((board.release || {}).revision || (board.release || {}).version || '—')],
        ['Uptime', this.duration(info.uptime)],
        ['Memory in use', memoryUsed],
        ['Memory available / total', this.bytes(memory.available) + ' / ' + this.bytes(memory.total)],
        ['CPU load average (1 / 5 / 15 min)', (info.load || []).map(function (value) { return (value / 65536).toFixed(2); }).join(' / ')],
        ['Last boot classification', [info.rebootReason, info.rebootSubReason].filter(Boolean).join(' / ')]
      ])),
      section('Temperature', h('div', historyNodes.concat([table(['Sensor', 'Current', 'Minimum', 'Maximum', 'Last device sample'], validSensors.map(function (sensor) {
        var names = { UBI32: 'Network processor (UBI32)', A53SS: 'CPU (A53SS)', TOP: 'SoC (TOP)', GEPHY: 'Ethernet PHY', wifi0: '2.4 GHz radio', wifi1: '5 GHz radio' };
        return [names[sensor.description] || sensor.description || sensor.name, that.temperature(sensor.value), that.temperature(sensor.minValue), that.temperature(sensor.maxValue), that.time(sensor.lastUpdate)];
      }))])), 'These are chip temperatures. The chart shows up to 60 recorded samples. The device samples about once a minute; minimum and maximum values are device-reported.' + (invalidSensors.length ? ' Ignored invalid sensor: ' + invalidSensors.map(function (sensor) { return sensor.name; }).join(', ') + '.' : '')),
      section('Ethernet', table(['Port', 'Link', 'Received', 'Sent', 'RX / TX errors'], ['eth0', 'eth1'].map(function (name) {
        var port = result[name] || {};
        var statistics = port.statistics || {};
        return [name, port.carrier ? 'Connected' : 'No link', that.bytes(statistics.rx_bytes), that.bytes(statistics.tx_bytes), (statistics.rx_errors || 0) + ' / ' + (statistics.tx_errors || 0)];
      })), 'LAN bridge: ' + ((result.bridge || {}).up ? 'up' : 'unavailable') + '. Counters are reported by the device.'),
      section('Wi-Fi', table(['Radio', 'State', 'Channel', 'Width', 'Clients'], ['wifi0', 'wifi1'].map(function (name, index) {
        var radio = (result.radios || {})[name] || {};
        var config = radio.config || {};
        var clients = result[index ? 'clients5' : 'clients24'];
        return [index ? '5 GHz' : '2.4 GHz', radio.up ? 'Up' : 'Down', config.channel === 'auto' ? 'Automatic' : config.channel, config.htmode || '—', clients ? (clients.results || []).length : '—'];
      }))),
      section('ISP and remote management', table(['Service', 'Now', 'Startup'], management.map(function (item) {
        var entry = startup.find(function (value) { return value.name === item[0]; });
        return [item[1], state(item[0]), entry && entry.enabled ? 'Enabled' : 'Disabled'];
      })), 'Management services are disabled in the saved configuration. Firmware updates can be installed manually by the owner.'),
      section('Restart history', table(['Device-recorded time', 'Reason'], rebootRecords.slice(0, 20).map(function (record) {
        return [that.time(record.Time || record.time || record.timestamp), record.RebootReason || record.Reason || record.reason || record.rebootReason || '—'];
      })), 'History comes from the device. Older records may have unsynchronized timestamps. DGASP is its power-loss classification.'),
      section('Firmware history', table(['Device-recorded time', 'Previous', 'Installed', 'Status'], upgradeRecords.slice(0, 12).map(function (record) {
        return [that.time(record.Time), record.preversion, record.version, record.status];
      }))),
      section('More diagnostics', h('div', { style: { display: 'flex', gap: '10px', flexWrap: 'wrap' } }, [
        ['System log', '/status/syslog'], ['Kernel log', '/status/dmesg'], ['Processes', '/status/processes']
      ].map(function (item) { return h('el-button', { props: { size: 'small' }, on: { click: function () { that.$router.push(item[1]); } } }, [item[0]]); })))
    ];
    if (Object.keys(this.errors).length) panels.splice(2, 0, h('div', { attrs: { role: 'alert' }, style: { padding: '12px', marginBottom: '20px', background: '#fff3e5', lineHeight: '1.6' } }, Object.keys(this.errors).map(function (key) { return h('div', key + ': ' + that.errors[key]); })));
    return h('div', { attrs: { id: 'owner-diagnostics' }, style: { padding: '8px', maxWidth: '1200px', color: '#26364a' } }, panels);
  }
})
