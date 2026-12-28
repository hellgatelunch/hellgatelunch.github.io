#!/bin/bash
# Tries the iPhone app on one Mac, part after part (.github/workflows/ios-preview.yml):  try.sh "taps-1 today race"
# Starting an iPhone in the simulator keeps a Mac far too busy for minutes, and GitHub has few Macs to give. So one Mac
# does several parts: it starts up once, waits until it's calm, and what goes wrong only because it's slow gets a second go.
# Needs UDID, RUNNER_TEMP and a built app in $RUNNER_TEMP/dd. Leaves everything in preview/<part>/.
BID=com.l33dot.hawkslunch
APP=$(find "$RUNNER_TEMP/dd/Build/Products" -name "HawksLunch.app" -maxdepth 2 | head -1)
ON="-HLNow 2026-12-09-09 -hl-likes-hint YES"
PLAN='{"2026-12-07"=school;"2026-12-08"=home;"2026-12-09"=school;"2026-12-10"=school;"2026-12-11"=home;}'
SITE=""
[ -n "$APP" ] || { echo "The app isn't built."; exit 1; }

load() { sysctl -n vm.loadavg | awk '{print int($2)}'; }
calm() {  # ten minutes at most
  for i in $(seq 1 60); do [ "$(load)" -lt 12 ] && break; sleep 10; done
  echo "calm after $(( (i - 1) * 10 )) s, load $(sysctl -n vm.loadavg)"
}
fresh() {  # the app as if it was never there: no saved school, no permission for notifications
  xcrun simctl terminate "$UDID" "$BID" > /dev/null 2>&1; xcrun simctl uninstall "$UDID" "$BID" > /dev/null 2>&1
  xcrun simctl install "$UDID" "$APP"
}

# A copy of the site on this Mac: it's so busy that a secure connection to the real one can take too long. (The pictures
# do come from the real site.) samples: made-up schools. real: Hellgate's real menus.
site() {
  [ "$SITE" = "$1" ] && return; SITE=$1
  pkill -f tools/try-it.mjs; sleep 1
  if [ "$1" = samples ]; then READY="samples are in"; SAMPLES=2026-12-09 LOG=1 nohup node tools/try-it.mjs > "$RUNNER_TEMP/try-it.log" 2>&1 &
  else READY="app: "; DAY=2026-12-09 PLANNER=empty LOG=1 nohup node tools/try-it.mjs > "$RUNNER_TEMP/try-it.log" 2>&1 & fi
  for i in $(seq 1 60); do grep -q "$READY" "$RUNNER_TEMP/try-it.log" && break; sleep 0.5; done
  curl -sf http://localhost:8791/data/schools.json | head -c 200; echo
}

shot() {  # name, appearance, extra launch args...
  local name=$1 look=$2; shift 2
  xcrun simctl ui "$UDID" appearance "$look"; xcrun simctl terminate "$UDID" "$BID" 2> /dev/null
  xcrun simctl launch "$UDID" "$BID" "$@" > /dev/null; sleep 12
  xcrun simctl io "$UDID" screenshot "$OUT/$name.png" 2> /dev/null
}
film() {  # name, how many pictures, extra launch args...
  local name=$1 n=$2; shift 2; mkdir -p "$OUT/$name"
  xcrun simctl terminate "$UDID" "$BID" 2> /dev/null; xcrun simctl launch "$UDID" "$BID" $ON -hl-plan "$PLAN" "$@" > /dev/null
  for i in $(seq -w 1 "$n"); do xcrun simctl io "$UDID" screenshot "$OUT/$name/$i.png" 2> /dev/null; done
}
pictures() {
  OUT=preview/pictures; mkdir -p "$OUT"; fresh
  # The launch screen, just the page's color: start the app but hold it before its first screen.
  xcrun simctl ui "$UDID" appearance dark
  xcrun simctl launch --wait-for-debugger "$UDID" "$BID" > /dev/null 2>&1 & HOLD=$!
  sleep 15; xcrun simctl io "$UDID" screenshot "$OUT/0-launch.png" 2> /dev/null; kill "$HOLD" 2> /dev/null
  xcrun simctl terminate "$UDID" "$BID" > /dev/null 2>&1 & sleep 5
  # Opening the app: no splash screen, right on the menu.
  film opening-dark 14; xcrun simctl ui "$UDID" appearance light; film opening-light 14
  for look in light dark; do
    shot 1-day-$look $look $ON -hl-plan "$PLAN"
    shot 2-week-$look $look $ON -hl-plan "$PLAN" -HLScreen week
    shot 3-month-$look $look $ON -hl-plan "$PLAN" -HLScreen month
    shot 4-settings-$look $look $ON -hl-plan "$PLAN" -HLScreen settings
  done
  xcrun simctl terminate "$UDID" "$BID" 2> /dev/null
  [ "$(find "$OUT" -name "*.png" | wc -l)" -ge 37 ]
}

# The taps and swipes in tools/ios/uitest, with a picture of each step.
taps() {  # part, tests...
  local part=$1; shift; OUT=preview/$part; mkdir -p "$OUT/steps"; fresh
  local args=(); for t in "$@"; do args+=("-only-testing:HLCheck/HLCheck/$t"); done
  rm -rf "$RUNNER_TEMP/check.xcresult" "$RUNNER_TEMP/pics"
  xcodebuild test-without-building -project tools/ios/uitest/HLCheck.xcodeproj -scheme HLCheck -destination "id=$UDID" "${args[@]}" \
    -derivedDataPath "$RUNNER_TEMP/uidd" -resultBundlePath "$RUNNER_TEMP/check.xcresult" > "$OUT/check.log" 2>&1; local code=$?
  grep -E "error:|HLCheck.swift: (race|launch)|Test Case .*(passed|failed)|Executed" "$OUT/check.log" | sed 's/^.*HLCheck.swift/HLCheck.swift/' | tee "$OUT/check.txt"
  # No test ran at all: that's no pass.
  grep -qE "Executed [1-9]" "$OUT/check.txt" || code=1
  xcrun xcresulttool export attachments --path "$RUNNER_TEMP/check.xcresult" --output-path "$RUNNER_TEMP/pics" > /dev/null 2>&1
  python3 - "$RUNNER_TEMP/pics" "$OUT/steps" <<'PY'
import json, os, shutil, sys
d, to = sys.argv[1:]
for t in json.load(open(os.path.join(d, "manifest.json"))) if os.path.exists(os.path.join(d, "manifest.json")) else []:
    for a in t["attachments"]:
        n = a["suggestedHumanReadableName"].rsplit("_", 2)[0]
        if n.split("-")[0] in ("day", "pick", "glance", "week", "month", "below", "settings", "scroll", "off", "big", "today", "race", "schools", "planner", "home"):
            shutil.copy(os.path.join(d, a["exportedFileName"]), os.path.join(to, n + ".png"))
PY
  [ "$part" = reminder ] && xcrun simctl spawn "$UDID" log show --last 6m --style compact --predicate 'eventMessage CONTAINS "HLRemind"' > "$OUT/reminders.log" 2> /dev/null
  if [ "$code" != 0 ]; then
    xcrun simctl spawn "$UDID" log show --last 6m --style compact --predicate 'process == "HawksLunch" OR eventMessage CONTAINS "com.l33dot.hawkslunch"' 2> /dev/null | tail -20000 > "$OUT/phone.log"
    cp ~/Library/Logs/DiagnosticReports/HawksLunch* "$RUNNER_TEMP/try-it.log" "$OUT/" 2> /dev/null; uptime | tee -a "$OUT/check.txt"
  fi
  return $code
}

one() {
  if [ "$1" = pictures ]; then pictures; return; fi
  # The samples start over every time: these checks change the pretend planner, and leave it that way.
  case "$1" in schools*) SITE=""; site samples;; *) site real;; esac
  xcrun simctl ui "$UDID" appearance "$([ "$1" = schools-2 ] && echo dark || echo light)"
  case "$1" in
    taps-1) taps "$1" test1Day test2Picks test3Glance test4Week test9HomeScreen;;
    taps-2) taps "$1" test0First test5Month test6Below test6Scroll test7DaysOff test8BigText;;
    today) taps "$1" test4Today;;
    reminder) taps "$1" testReminder;;
    race) taps "$1" test9RaceA test9RaceB;;
    swipe) taps "$1" test9FirstSwipe test9BusySwipe;;
    schools) taps "$1" testSchools1Pick testSchools2Hellgate testSchools3Planner;;
    schools-2) taps "$1" testSchools4Sort;;
    *) echo "There is no part called $1."; return 1;;
  esac
}

xcrun simctl bootstatus "$UDID" -b > /dev/null; calm
BAD=""
for part in $1; do
  echo "===== $part"; T=$(date +%s)
  if one "$part"; then SAID="passed"
  else
    # Twice, on purpose: the first try stays in the results, and it says so.
    echo "$part didn't pass. Once more, when the Mac is calm."; rm -rf "preview/$part-first-try"; mv "preview/$part" "preview/$part-first-try" 2> /dev/null; calm
    if one "$part"; then SAID="passed the second time (see $part-first-try)"; else SAID="FAILED twice"; BAD="$BAD $part"; fi
  fi
  echo "$part: $SAID, $(( $(date +%s) - T )) s" | tee -a preview/results.txt
done
cat preview/results.txt >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
[ -z "$BAD" ]
