#!/bin/sh
# Orbit DNS ad blocking for the firmware's dnsmasq 2.80. Fixed subcommands:
#   start      start the daily updater (after the owner enabled blocking)
#   stop       stop the updater and remove the blocklist from dnsmasq
#   update     download the chosen list, build it and load it now
#   rebuild    rebuild from the last download (allowlist or upstream changed)
#   boot       start when blocking is enabled
#   stats-start / stats-reset   query statistics (counts only, in RAM)
# Settings live in /etc/owner-control/adblock/ (list id, upstream id,
# allowlist); the blocklist itself is kept in RAM and rebuilt after a restart.
# A list that stops dnsmasq from answering is removed again (fail open).
umask 077
S=/etc/owner-control/adblock
R=/tmp/orbit-adblock
CONF=/tmp/dnsmasq.d/orbit-adblock.conf
mkdir -p "$S" "$R" /tmp/dnsmasq.d

note() { echo "$(date '+%F %T') $*" >> "$R/log"; [ "$(wc -c < "$R/log")" -lt 32768 ] || { tail -n 100 "$R/log" > "$R/log.new"; mv "$R/log.new" "$R/log"; }; }
state() { printf '%s' "$1" > "$R/state"; }
setting() { sed -n "s/^$1=\([a-z0-9,.-]*\)$/\1/p" "$S/settings" 2>/dev/null; }

source_url() {
	case "$1" in
		hagezi-light) echo "https://raw.githubusercontent.com/hagezi/dns-blocklists/main/dnsmasq/light.txt dnsmasq" ;;
		hagezi-normal) echo "https://raw.githubusercontent.com/hagezi/dns-blocklists/main/dnsmasq/multi.txt dnsmasq" ;;
		hagezi-pro-mini) echo "https://raw.githubusercontent.com/hagezi/dns-blocklists/main/dnsmasq/pro.mini.txt dnsmasq" ;;
		oisd-small) echo "https://small.oisd.nl/dnsmasq2 dnsmasq" ;;
		oisd-big) echo "https://big.oisd.nl/dnsmasq2 dnsmasq" ;;
		adguard-dns) echo "https://adguardteam.github.io/AdGuardSDNSFilter/Filters/filter.txt abp" ;;
		stevenblack) echo "https://raw.githubusercontent.com/StevenBlack/hosts/master/hosts hosts" ;;
		hostsvn) echo "https://raw.githubusercontent.com/bigdargon/hostsVN/master/hosts hosts" ;;
		abpvn) echo "https://raw.githubusercontent.com/abpvn/abpvn/master/filter/abpvn.txt abp" ;;
		peterlowe) echo "https://pgl.yoyo.org/adservers/serverlist.php?hostformat=dnsmasq-server&showintro=0&mimetype=plaintext dnsmasq" ;;
		native-amazon|native-apple|native-huawei|native-lgwebos|native-oppo-realme|native-roku|native-samsung|native-tiktok|native-vivo|native-winoffice|native-xiaomi)
			echo "https://raw.githubusercontent.com/hagezi/dns-blocklists/main/dnsmasq/native.${1#native-}.txt dnsmasq" ;;
		*) return 1 ;;
	esac
}
upstream_servers() {
	case "$1" in
		cloudflare) echo "1.1.1.1 1.0.0.1" ;;
		quad9) echo "9.9.9.9 149.112.112.112" ;;
		*) echo "8.8.8.8 8.8.4.4" ;;
	esac
}

dns_ok() {
	i=0
	while [ $i -lt 20 ]; do
		nslookup example.com 127.0.0.1 >/dev/null 2>&1 && return 0
		sleep 1; i=$((i + 1))
	done
	return 1
}

load() {
	# Install the built file, restart dnsmasq and make sure it still answers.
	# A list finished after the owner turned blocking off is never loaded.
	[ -f "$S/enabled" ] || { rm -f "$R/blocklist.conf"; note 'blocking was turned off; list not loaded'; return 1; }
	mv -f "$R/blocklist.conf" "$CONF"
	/etc/init.d/dnsmasq restart >/dev/null 2>&1
	if dns_ok; then
		state on; date +%s > "$R/updated"; note "loaded $(cat "$R/count") domains"
		return 0
	fi
	rm -f "$CONF"; /etc/init.d/dnsmasq restart >/dev/null 2>&1
	state failed; note 'dnsmasq stopped answering with the list; removed it again'
	return 1
}

build() {
	# Domains: lower-case names with at least one dot and only DNS characters.
	# Options are written first and separately; every domain becomes a
	# local=/name/ line, so no domain can ever be read as an option.
	[ -s "$R/domains" ] || return 1
	list=$(setting list); up=$(setting upstream)
	{
		echo "# Orbit ad blocking ($list), generated $(date -u '+%F %T') UTC"
		echo 'no-resolv'
		for s in $(upstream_servers "$up"); do echo "server=$s"; done
		echo 'cache-size=2000'
		# Query statistics: dnsmasq logs to a RAM file that the stats loop
		# empties every minute after counting it.
		if [ ! -f "$S/nostats" ]; then echo 'log-queries'; echo "log-facility=$R/dns.log"; echo 'log-async=25'; fi
		# Always reachable: list downloads and Tailscale.
		for d in githubusercontent.com tailscale.com tailscale.io; do echo "server=/$d/#"; done
		# The owner's allowlist and the lists' own exceptions.
		cat "$S/allow" "$R/exceptions" 2>/dev/null | grep -E '^[a-z0-9_.-]+\.[a-z0-9_-]+$' | sort -u > "$R/allowed"
		while read -r d; do echo "server=/$d/#"; done < "$R/allowed"
		if [ -s "$R/allowed" ]; then grep -v -x -F -f "$R/allowed" "$R/domains"; else cat "$R/domains"; fi | awk '{ print "local=/" $0 "/" }'
	} > "$R/blocklist.conf"
	grep -c '^local=/' "$R/blocklist.conf" > "$R/count"
	[ "$(cat "$R/count")" -ge 1000 ] || { note "too few domains ($(cat "$R/count"))"; return 1; }
	# Never hand dnsmasq a file it would refuse: that would stop DNS entirely.
	if ! dnsmasq --test -C "$R/blocklist.conf" >"$R/test.out" 2>&1; then
		note "generated list failed dnsmasq's check: $(head -c 200 "$R/test.out")"; return 1
	fi
}

fetch_one() {
	# fetch_one <id>: append the list's valid domains to $R/domains.new.
	src=$(source_url "$1") || { note "unknown list $1"; return 1; }
	url=${src% *} format=${src#* }
	rm -f "$R/raw"
	curl -fsS --connect-timeout 20 --max-time 180 -o "$R/raw" "$url" || { note "download failed: $1"; rm -f "$R/raw"; return 1; }
	if [ "$format" = abp ]; then
		# Adblock Plus lists: only whole-domain rules (||name^, optionally with
		# request-type options) apply to DNS. Site-specific ($domain=), path,
		# exception (@@) and element-hiding rules are left out.
		grep -E '^\|\|[a-z0-9.-]+\^(\$(third-party|3p|script|image|xmlhttprequest|subdocument|popup|all|document|important)(,(third-party|3p|script|image|xmlhttprequest|subdocument|popup|all|document|important))*)?$' "$R/raw" | sed 's/^||//; s/\^.*$//' | tr 'A-Z' 'a-z'
		# Whole-domain exceptions (@@||name^) become allow rules, like the
		# owner's allowlist, so domains the list keeps reachable stay reachable.
		grep -E '^@@\|\|[a-z0-9.-]+\^(\$important)?$' "$R/raw" | sed 's/^@@||//; s/\^.*$//' | tr 'A-Z' 'a-z' >> "$R/exceptions.new"
	elif [ "$format" = dnsmasq ]; then
		# local=/name/, server=/name/ (Peter Lowe) or address=/name/ lines.
		awk -F/ '/^(local|server|address)=\/[^\/]+\/(0\.0\.0\.0|::)?$/ { print tolower($2) }' "$R/raw"
	else
		awk '($1 == "0.0.0.0" || $1 == "127.0.0.1") && NF >= 2 { print tolower($2) }' "$R/raw"
	fi >> "$R/domains.new"
	rm -f "$R/raw"
}

download() {
	list=$(setting list); addons=$(setting addons)
	avail=$(awk '/MemAvailable/{print $2}' /proc/meminfo)
	if [ "${avail:-0}" -lt 50000 ]; then note "not enough memory (${avail} kB)"; return 1; fi
	state updating; note "downloading $list${addons:+ + $addons}"
	: > "$R/domains.new"; : > "$R/exceptions.new"
	fetch_one "$list" || { rm -f "$R/domains.new"; return 1; }
	# Add-ons are optional: one that fails is skipped, not fatal.
	for a in $(echo "$addons" | tr ',' ' '); do fetch_one "$a" || note "skipped add-on $a"; done
	grep -E '^[a-z0-9_]([a-z0-9_-]*[a-z0-9_])?(\.[a-z0-9_]([a-z0-9_-]*[a-z0-9_])?)+$' "$R/domains.new" | grep -v -E '^[0-9.]+$' | sort -u > "$R/domains.sorted"
	rm -f "$R/domains.new"
	n=$(wc -l < "$R/domains.sorted")
	[ "$n" -ge 1000 ] || { note "list looks wrong ($n domains)"; rm -f "$R/domains.sorted"; return 1; }
	mv -f "$R/domains.sorted" "$R/domains"
	grep -E '^[a-z0-9_.-]+\.[a-z0-9_-]+$' "$R/exceptions.new" | sort -u > "$R/exceptions"; rm -f "$R/exceptions.new"
	echo "$list${addons:+,$addons}" > "$R/domains.list"
}

update() {
	if download && build && load; then return 0; fi
	# Keep the previous list loaded if one is; otherwise report the failure.
	[ -f "$CONF" ] && state on || state failed
	return 1
}

rebuild() {
	addons=$(setting addons)
	if [ "$(cat "$R/domains.list" 2>/dev/null)" != "$(setting list)${addons:+,$addons}" ]; then update; return; fi
	build && load
}

running() { pid=$(cat "$R/updater.pid" 2>/dev/null) && [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; }

# Statistics: totals, the last 24 hourly buckets, blocked domains (top 500)
# and per-device query counts (top 100). No per-device browsing history.
ST=$R/stats
stats_running() { pid=$(cat "$R/stats.pid" 2>/dev/null) && [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; }
stats_merge() {
	mkdir -p "$ST"; now=$(date +%s)
	cat "$R/dns.log" > "$R/dns.work" 2>/dev/null; : > "$R/dns.log"
	touch "$ST/totals" "$ST/hours" "$ST/domains" "$ST/clients"
	awk -v now="$now" -v tf="$ST/totals" -v hf="$ST/hours" -v df="$ST/domains" -v cf="$ST/clients" -v dir="$ST" '
	BEGIN {
		hour = int(now / 3600) * 3600
		if ((getline l < tf) > 0) { split(l, a, " "); Q = a[1] + 0; B = a[2] + 0 }
		while ((getline l < hf) > 0) { split(l, a, " "); if (a[1] > now - 86400) { HQ[a[1]] = a[2]; HB[a[1]] = a[3] } }
		while ((getline l < df) > 0) { split(l, a, " "); D[a[1]] = a[2] }
		while ((getline l < cf) > 0) { split(l, a, " "); CQ[a[1]] = a[2]; CB[a[1]] = a[3] }
	}
	function local_name(n) { return n ~ /(^|\.)(lan|local|localhost|arpa|invalid|test|onion|bind)$/ || n !~ /\./ }
	/ query\[[A-Za-z0-9]+\] / {
		n = $0; sub(/.* query\[[A-Za-z0-9]+\] /, "", n); split(n, p, " "); name = tolower(p[1]); ip = p[3]
		if (ip == "127.0.0.1" || ip == "::1" || local_name(name)) next
		Q++; HQ[hour]++; CQ[ip]++; last[name] = ip; next
	}
	/ config .* is NXDOMAIN$/ {
		n = $0; sub(/.* config /, "", n); sub(/ is NXDOMAIN$/, "", n); name = tolower(n)
		if (!(name in last)) next
		ip = last[name]; delete last[name]
		B++; HB[hour]++; CB[ip]++; D[name]++; next
	}
	END {
		print Q + 0, B + 0 > (dir "/totals.new")
		for (h in HQ) print h, HQ[h] + 0, HB[h] + 0 > (dir "/hours.new")
		for (d in D) print d, D[d] > (dir "/domains.all")
		for (c in CQ) print c, CQ[c] + 0, CB[c] + 0 > (dir "/clients.all")
	}' "$R/dns.work"
	rm -f "$R/dns.work"
	mv -f "$ST/totals.new" "$ST/totals"
	sort -n "$ST/hours.new" 2>/dev/null > "$ST/hours"; rm -f "$ST/hours.new"
	# This busybox sort ignores -k, so sort on a leading count and swap back.
	awk '{ print $2, $1 }' "$ST/domains.all" 2>/dev/null | sort -rn | head -n 500 | awk '{ print $2, $1 }' > "$ST/domains"; rm -f "$ST/domains.all"
	awk '{ print $2, $1, $3 }' "$ST/clients.all" 2>/dev/null | sort -rn | head -n 100 | awk '{ print $2, $1, $3 }' > "$ST/clients"; rm -f "$ST/clients.all"
	echo "$now" > "$ST/updated"
}
stats_loop() {
	echo $$ > "$R/stats.pid"
	mkdir -p "$ST"; [ -s "$ST/since" ] || date +%s > "$ST/since"
	while [ -f "$S/enabled" ] && [ ! -f "$S/nostats" ]; do
		sleep 60
		[ -s "$R/dns.log" ] && ( flock 8; stats_merge ) 8>"$R/stats.lock"
	done
	rm -f "$R/stats.pid" "$R/dns.log"
}

period() { case "$(setting interval)" in weekly) echo 604800 ;; manual) echo 0 ;; *) echo 86400 ;; esac; }

updater() {
	# Load the list (it lives in RAM), then refresh it on the owner's schedule:
	# daily, weekly or only when "Update list now" is pressed.
	echo $$ > "$R/updater.pid"
	failures=0
	while [ -f "$S/enabled" ]; do
		p=$(period); last=$(cat "$R/updated" 2>/dev/null); now=$(date +%s)
		if [ -f "$CONF" ] && [ -n "$last" ]; then
			if [ "$p" = 0 ]; then rm -f "$R/next"; break; fi
			due=$((last + p))
			if [ "$now" -lt "$due" ]; then echo "$due" > "$R/next"; sleep $((due - now)); continue; fi
		fi
		if ( flock 9; update ) 9>"$R/lock"; then failures=0
		else failures=$((failures + 1)); [ $failures -lt 6 ] && sleep 60 || sleep 1800; fi
	done
	rm -f "$R/updater.pid"
}

case "$1" in
	start)
		[ -f "$S/enabled" ] || exit 2
		running || /bin/sh "$0" updater </dev/null >/dev/null 2>&1 &
		[ -f "$S/nostats" ] || stats_running || /bin/sh "$0" stats-loop </dev/null >/dev/null 2>&1 &
		;;
	stats-start) [ -f "$S/enabled" ] && [ ! -f "$S/nostats" ] && ! stats_running && /bin/sh "$0" stats-loop </dev/null >/dev/null 2>&1 & ;;
	stats-loop) stats_loop ;;
	stats-reset) ( flock 8; rm -rf "$ST"; mkdir -p "$ST"; date +%s > "$ST/since" ) 8>"$R/stats.lock" ;;
	stop)
		if running; then kill "$(cat "$R/updater.pid")" 2>/dev/null; fi
		if stats_running; then kill "$(cat "$R/stats.pid")" 2>/dev/null; fi
		rm -f "$R/updater.pid" "$R/stats.pid"
		# Wait for an update already in progress; it will not load (see load).
		( flock 9; if [ -f "$CONF" ]; then rm -f "$CONF"; /etc/init.d/dnsmasq restart >/dev/null 2>&1; fi ) 9>"$R/lock"
		rm -f "$R/dns.log"
		state off; note 'stopped'
		;;
	update) ( flock 9; update ) 9>"$R/lock" ;;
	restart)
		# Schedule changed: restart the updater without re-downloading a fresh list.
		if running; then kill "$(cat "$R/updater.pid")" 2>/dev/null; fi
		rm -f "$R/updater.pid" "$R/next"
		[ -f "$S/enabled" ] && /bin/sh "$0" updater </dev/null >/dev/null 2>&1 &
		;;
	rebuild) ( flock 9; rebuild ) 9>"$R/lock" ;;
	updater) updater ;;
	boot) [ -f "$S/enabled" ] && /bin/sh "$0" start ;;
	*) echo "usage: $0 start|stop|update|rebuild|boot"; exit 2 ;;
esac
