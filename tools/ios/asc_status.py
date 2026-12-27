"""Prints what App Store Connect knows about the app: its builds (processing, TestFlight state) and tester groups.
Run by .github/workflows/ios-status.yml. Prints no secrets and no tester emails."""
import asc

a = asc.app()
print(f"App: {a['attributes']['name']} ({asc.BUNDLE}), id {a['id']}")

builds = asc.get(f"/v1/builds?filter[app]={a['id']}&sort=-uploadedDate&limit=10&include=buildBetaDetail,preReleaseVersion")
inc = {(i["type"], i["id"]): i for i in builds.get("included", [])}
if not builds["data"]:
    print("No builds: Apple dropped the upload during processing. Check the account email for the reason.")
for b in builds["data"]:
    at = b["attributes"]
    pre = b["relationships"].get("preReleaseVersion", {}).get("data")
    ver = inc.get(("preReleaseVersions", pre["id"]), {}).get("attributes", {}).get("version", "?") if pre else "?"
    det = b["relationships"].get("buildBetaDetail", {}).get("data")
    bd = inc.get(("buildBetaDetails", det["id"]), {}).get("attributes", {}) if det else {}
    n = len(asc.get(f"/v1/builds/{b['id']}/individualTesters?limit=200").get("data", []))
    print(f"Build {ver} ({at.get('version')}): processing={at.get('processingState')} expired={at.get('expired')} "
          f"expires={at.get('expirationDate')} internal={bd.get('internalBuildState')} external={bd.get('externalBuildState')} "
          f"individual_testers={n}")

for g in asc.get(f"/v1/apps/{a['id']}/betaGroups?limit=50").get("data", []):
    ga = g["attributes"]
    n = len(asc.get(f"/v1/betaGroups/{g['id']}/betaTesters?limit=200").get("data", []))
    print(f"Group '{ga.get('name')}': {'internal' if ga.get('isInternalGroup') else 'external'}, {n} testers, "
          f"public link {'on' if ga.get('publicLinkEnabled') else 'off'}")

# The newest build in detail, to see what Apple is waiting for.
if builds["data"]:
    b = builds["data"][0]
    print(f"Newest build {b['attributes'].get('version')}: " + ", ".join(f"{k}={v}" for k, v in b["attributes"].items() if k != "iconAssetToken"))
    for what in ("buildBetaDetail", "betaAppReviewSubmission", "appEncryptionDeclaration", "preReleaseVersion", "betaBuildLocalizations"):
        try:
            d = asc.get(f"/v1/builds/{b['id']}/{what}").get("data")
            print(f"  {what}: " + str([x["attributes"] for x in d] if isinstance(d, list) else d and d["attributes"]))
        except asc.ApiError as e:
            print(f"  {what}: HTTP {e.code} {e.body[:400]}")

# The App Store page: each version's state, its build, and the screenshots it has.
for v in asc.get(f"/v1/apps/{a['id']}/appStoreVersions?limit=5&include=build")["data"]:
    at = v["attributes"]
    try:
        bd = asc.get(f"/v1/appStoreVersions/{v['id']}/build").get("data")
    except asc.ApiError:
        bd = None
    print(f"App Store version {at.get('versionString')}: state={at.get('appStoreState')}/{at.get('appVersionState')} "
          f"release={at.get('releaseType')} build={bd['attributes']['version'] if bd else 'none'}")
    for loc in asc.get(f"/v1/appStoreVersions/{v['id']}/appStoreVersionLocalizations").get("data", []):
        la = loc["attributes"]
        print(f"  {la['locale']}: " + ", ".join(f"{k}={'set' if la.get(k) else 'empty'}" for k in ("description", "keywords", "supportUrl", "promotionalText", "whatsNew")))
        for st in asc.get(f"/v1/appStoreVersionLocalizations/{loc['id']}/appScreenshotSets?include=appScreenshots&limit=50").get("data", []):
            shots = asc.get(f"/v1/appScreenshotSets/{st['id']}/appScreenshots").get("data", [])
            print(f"  {st['attributes']['screenshotDisplayType']}: " + ", ".join(f"{s['attributes']['fileName']} ({(s['attributes'].get('assetDeliveryState') or {}).get('state')})" for s in shots))

# The support address: only says whether Apple has the current one, never prints what is there.
def which(mail):
    return {"bigskylunch.app@gmail.com": "current", "hawkslunch.app@gmail.com": "the old Hawks Lunch one", "": "not set"}.get((mail or "").lower(), "another address")
for l in asc.get(f"/v1/apps/{a['id']}/betaAppLocalizations?limit=20").get("data", []):
    print(f"TestFlight feedback email ({l['attributes'].get('locale')}): {which(l['attributes'].get('feedbackEmail'))}")
beta = asc.get(f"/v1/apps/{a['id']}/betaAppReviewDetail").get("data")
print(f"TestFlight review contact: {which(((beta or {}).get('attributes') or {}).get('contactEmail'))}")
for v in asc.get(f"/v1/apps/{a['id']}/appStoreVersions?limit=1")["data"]:
    d = asc.get(f"/v1/appStoreVersions/{v['id']}/appStoreReviewDetail").get("data")
    print(f"App Review contact ({v['attributes'].get('versionString')}): {which(((d or {}).get('attributes') or {}).get('contactEmail'))}")
