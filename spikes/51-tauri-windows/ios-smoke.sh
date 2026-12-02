#!/usr/bin/env bash
set -euo pipefail

device=${MYLLO_IOS_DEVICE:?}
bundle_id=${MYLLO_IOS_BUNDLE_ID:?}
artifact_dir=${RUNNER_TEMP:?}/myllo-ios

xcrun simctl bootstatus "$device" -b
xcrun simctl install "$device" "${MYLLO_IOS_APP:?}"
data_dir=$(xcrun simctl get_app_container "$device" "$bundle_id" data)

run_phase() {
  local phase=$1
  local stderr="$artifact_dir/$phase-errors.log"
  local report="$data_dir/Documents/myllo-smoke-$phase.log"
  : > "$stderr"
  SIMCTL_CHILD_MYLLO_IOS_SMOKE="$phase" xcrun simctl launch \
    --stderr="$stderr" "$device" "$bundle_id"

  for ((attempt=0; attempt<45; attempt++)); do
    if [[ -s "$report" ]]; then
      cp "$report" "$artifact_dir/$phase.log"
      cat "$report"
      if grep -Fq "MYLLO_IOS_SMOKE $phase PASS" "$report"; then
        return 0
      fi
      break
    fi
    sleep 1
  done
  cat "$stderr"
  xcrun simctl io "$device" screenshot "$artifact_dir/$phase-failure.png" || true
  return 1
}

run_phase create
xcrun simctl terminate "$device" "$bundle_id"
run_phase resume
xcrun simctl io "$device" screenshot "$artifact_dir/anteprima-ios.png"
