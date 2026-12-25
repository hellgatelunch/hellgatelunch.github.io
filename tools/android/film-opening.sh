#!/usr/bin/env bash
# Films the app's opening. old = main's website and app, web = this branch's website with main's app, new = both from here. See android-opening.yml.
ADB="$ANDROID_HOME/platform-tools/adb"; PKG=app.netlify.hawkslunch.twa
mkdir -p film; exec > >(tee film/run.txt) 2>&1
"$ADB" root; sleep 3; "$ADB" wait-for-device
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj "/CN=hawkslunch.netlify.app" -addext "subjectAltName=DNS:hawkslunch.netlify.app" -keyout "$RUNNER_TEMP/k.pem" -out "$RUNNER_TEMP/c.pem" 2>/dev/null
# Chrome: skip its welcome screens, take this machine for the live site, and trust the test-signed app as the Play one.
FLAGS='chrome --disable-fre --no-first-run --no-default-browser-check --ignore-certificate-errors --host-resolver-rules="MAP hawkslunch.netlify.app:443 127.0.0.1:8443" --disable-digital-asset-link-verification-for-url="https://hawkslunch.netlify.app"'
"$ADB" shell "echo '$FLAGS' > /data/local/tmp/chrome-command-line; chmod 644 /data/local/tmp/chrome-command-line; cat /data/local/tmp/chrome-command-line"
"$ADB" shell settings put global development_settings_enabled 1
"$ADB" shell cmd uimode night yes
"$ADB" shell settings put system font_scale "${TEXT:-1.0}"
"$ADB" shell settings put system screen_off_timeout 1800000
"$ADB" shell input keyevent 82
"$ADB" install -r "$RUNNER_TEMP/app.apk"
"$ADB" shell pm grant $PKG android.permission.POST_NOTIFICATIONS
film() {  # name
  "$ADB" shell am force-stop $PKG
  "$ADB" shell input keyevent HOME; sleep 2
  echo "{\"why\":\"== $1\"}" >> "film/$V-page.txt"
  "$ADB" shell screenrecord --time-limit 14 --bit-rate 12000000 /sdcard/f.mp4 & sleep 2
  "$ADB" shell am start -W -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n $PKG/.LauncherActivity | grep -E 'Status|TotalTime'
  wait $!; sleep 1
  "$ADB" pull -q /sdcard/f.mp4 "film/$V-$1.mp4"
  "$ADB" exec-out screencap -p > "film/$V-$1-end.png"
}
for V in ${VARIANTS:-old}; do
  D="$RUNNER_TEMP/old/web"; [ "$V" = old ] || D="$PWD/web"
  node tools/android/opening-server.mjs "$D" 8443 "film/$V-page.txt" "$RUNNER_TEMP/k.pem" "$RUNNER_TEMP/c.pem" & S=$!
  sleep 1; "$ADB" reverse tcp:8443 tcp:8443
  "$ADB" shell pm clear com.android.chrome
  "$ADB" logcat -c
  film 0-first
  for n in 1 2; do "$ADB" shell am force-stop com.android.chrome; film "$n-cold"; done
  for n in 3 4 5; do film "$n-warm"; done
  "$ADB" logcat -d | grep -iE 'splash|TWA|preload url|chromium|cr_|hawkslunch' | tail -400 > "film/$V-logcat.txt"
  kill $S
done
ls -la film
