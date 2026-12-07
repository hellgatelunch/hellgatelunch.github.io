"""Registers the app's bundle IDs with Apple if they aren't yet: the app (BUNDLE_ID) and its widget extension
(BUNDLE_ID + ".widget"). Safe to run every time. Run by the register job in .github/workflows/ios-testflight.yml.
Creating the app itself in App Store Connect (name, bundle ID, SKU) has to be done once on the website:
Apple's API can't create apps."""
import sys
import asc

for ident, name in ((asc.BUNDLE, "Hawks Lunch"), (asc.BUNDLE + ".widget", "Hawks Lunch Widget")):
    found = asc.get(f"/v1/bundleIds?filter[identifier]={ident}&limit=5")["data"]
    if any(b["attributes"]["identifier"] == ident for b in found):
        print(f"Bundle ID {ident} is registered.")
        continue
    asc.call("POST", "/v1/bundleIds", {"data": {"type": "bundleIds",
             "attributes": {"identifier": ident, "name": name, "platform": "IOS"}}})
    print(f"Registered bundle ID {ident}.")

apps = asc.get(f"/v1/apps?filter[bundleId]={asc.BUNDLE}")["data"]
if not apps:
    sys.exit(f"Bundle IDs are ready, but there's no app with bundle ID {asc.BUNDLE} in App Store Connect yet. "
             "Create it there (Apps > + > New App), then run this workflow again.")
print(f"App Store Connect app: {apps[0]['attributes']['name']}")
