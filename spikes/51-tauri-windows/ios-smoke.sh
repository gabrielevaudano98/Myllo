#!/usr/bin/env bash
set -euo pipefail

device=${MYLLO_IOS_DEVICE:?}
bundle_id=${MYLLO_IOS_BUNDLE_ID:?}
artifact_dir=${RUNNER_TEMP:?}/myllo-ios

xcrun simctl bootstatus "$device" -b
xcrun simctl install "$device" "${MYLLO_IOS_APP:?}"

run_phase() {
  local phase=$1
  local stdout="$artifact_dir/$phase.log"
  local stderr="$artifact_dir/$phase-errors.log"
  : > "$stdout"
  : > "$stderr"
  SIMCTL_CHILD_MYLLO_IOS_SMOKE="$phase" xcrun simctl launch \
    --stdout="$stdout" --stderr="$stderr" "$device" "$bundle_id"

  for ((attempt=0; attempt<45; attempt++)); do
    if grep -Fq "MYLLO_IOS_SMOKE $phase PASS" "$stdout"; then
      cat "$stdout"
      return 0
    fi
    if grep -Fq "MYLLO_IOS_SMOKE $phase FAIL" "$stdout" "$stderr"; then
      break
    fi
    sleep 1
  done
  cat "$stdout" "$stderr"
  xcrun simctl io "$device" screenshot "$artifact_dir/$phase-failure.png" || true
  return 1
}

run_phase create
xcrun simctl terminate "$device" "$bundle_id"
run_phase resume
xcrun simctl io "$device" screenshot "$artifact_dir/anteprima-ios.png"
