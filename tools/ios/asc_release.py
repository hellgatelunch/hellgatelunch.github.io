"""Gets a new App Store version ready: makes the version if it isn't there yet, fills in the description and
"What's New", picks the build, and swaps the screenshots for the ones in store-kit/App Store.
It does NOT send the version to Apple for review: that is a separate, deliberate step (SUBMIT=yes).
REPLACE=yes first takes the version back out of review, but only while Apple hasn't started on it. If a version with
another number is waiting (1.2 while VERSION is 1.3), that one comes out and becomes VERSION.
Also sets the app's name and subtitle in the App Store, which Apple only allows together with a new version.
Environment: VERSION ("1.1"), BUILD_NUMBER (empty = leave the build alone), SUBMIT, REPLACE. Texts come from store-kit/app-store.json."""
import hashlib, json, os, sys, time, urllib.request
import asc
from asc import ApiError

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
VERSION, NUM = os.environ["VERSION"], os.environ.get("BUILD_NUMBER", "").strip()
SUBMIT = os.environ.get("SUBMIT") == "yes"
REPLACE = os.environ.get("REPLACE") == "yes"
SIZES = {"APP_IPHONE_67": "6.9-inch iPhone", "APP_IPHONE_61": "6.3-inch iPhone"}
EDITABLE = {"PREPARE_FOR_SUBMISSION", "DEVELOPER_REJECTED", "REJECTED", "METADATA_REJECTED", "INVALID_BINARY"}
summary = []


def say(line):
    print(line, flush=True)
    summary.append("- " + line)


def ref(kind, id):
    return {"data": {"type": kind, "id": id}}


app_id = asc.app()["id"]

# 0. the build has to be there before anything else changes
build = None
if NUM:
    b = asc.get(f"/v1/builds?filter[app]={app_id}&filter[version]={NUM}&filter[preReleaseVersion.version]={VERSION}&limit=1")["data"]
    if not b or b[0]["attributes"]["processingState"] != "VALID":
        sys.exit(f"Build {NUM} of version {VERSION} isn't ready at Apple yet.")
    build = b[0]["id"]

# 1. the version
versions = asc.get(f"/v1/apps/{app_id}/appStoreVersions?filter[platform]=IOS&limit=20")["data"]
v = next((x for x in versions if x["attributes"]["versionString"] == VERSION), None)
if v is None:
    v = next((x for x in versions if x["attributes"]["appStoreState"] in (*EDITABLE, "WAITING_FOR_REVIEW")), None)
    if v and not (REPLACE and build):
        sys.exit(f"Version {v['attributes']['versionString']} is still open in App Store Connect; finish it first, or use replace=yes with a build.")
was = v["attributes"]["versionString"] if v else VERSION
if v is None:
    v = asc.call("POST", "/v1/appStoreVersions", {"data": {"type": "appStoreVersions",
                 "attributes": {"platform": "IOS", "versionString": VERSION},
                 "relationships": {"app": ref("apps", app_id)}}})["data"]
    say(f"Made version {VERSION}.")
state = v["attributes"]["appStoreState"]
if REPLACE and state == "WAITING_FOR_REVIEW":
    waiting = asc.get(f"/v1/reviewSubmissions?filter[app]={app_id}&filter[platform]=IOS&filter[state]=WAITING_FOR_REVIEW&limit=10")["data"]
    if len(waiting) != 1:
        sys.exit(f"Expected one submission waiting for review, found {len(waiting)}. Nothing was changed.")
    asc.call("PATCH", f"/v1/reviewSubmissions/{waiting[0]['id']}",
             {"data": {"type": "reviewSubmissions", "id": waiting[0]["id"], "attributes": {"canceled": True}}})
    for _ in range(40):
        state = asc.get(f"/v1/appStoreVersions/{v['id']}")["data"]["attributes"]["appStoreState"]
        try:
            sub = asc.get(f"/v1/reviewSubmissions/{waiting[0]['id']}")["data"]["attributes"]["state"]
        except ApiError as e:     # sometimes Apple drops a cancelled submission completely
            if e.code != 404:
                raise
            sub = "gone"
        if state in EDITABLE and sub in ("COMPLETE", "gone"):
            break
        time.sleep(6)
    say(f"Took version {was} out of review (now {state}, submission {sub}).")
if state not in EDITABLE:
    sys.exit(f"Version {was} is {state}, so it can't be changed.")
vid = v["id"]
if was != VERSION:
    renamed = {"data": {"type": "appStoreVersions", "id": vid, "attributes": {"versionString": VERSION}}}
    try:
        asc.call("PATCH", f"/v1/appStoreVersions/{vid}", renamed)
    except ApiError:     # the old number's build is still on it
        asc.call("PATCH", f"/v1/appStoreVersions/{vid}/relationships/build", {"data": None})
        asc.call("PATCH", f"/v1/appStoreVersions/{vid}", renamed)
    say(f"Version {was} is now version {VERSION}.")

# 2. the words
kit = json.load(open(os.path.join(ROOT, "store-kit", "app-store.json"), encoding="utf8"))
words = kit["version"]
# The name first: if another app has it, nothing else changes.
info = next((i for i in asc.get(f"/v1/apps/{app_id}/appInfos?limit=10")["data"]
             if (i["attributes"].get("appStoreState") or i["attributes"].get("state")) in EDITABLE), None)
if not info:
    sys.exit("The app's name can't be changed right now.")
named = next(l for l in asc.get(f"/v1/appInfos/{info['id']}/appInfoLocalizations?limit=20")["data"] if l["attributes"]["locale"] == "en-US")
if any(named["attributes"].get(k) != x for k, x in kit["app"].items()):
    try:
        asc.call("PATCH", f"/v1/appInfoLocalizations/{named['id']}",
                 {"data": {"type": "appInfoLocalizations", "id": named["id"], "attributes": kit["app"]}})
    except ApiError as e:
        sys.exit(f"Apple didn't take the name \"{kit['app']['name']}\" (it may belong to another app): {e}")
    say(f"The name is now {kit['app']['name']} ({kit['app']['subtitle']}).")
asc.call("PATCH", f"/v1/appStoreVersions/{vid}",
         {"data": {"type": "appStoreVersions", "id": vid, "attributes": {"copyright": kit["copyright"]}}})
detail = asc.get(f"/v1/appStoreVersions/{vid}/appStoreReviewDetail").get("data")
if detail:
    asc.call("PATCH", f"/v1/appStoreReviewDetails/{detail['id']}",
             {"data": {"type": "appStoreReviewDetails", "id": detail["id"], "attributes": {"notes": kit["reviewNotes"]}}})
else:
    say("There are no App Review contact details on this version yet: add them in App Store Connect.")
loc = next(l for l in asc.get(f"/v1/appStoreVersions/{vid}/appStoreVersionLocalizations")["data"] if l["attributes"]["locale"] == "en-US")
asc.call("PATCH", f"/v1/appStoreVersionLocalizations/{loc['id']}",
         {"data": {"type": "appStoreVersionLocalizations", "id": loc["id"], "attributes": words}})
say("Set " + ", ".join(words) + ".")

# 3. the build
if build:
    asc.call("PATCH", f"/v1/appStoreVersions/{vid}/relationships/build", ref("builds", build))
    say(f"Picked build {NUM}.")


# 4. the screenshots
def upload(set_id, file):
    data = open(file, "rb").read()
    shot = asc.call("POST", "/v1/appScreenshots", {"data": {"type": "appScreenshots",
                    "attributes": {"fileName": os.path.basename(file), "fileSize": len(data)},
                    "relationships": {"appScreenshotSet": ref("appScreenshotSets", set_id)}}})["data"]
    for op in shot["attributes"]["uploadOperations"]:
        part = data[op["offset"]:op["offset"] + op["length"]]
        req = urllib.request.Request(op["url"], data=part, method=op["method"],
                                     headers={h["name"]: h["value"] for h in op["requestHeaders"]})
        urllib.request.urlopen(req, timeout=120).read()
    asc.call("PATCH", f"/v1/appScreenshots/{shot['id']}", {"data": {"type": "appScreenshots", "id": shot["id"],
             "attributes": {"uploaded": True, "sourceFileChecksum": hashlib.md5(data).hexdigest()}}})
    return shot["id"]


bad = False
sets = {s["attributes"]["screenshotDisplayType"]: s["id"] for s in
        asc.get(f"/v1/appStoreVersionLocalizations/{loc['id']}/appScreenshotSets?limit=50")["data"]}
for kind, folder in SIZES.items():
    d = os.path.join(ROOT, "store-kit", "App Store", folder)
    files = sorted(os.path.join(d, f) for f in os.listdir(d) if f.endswith(".png"))
    sid = sets.get(kind) or asc.call("POST", "/v1/appScreenshotSets", {"data": {"type": "appScreenshotSets",
          "attributes": {"screenshotDisplayType": kind},
          "relationships": {"appStoreVersionLocalization": ref("appStoreVersionLocalizations", loc["id"])}}})["data"]["id"]
    # Only this new version's copies go; the pictures of the version in the store stay with that version.
    for old in asc.get(f"/v1/appScreenshotSets/{sid}/appScreenshots?limit=20")["data"]:
        asc.call("DELETE", f"/v1/appScreenshots/{old['id']}")
    ids = [upload(sid, f) for f in files]
    asc.call("PATCH", f"/v1/appScreenshotSets/{sid}/relationships/appScreenshots",
             {"data": [{"type": "appScreenshots", "id": i} for i in ids]})
    states = {}
    for _ in range(40):
        states = {s["attributes"]["fileName"]: s["attributes"]["assetDeliveryState"] for s in
                  asc.get(f"/v1/appScreenshotSets/{sid}/appScreenshots?limit=20")["data"]}
        if all(s["state"] in ("COMPLETE", "FAILED") for s in states.values()):
            break
        time.sleep(6)
    good = [n for n, s in states.items() if s["state"] == "COMPLETE"]
    for n, s in states.items():
        if s["state"] != "COMPLETE":
            bad = True
            say(f"{folder}: {n} is {s['state']} {json.dumps(s.get('errors') or '')}")
    say(f"{folder}: {len(good)} of {len(files)} pictures are in ({', '.join(good)}).")

# 5. review, only when asked for
if SUBMIT and not bad:
    try:
        s = asc.call("POST", "/v1/reviewSubmissions", {"data": {"type": "reviewSubmissions", "attributes": {"platform": "IOS"},
                     "relationships": {"app": ref("apps", app_id)}}})["data"]
        asc.call("POST", "/v1/reviewSubmissionItems", {"data": {"type": "reviewSubmissionItems", "relationships": {
                 "reviewSubmission": ref("reviewSubmissions", s["id"]), "appStoreVersion": ref("appStoreVersions", vid)}}})
        asc.call("PATCH", f"/v1/reviewSubmissions/{s['id']}", {"data": {"type": "reviewSubmissions", "id": s["id"], "attributes": {"submitted": True}}})
        say(f"Sent version {VERSION} to Apple for review.")
    except ApiError as e:
        bad = True
        say(f"Couldn't send it for review: {e}")
else:
    say(f"Version {VERSION} has not been sent to Apple for review.")

if os.environ.get("GITHUB_STEP_SUMMARY"):
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as f:
        f.write("\n".join(summary) + "\n")
sys.exit(1 if bad else 0)
