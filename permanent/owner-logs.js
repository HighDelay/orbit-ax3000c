({
  name: 'OwnerLogs',
  data: function () { return { text: '', error: '', busy: false }; },
  created: function () { this.refresh(); },
  watch: { '$route.path': function () { this.refresh(); } },
  methods: {
    refresh: async function () {
      if (this.busy) return;
      this.busy = true;
      this.error = '';
      this.text = '';
      try {
        var response = await fetch('/cgi-bin/owner-diagnostics', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sid: sessionStorage.getItem('sid') || '', view: this.$route.path.split('/').pop() }),
          signal: AbortSignal.timeout(10000)
        });
        var text = await response.text();
        if (!response.ok) throw new Error(text.trim() || 'HTTP ' + response.status);
        this.text = text;
      } catch (error) { this.error = error.message; }
      this.busy = false;
    }
  },
  render: function (h) {
    var kind = this.$route.path.split('/').pop();
    var titles = { syslog: 'System log', dmesg: 'Kernel log', processes: 'Processes' };
    var descriptions = { syslog: 'Latest 250 lines from the local log file.', dmesg: 'Latest 200 kernel messages.', processes: 'Current process list.' };
    return h('section', { attrs: { id: 'owner-log-view' }, style: { padding: '12px' } }, [
      h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' } }, [
        h('h2', { style: { margin: '0', fontSize: '24px' } }, titles[kind] || 'Diagnostics'),
        h('el-button', { props: { size: 'small', loading: this.busy }, on: { click: this.refresh } }, ['Refresh'])
      ]),
      h('p', { style: { color: '#64748b', marginBottom: '16px' } }, descriptions[kind] + ' Read-only local diagnostics.'),
      this.error ? h('p', { attrs: { role: 'alert' }, style: { color: '#b91c1c' } }, this.error) : null,
      h('pre', { style: { background: '#172335', color: '#edf4fc', padding: '18px', borderRadius: '6px', overflow: 'auto', maxHeight: '70vh', fontSize: '12px', lineHeight: '1.6', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } }, this.busy ? 'Reading…' : this.text)
    ]);
  }
})
