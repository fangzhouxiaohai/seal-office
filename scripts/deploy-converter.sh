# 由 deploy-backend.cjs 在同一个部署事务中加载。
BASE=/opt/seal-office-converter
NEXT="$BASE/next-$ID"
PREVIOUS="$BASE/previous-$ID"
UNIT=/etc/systemd/system/seal-office-converter.service
WORKER=seal-office-converter
LIVE="$BASE/builtin"
MONITOR=/etc/systemd/system/seal-converter-monitor.service
switching=0

prepare_converter() {
  test "$(readlink -f "$BASE")" = /opt/seal-office-converter
  test ! -L "$LIVE"
  test ! -e "$PREVIOUS"
  test ! -e "$NEXT"
  systemctl is-active --quiet "$WORKER"
  if [ -f "$MONITOR" ]; then cp -a "$MONITOR" "$REMOTE/previous-monitor.service"; fi
  cp -a "$UNIT" "$REMOTE/previous-worker.service"
  # 只使用已校验的纯净 Debian 与 Node，隔离目录不继承上一版组件。
  local rootfs node
  rootfs="$BASE/downloads/7fd1ebe418b5079d4aa36f416af9b143d127bc75b0155d71cb5fd559b5e04d39.tar.gz"
  node="$BASE/downloads/node-v22.23.3-linux-x64.tar.xz"
  printf '%s  %s\n' 7fd1ebe418b5079d4aa36f416af9b143d127bc75b0155d71cb5fd559b5e04d39 "$rootfs" df450af89261115ef9f9e3830c3eeb2cc9213b63c720b1af623cb5dcbe2e02de "$node" | sha256sum -c -
  mkdir "$NEXT"
  tar -xzf "$rootfs" -C "$NEXT"
  mkdir -p "$NEXT/usr/local/node" "$NEXT/dev" "$NEXT/proc"
  tar -xJf "$node" --strip-components=1 -C "$NEXT/usr/local/node"
  chmod 1777 "$NEXT/tmp"
  local entry
  for entry in null:3 zero:5 random:8 urandom:9; do
    test -e "$NEXT/dev/${entry%:*}" || mknod -m 666 "$NEXT/dev/${entry%:*}" c 1 "${entry#*:}"
  done
  install -d -m 755 -o nobody "$NEXT/run/seal-monitor"
  cp -a app "$NEXT/app"
  chown -R root:root "$NEXT/app"
  chmod -R u=rwX,go=rX "$NEXT/app"
  # 用服务身份、随机回环端口与合成文档实测完整候选包。
  local account="$(id -u seal-converter):$(id -g seal-converter)"
  chroot --userspec="$account" "$NEXT" /usr/local/node/bin/node /app/converter/test.cjs
  nice -n 15 chroot --userspec="$account" "$NEXT" /usr/local/node/bin/node /app/converter/stress.cjs --smoke
}

switch_converter() {
  converter_control idle
  switching=1
  systemctl stop "$WORKER"
  if [ -d "$LIVE" ]; then mv "$LIVE" "$PREVIOUS"; fi
  mv "$NEXT" "$LIVE"
  install -m 644 app/converter/deploy/seal-converter-monitor.service "$MONITOR"
  install -m 644 app/converter/deploy/seal-office-converter.service "$UNIT"
  systemctl daemon-reload
  systemctl start "$WORKER"
  converter_control sync
}

verify_converter() {
  systemctl is-active --quiet "$WORKER"
  systemctl is-active --quiet seal-converter-monitor
  converter_control test
}

rollback_converter() {
  if [ "$switching" = 1 ]; then
    systemctl stop "$WORKER" || return 1
    if [ ! -d "$NEXT" ] && [ -d "$LIVE" ]; then
      mv "$LIVE" "$BASE/failed-$ID" || return 1
    fi
    if [ -d "$PREVIOUS" ]; then
      mv "$PREVIOUS" "$LIVE" || return 1
    fi
    if [ -f "$REMOTE/previous-monitor.service" ]; then
      cp -a "$REMOTE/previous-monitor.service" "$MONITOR" || return 1
    else
      rm -f "$MONITOR" || return 1
    fi
    cp -a "$REMOTE/previous-worker.service" "$UNIT" || return 1
    systemctl daemon-reload || return 1
    systemctl start "$WORKER" || return 1
    converter_control restore || return 1
  fi
}
