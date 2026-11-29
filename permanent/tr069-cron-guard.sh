#!/bin/sh
# This is a provisioning-only UPnP helper, not the local mesh service.
[ "$(uci -q get easycwmp.@local[0].enable)" = 1 ] || exit 0
exec /bin/sh /rom/lib/functions/aei_getExt_crInfo "$@"
