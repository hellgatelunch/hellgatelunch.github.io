#!/usr/bin/env bash
# Films the app's opening. old = website and app from before, app = only the app new, web = only the website new, new = both. See android-opening.yml.
ADB="$ANDROID_HOME/platform-tools/adb"; PKG=app.netlify.hawkslunch.twa
mkdir -p film; exec > >(tee film/run.txt) 2>&1
"$ADB" root; sleep 3; "$ADB" wait-for-device
# A test certificate the emulator trusts (Chrome shows its address bar over the app if it doesn't).
T="$RUNNER_TEMP"
openssl req -x509 -newkey rsa:2048 -nodes -days 30 -subj "/CN=Opening film test CA" -addext "basicConstraints=critical,CA:TRUE" -addext "keyUsage=critical,keyCertSign,cRLSign" -keyout "$T/cak.pem" -out "$T/ca.pem" 2>/dev/null
openssl req -newkey rsa:2048 -nodes -subj "/CN=bigskylunch.com" -keyout "$T/k.pem" -out "$T/r.pem" 2>/dev/null
printf 'subjectAltName=DNS:bigskylunch.com,DNS:hawkslunch.netlify.app\nbasicConstraints=CA:FALSE\nkeyUsage=digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\n' > "$T/ext"
openssl x509 -req -in "$T/r.pem" -CA "$T/ca.pem" -CAkey "$T/cak.pem" -CAcreateserial -days 30 -sha256 -extfile "$T/ext" -out "$T/leaf.pem" 2>/dev/null
cat "$T/leaf.pem" "$T/ca.pem" > "$T/c.pem"
H="$(openssl x509 -subject_hash_old -noout -in "$T/ca.pem").0"; D=/data/misc/user/0/cacerts-added
"$ADB" shell mkdir -p $D; "$ADB" push "$T/ca.pem" $D/$H > /dev/null
"$ADB" shell "chown -R system:system $D; chmod 755 $D; chmod 644 $D/$H; restorecon -R $D; ls -laZ $D"
# Chrome: skip its welcome screens, take this machine for the live site, and trust the test-signed app as the Play one.
FLAGS='chrome --disable-fre --no-first-run --no-default-browser-check --remote-allow-origins=* --ignore-certificate-errors --host-resolver-rules="MAP bigskylunch.com:443 127.0.0.1:8443, MAP hawkslunch.netlify.app:443 127.0.0.1:8443" --disable-digital-asset-link-verification-for-url="https://bigskylunch.com"'   # this one takes a single address
# real: nothing is pretended. The signed app, the real website, and Chrome checks for itself that they belong together.
[ "$VARIANTS" = real ] && FLAGS='chrome --disable-fre --no-first-run --no-default-browser-check'
# update-real: the same, and the test may talk to Chrome.
[ "$VARIANTS" = update-real ] && FLAGS='chrome --disable-fre --no-first-run --no-default-browser-check --remote-allow-origins=*'
# desktop: only the website new, on a phone whose Chrome has "Desktop site" on. The app must still be full size.
[ "$VARIANTS" = desktop ] && FLAGS="$FLAGS --request-desktop-sites"
"$ADB" shell "echo '$FLAGS' > /data/local/tmp/chrome-command-line; chmod 644 /data/local/tmp/chrome-command-line; cat /data/local/tmp/chrome-command-line"
"$ADB" shell settings put global development_settings_enabled 1
"$ADB" shell cmd uimode night yes
"$ADB" shell dumpsys package com.android.chrome | grep -m2 -E 'versionName|targetSdk'; "$ADB" shell getprop ro.build.version.release
"$ADB" shell settings put system font_scale "${TEXT:-1.0}"
if [ "$BARS" = buttons ]; then
  "$ADB" shell cmd overlay enable-exclusive --category com.android.internal.systemui.navbar.threebutton
  # The camera bar sometimes doesn't take the first time.
  for i in 1 2 3 4 5; do
    "$ADB" shell cmd overlay enable-exclusive --category com.android.internal.display.cutout.emulation.tall; sleep 4
    "$ADB" shell dumpsys window | grep -q 'type=displayCutout' && break
    "$ADB" shell cmd overlay disable com.android.internal.display.cutout.emulation.tall; sleep 2
  done
fi
"$ADB" shell cmd overlay list | grep -E 'navbar|cutout'
"$ADB" shell dumpsys window | grep -m6 -E 'InsetsSource.*(statusBars|navigationBars|displayCutout)'
"$ADB" shell settings put system screen_off_timeout 1800000
"$ADB" shell input keyevent 82
if [ "$VARIANTS" = update ] || [ "$VARIANTS" = update-real ]; then # from 1.0.41 to the app without Chrome
  SRV=""
  if [ "$VARIANTS" = update ]; then
  node tools/android/opening-server.mjs "$RUNNER_TEMP/old/web" 8443 film/update-page.txt "$RUNNER_TEMP/k.pem" "$RUNNER_TEMP/c.pem" & SRV=$!
  sleep 1; "$ADB" reverse tcp:8443 tcp:8443
  fi
  node --experimental-websocket tools/android/update-test.mjs; [ -n "$SRV" ] && kill $SRV; rm -f film/update-page.txt
  "$ADB" logcat -d | grep -E 'AndroidRuntime|cr_(Notif|Install|Origin|Trusted|TWA|Custom|Digital|Perm)|TWA|TrustedWeb|hawkslunch.twa|START u0' | grep -vE 'AppsFilter|AssetManager|CarrierSvc|Satellite|AiAi|Wifi' | tail -3000 > film/update-logcat.txt
  ls film; exit 0
fi
"$ADB" install -r "$RUNNER_TEMP/app.apk"
if [ "$VARIANTS" = own ]; then # the app without Chrome
  node --experimental-websocket tools/android/app-test.mjs
  "$ADB" logcat -d | grep -E 'AndroidRuntime|chromium|hawkslunch|cr_' | tail -300 > film/own-logcat.txt
  ls film; exit 0
fi
"$ADB" shell pm grant $PKG android.permission.POST_NOTIFICATIONS
film() {  # name
  "$ADB" shell am force-stop $PKG
  "$ADB" shell input keyevent HOME; sleep 2
  echo "{\"why\":\"== $1\"}" >> "film/$V-page.txt"
  "$ADB" shell screenrecord --time-limit ${S:-16} --bit-rate 12000000 /sdcard/f.mp4 & sleep 2
  "$ADB" shell am start -W -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n $PKG/.LauncherActivity | grep -E 'Status|TotalTime'
  wait $!; sleep 1
  "$ADB" pull -q /sdcard/f.mp4 "film/$V-$1.mp4"
  "$ADB" exec-out screencap -p > "film/$V-$1-end.png"
}
if [ "$VARIANTS" = real ]; then
  V=real
  look() { sleep 14; "$ADB" exec-out screencap -p > "film/real-$1.png"; "$ADB" shell dumpsys activity activities | grep -m1 -E 'topResumedActivity|mResumedActivity'; }
  "$ADB" shell pm clear com.android.chrome; "$ADB" logcat -c
  "$ADB" shell am start -W -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n $PKG/.LauncherActivity | grep Status; look 1-first
  "$ADB" shell am force-stop $PKG; "$ADB" shell am force-stop com.android.chrome
  "$ADB" shell am start -W -n $PKG/.LauncherActivity | grep Status; look 2-again
  "$ADB" shell am force-stop $PKG
  "$ADB" shell am start -W -a android.intent.action.VIEW -d "https://hawkslunch.netlify.app/?school=hellgate" -n $PKG/.LauncherActivity | grep Status; look 3-old-link
  "$ADB" shell pm get-app-links $PKG
  "$ADB" logcat -d | grep -iE 'OriginVerif|digital|assetlinks|bigskylunch' | tail -60 > film/real-logcat.txt
  ls -la film; exit 0
fi
for V in ${VARIANTS:-old}; do
  D="$RUNNER_TEMP/old/web"; case "$V" in web|new|desktop) D="$PWD/web";; esac
  node tools/android/opening-server.mjs "$D" 8443 "film/$V-page.txt" "$RUNNER_TEMP/k.pem" "$RUNNER_TEMP/c.pem" & SRV=$!
  sleep 1; "$ADB" reverse tcp:8443 tcp:8443
  "$ADB" shell pm clear com.android.chrome
  "$ADB" logcat -c
  film 0-first
  for n in 1 2; do "$ADB" shell am force-stop com.android.chrome; film "$n-cold"; done
  # Chrome already running, the app closed with Back. With the phone's own opening animation slowed down, the app asks
  # Chrome to load the page before it's on the screen, as it does on a fast phone.
  shut() { for i in 1 2 3; do "$ADB" shell input keyevent BACK; sleep .4; done; }
  export S=11
  shut; film 3-warm
  "$ADB" shell settings put global transition_animation_scale 5; "$ADB" shell settings put global window_animation_scale 5; "$ADB" shell settings put global animator_duration_scale 1
  shut; film 4-early; shut; film 5-early
  "$ADB" shell settings put global transition_animation_scale 1; "$ADB" shell settings put global window_animation_scale 1
  "$ADB" logcat -d | grep -iE 'splash|TWA|preload|mayLaunch|OriginVerif|hawkslunch|bigskylunch' | tail -400 > "film/$V-logcat.txt"
  kill $SRV
done
ls -la film
