#!/bin/sh
case "$1" in ''|*[!0123456789abcdef-]*) exit 1;; esac
sleep 80
/usr/bin/lua /etc/owner-control/studio/expiry.lua "$1"
