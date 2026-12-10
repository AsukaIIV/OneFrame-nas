#!/bin/sh
set -eu
CMD_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
PACKAGE_ROOT=$(CDPATH= cd -- "${CMD_DIR}/.." && pwd)
APP_DEST=${TRIM_APPDEST:-"${PACKAGE_ROOT}/target"}
PKG_VAR=${TRIM_PKGVAR:-"${PACKAGE_ROOT}/var"}
PORT=${TRIM_SERVICE_PORT:-17310}
LOG_FILE="${PKG_VAR}/info.log"
PID_FILE="${PKG_VAR}/app.pid"
SERVER="${APP_DEST}/server.py"
PY=${ONEFRAME_PYTHON:-/usr/bin/python3}

mkdir -p "$PKG_VAR"
log_msg() { echo "$(date '+%Y-%m-%d %H:%M:%S') - $1" >> "$LOG_FILE"; }
is_running() { [ -f "$PID_FILE" ] && kill -0 "$(cat "$PID_FILE" 2>/dev/null)" 2>/dev/null; }
