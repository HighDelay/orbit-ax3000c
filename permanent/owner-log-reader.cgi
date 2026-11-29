#!/bin/sh
# Read-only, bounded diagnostics. Installed by the owner-control startup hook.
set -e
deny() {
    printf 'Status: %s\r\nContent-Type: text/plain; charset=utf-8\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\n\r\n%s\n' "$1" "$2"
    exit 0
}
[ "${REQUEST_METHOD:-}" = POST ] || deny '405 Method Not Allowed' 'POST required'
case "${CONTENT_LENGTH:-}" in ''|*[!0-9]*) deny '400 Bad Request' 'Invalid request length';; esac
[ "$CONTENT_LENGTH" -gt 0 ] && [ "$CONTENT_LENGTH" -le 256 ] || deny '413 Content Too Large' 'Invalid request length'
body=$(dd bs=1 count="$CONTENT_LENGTH" 2>/dev/null)
sid=$(jsonfilter -s "$body" -e '@.sid' 2>/dev/null) || deny '400 Bad Request' 'Invalid JSON'
view=$(jsonfilter -s "$body" -e '@.view' 2>/dev/null) || deny '400 Bad Request' 'Invalid JSON'
[ "${#sid}" -eq 32 ] || deny '403 Forbidden' 'Admin login required'
case "$sid" in *[!0123456789abcdef]*) deny '403 Forbidden' 'Admin login required';; esac
case "$view" in syslog|dmesg|processes) ;; *) deny '400 Bad Request' 'Unknown diagnostic';; esac
username=$(ubus call session get "{\"ubus_rpc_session\":\"$sid\",\"keys\":[\"username\"]}" 2>/dev/null | jsonfilter -e '@.values.username' 2>/dev/null) || deny '403 Forbidden' 'Admin login required'
[ "$username" = admin ] || deny '403 Forbidden' 'Admin login required'
access=$(ubus call session access "{\"ubus_rpc_session\":\"$sid\",\"scope\":\"ubus\",\"object\":\"data_repo.device_info.temperature\",\"function\":\"getSensorStatus\"}" 2>/dev/null | jsonfilter -e '@.access' 2>/dev/null) || deny '403 Forbidden' 'Diagnostic access required'
[ "$access" = true ] || deny '403 Forbidden' 'Diagnostic access required'
printf 'Content-Type: text/plain; charset=utf-8\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\n\r\n'
case "$view" in
    # The vendor rpcd logs login attempts with the password and stored hash.
    syslog) { tail -n 250 /var/log/messages 2>/dev/null || printf 'Local log file is unavailable.\n'; } | sed -E 's/(password|ptrname)=[^,[:space:]]*/\1=<redacted>/g';;
    dmesg) dmesg | tail -n 200;;
    processes) ps w;;
esac
