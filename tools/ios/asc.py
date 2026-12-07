"""Tiny App Store Connect API client shared by the tools/asc_*.py scripts.
Reads KEY_ID, ISSUER_ID, KEY_P8 (the .p8 text) and BUNDLE_ID from the environment (GitHub secrets). Never prints them."""
import json, os, sys, time, urllib.error, urllib.request
import jwt  # PyJWT (+ cryptography)

BASE = "https://api.appstoreconnect.apple.com"
BUNDLE = os.environ.get("BUNDLE_ID", "com.l33dot.hawkslunch")
_tok = {"value": None, "exp": 0}


def _token():
    now = int(time.time())
    if _tok["value"] and now < _tok["exp"] - 60:
        return _tok["value"]
    exp = now + 1100   # Apple allows at most 20 minutes
    _tok["value"] = jwt.encode({"iss": os.environ["ISSUER_ID"], "iat": now, "exp": exp, "aud": "appstoreconnect-v1"},
                               os.environ["KEY_P8"], algorithm="ES256",
                               headers={"kid": os.environ["KEY_ID"], "typ": "JWT"})
    _tok["exp"] = exp
    return _tok["value"]


class ApiError(Exception):
    def __init__(self, code, body):
        super().__init__(f"HTTP {code}: {body[:600]}")
        self.code, self.body = code, body


def call(method, path, body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(BASE + path, data=data, method=method,
                                 headers={"Authorization": "Bearer " + _token(), "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            raw = r.read()
            return json.loads(raw) if raw else {}
    except urllib.error.HTTPError as e:
        raise ApiError(e.code, e.read().decode(errors="replace"))


def get(path):
    return call("GET", path)


def app():
    apps = get(f"/v1/apps?filter[bundleId]={BUNDLE}")["data"]
    if not apps:
        sys.exit(f"No app with bundle ID {BUNDLE} in App Store Connect.")
    return apps[0]
