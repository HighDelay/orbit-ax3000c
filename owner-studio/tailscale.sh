#!/bin/sh
# Orbit Tailscale runner. Fixed subcommands only:
#   install    download the version recorded in $S/pinned, verify, (re)start
#   start      run tailscaled under a small supervisor
#   stop       stop the supervisor and tailscaled
#   supervise  internal: keep tailscaled running while $R/wanted exists
#   boot       start when $S/autostart exists
# The binary lives in RAM (/tmp) and is downloaded again after a restart; only
# the login state, the pinned version/checksum and the start-at-boot flag are
# kept in /etc. Nothing here accepts a caller-chosen URL, path or version.
umask 077
set -o pipefail 2>/dev/null
S=/etc/owner-control/tailscale
R=/tmp/orbit-tailscale
SOCK=/var/run/tailscale/tailscaled.sock
BIN=$R/tailscaled
CLI=$R/tailscale
mkdir -p "$S" "$R"

note() { echo "$(date '+%F %T') $*" >> "$R/log"; [ "$(wc -c < "$R/log")" -lt 65536 ] || { tail -n 200 "$R/log" > "$R/log.new"; mv "$R/log.new" "$R/log"; }; }

pinned() {
	VERSION=$(sed -n 's/^VERSION=\([0-9][0-9]*\.[0-9][0-9]*\.[0-9][0-9]*\)$/\1/p' "$S/pinned" 2>/dev/null)
	SHA256=$(sed -n 's/^SHA256=\([0-9a-f]\{64\}\)$/\1/p' "$S/pinned" 2>/dev/null)
	[ -n "$VERSION" ] && [ -n "$SHA256" ]
}

fetch() {
	pinned || { note 'no pinned version'; return 2; }
	[ "$(cat "$R/binary-version" 2>/dev/null)" = "$VERSION" ] && [ -x "$BIN" ] && [ -x "$CLI" ] && return 0
	# The CLI is never running, so drop the old copy first; refuse when the
	# new copies (about 70 MB of RAM) would leave too little memory.
	rm -f "$CLI"
	avail=$(awk '/MemAvailable/{print $2}' /proc/meminfo)
	if [ "${avail:-0}" -lt 100000 ]; then echo "failed" > "$R/progress"; note "not enough memory (${avail} kB available)"; return 1; fi
	rm -rf "$R/new" "$R/dl.fifo" "$R/dl.sum"; mkdir "$R/new"
	echo "downloading $VERSION" > "$R/progress"; note "downloading $VERSION"
	mkfifo "$R/dl.fifo"
	sha256sum < "$R/dl.fifo" > "$R/dl.sum" &
	sum_pid=$!
	# Stream: the archive is hashed while the two programs are unpacked, so
	# the 37 MB archive itself never sits in RAM.
	curl -fsS --connect-timeout 20 --max-time 900 "https://pkgs.tailscale.com/stable/tailscale_${VERSION}_arm.tgz" \
		| tee "$R/dl.fifo" | tar xzf - -C "$R/new" "tailscale_${VERSION}_arm/tailscaled" "tailscale_${VERSION}_arm/tailscale"
	rc=$?
	wait "$sum_pid"
	got=$(cut -d' ' -f1 "$R/dl.sum" 2>/dev/null)
	new="$R/new/tailscale_${VERSION}_arm/tailscaled"; newcli="$R/new/tailscale_${VERSION}_arm/tailscale"
	if [ "$rc" != 0 ] || [ "$got" != "$SHA256" ] || [ ! -s "$new" ] || [ ! -s "$newcli" ]; then
		rm -rf "$R/new" "$R/dl.fifo" "$R/dl.sum"
		echo "failed" > "$R/progress"; note "download failed (rc=$rc, checksum $([ "$got" = "$SHA256" ] && echo ok || echo mismatch))"
		return 1
	fi
	chmod 700 "$new" "$newcli" && mv -f "$new" "$BIN" && mv -f "$newcli" "$CLI"
	echo "$VERSION" > "$R/binary-version"
	rm -rf "$R/new" "$R/dl.fifo" "$R/dl.sum"
	echo "ready" > "$R/progress"; note "installed $VERSION"
}

running() { pid=$(cat "$R/tailscaled.pid" 2>/dev/null) && [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; }

supervise() {
	echo $$ > "$R/supervisor.pid"
	failures=0
	while [ -f "$R/wanted" ]; do
		if ! fetch; then
			failures=$((failures + 1)); [ $failures -lt 6 ] && sleep 30 || sleep 300
			continue
		fi
		mkdir -p /var/run/tailscale "$R/state"
		[ -c /dev/net/tun ] || modprobe tun 2>/dev/null
		note "starting tailscaled $(cat "$R/binary-version")"
		"$BIN" --state="$S/tailscaled.state" --statedir="$R/state" --socket="$SOCK" \
			--port=41641 --tun=tailscale0 --no-logs-no-support >/dev/null 2>&1 &
		echo $! > "$R/tailscaled.pid"
		wait $!
		note "tailscaled exited ($?)"
		rm -f "$R/tailscaled.pid"
		[ -f "$R/wanted" ] && sleep 10
	done
	rm -f "$R/supervisor.pid"
}

supervisor_running() { pid=$(cat "$R/supervisor.pid" 2>/dev/null) && [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; }

start() {
	pinned || { echo 'Install Tailscale first'; exit 2; }
	touch "$R/wanted"
	supervisor_running && return 0
	/bin/sh "$0" supervise </dev/null >/dev/null 2>&1 &
}

stop() {
	rm -f "$R/wanted"
	if supervisor_running; then kill "$(cat "$R/supervisor.pid")" 2>/dev/null; fi
	rm -f "$R/supervisor.pid"
	up=$(cat "$R/up.pid" 2>/dev/null) && [ -n "$up" ] && kill "$up" 2>/dev/null; rm -f "$R/up.pid"
	if running; then
		kill "$(cat "$R/tailscaled.pid")" 2>/dev/null
		i=0; while running && [ $i -lt 10 ]; do sleep 1; i=$((i + 1)); done
		running && kill -9 "$(cat "$R/tailscaled.pid")" 2>/dev/null
	fi
	rm -f "$R/tailscaled.pid"
	# Free the RAM the two programs occupy (about 70 MB). Start downloads the
	# pinned, checksum-verified version again; the login state stays in /etc.
	rm -f "$BIN" "$CLI" "$R/binary-version"; rm -rf "$R/state"
	echo unloaded > "$R/progress"
	note 'stopped and unloaded from memory'
}

case "$1" in
	install)
		# While stopped, only record the version: it is downloaded on start,
		# so nothing sits in RAM unused.
		if [ ! -f "$R/wanted" ]; then
			rm -f "$BIN" "$CLI" "$R/binary-version"
			pinned && echo ready > "$R/progress" && note "installed version set to $VERSION; downloads on start"
			exit 0
		fi
		# Download first; restart only once the new binary is verified, so a
		# failed update leaves the running copy untouched.
		fetch || exit 1
		if [ -f "$R/wanted" ] && running; then kill "$(cat "$R/tailscaled.pid")" 2>/dev/null; fi
		;;
	start) start ;;
	stop) stop ;;
	supervise) supervise ;;
	boot) [ -f "$S/autostart" ] && start ;;
	*) echo "usage: $0 install|start|stop|boot"; exit 2 ;;
esac
exit 0
