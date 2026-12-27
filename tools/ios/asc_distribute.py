"""After an upload: waits until Apple has processed build BUILD_NUMBER, then hands it to everyone already invited,
so TestFlight keeps working for them without anyone touching App Store Connect:
  - adds it to every tester group (external ones; internal ones that don't get all builds anyway),
  - gives it to the individual testers of the previous build (people invited one by one, not through a group),
  - fills in "What to Test" and submits it for Beta App Review (needed for external testers; usually quick after the first).
Run by the distribute job in .github/workflows/ios-testflight.yml. Prints no secrets and no tester emails."""
import os, sys, time
import asc
from asc import ApiError

NUM = os.environ["BUILD_NUMBER"]
WHATS_NEW = os.environ.get("WHATS_NEW") or "New Big Sky Lunch build: check today's menu, the week, favorites, School/Home, the evening reminder and the widgets."
summary = []


def say(line):
    print(line)
    summary.append("- " + line)


a = asc.app()
app_id = a["id"]

# 1. wait for processing (up to 45 minutes)
build = None
for i in range(90):
    found = asc.get(f"/v1/builds?filter[app]={app_id}&filter[version]={NUM}&limit=1")["data"]
    if found:
        build = found[0]
        state = build["attributes"]["processingState"]
        if state == "VALID":
            break
        if state in ("FAILED", "INVALID"):
            sys.exit(f"Apple rejected build {NUM} while processing ({state}). Check the account email for the reason.")
    time.sleep(30)
else:
    sys.exit(f"Build {NUM} still isn't processed after 45 minutes. It may finish later: run the workflow's distribute step again.")
bid = build["id"]
say(f"Build {NUM} is processed.")

# 1b. "Processed" isn't quite ready: for a few minutes more, Apple refuses to hand the build out (404 or 422).
# It's ready once its TestFlight state shows up (up to 20 minutes).
for i in range(40):
    try:
        state = (asc.get(f"/v1/builds/{bid}/buildBetaDetail").get("data") or {}).get("attributes", {}).get("internalBuildState")
    except ApiError:
        state = None
    if state not in (None, "PROCESSING"):
        break
    time.sleep(30)
else:
    say("Apple is still preparing it for TestFlight; trying to hand it out anyway.")

# 2. What to Test (en-US)
locs = asc.get(f"/v1/builds/{bid}/betaBuildLocalizations").get("data", [])
loc = next((l for l in locs if l["attributes"].get("locale") == "en-US"), None)
if loc:
    asc.call("PATCH", f"/v1/betaBuildLocalizations/{loc['id']}",
             {"data": {"type": "betaBuildLocalizations", "id": loc["id"], "attributes": {"whatsNew": WHATS_NEW}}})
else:
    asc.call("POST", "/v1/betaBuildLocalizations",
             {"data": {"type": "betaBuildLocalizations", "attributes": {"locale": "en-US", "whatsNew": WHATS_NEW},
                       "relationships": {"build": {"data": {"type": "builds", "id": bid}}}}})

# 3. tester groups
external = False
for g in asc.get(f"/v1/apps/{app_id}/betaGroups?limit=50").get("data", []):
    ga = g["attributes"]
    if ga.get("isInternalGroup") and ga.get("hasAccessToAllBuilds"):
        continue   # gets every build on its own
    try:
        asc.call("POST", f"/v1/betaGroups/{g['id']}/relationships/builds", {"data": [{"type": "builds", "id": bid}]})
        say(f"Added to group '{ga.get('name')}'.")
    except ApiError as e:
        say(f"Couldn't add to group '{ga.get('name')}' (HTTP {e.code}).")
    if not ga.get("isInternalGroup"):
        external = True

# 4. individual testers of the previous build
prev = [b for b in asc.get(f"/v1/builds?filter[app]={app_id}&sort=-uploadedDate&limit=10")["data"] if b["id"] != bid]
if prev:
    people = asc.get(f"/v1/builds/{prev[0]['id']}/individualTesters?limit=200").get("data", [])
    if people:
        try:
            asc.call("POST", f"/v1/builds/{bid}/relationships/individualTesters",
                     {"data": [{"type": "betaTesters", "id": p["id"]} for p in people]})
            say(f"Given to the {len(people)} individually invited tester(s) of build {prev[0]['attributes']['version']}.")
            external = True
        except ApiError as e:
            say(f"Couldn't carry over individual testers (HTTP {e.code}).")

# 5. Beta App Review (external testers only get a build once Apple approves it)
if external:
    try:
        asc.call("POST", "/v1/betaAppReviewSubmissions",
                 {"data": {"type": "betaAppReviewSubmissions",
                           "relationships": {"build": {"data": {"type": "builds", "id": bid}}}}})
        say("Submitted for Beta App Review; invited testers get it once Apple approves (usually within a day).")
    except ApiError as e:
        if "ANOTHER_BUILD_IN_REVIEW" in e.body:
            say("Not submitted for Beta App Review: an earlier build is still in review (Apple takes one at a time). "
                "Testers keep the earlier build; the next run submits a newer one.")
        elif "ALREADY" in e.body.upper():
            say("Already submitted or approved for Beta App Review.")
        else:
            say(f"Beta App Review submission failed: HTTP {e.code}. {e.body[:300]}")
else:
    say("No external testers yet, so no Beta App Review needed.")

if os.environ.get("GITHUB_STEP_SUMMARY"):
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as f:
        f.write("\n".join(summary) + "\n")
