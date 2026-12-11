#!/usr/bin/env python3
"""Exécute les runbooks RB-01 à RB-06 contre l'instance locale et mesure la détection.

Pour chaque scénario :
  1. envoie les requêtes du runbook (mêmes payloads que les blocs curl), avec une
     X-Forwarded-For propre au scénario pour isoler ses alertes ;
  2. interroge l'indexer Wazuh jusqu'à obtenir les règles attendues (ou expiration) ;
  3. calcule, pour chaque alerte : latence d'instrumentation, latence de détection,
     dwell time (définitions de docs/dwell-time.md).
     Les durées sont calculées sur l'horloge de la VM Docker (application et manager
     partagent le même noyau) : t_debut = timestamp du premier événement du scénario
     dans app.json. L'horloge de l'hôte Windows peut dériver de plusieurs centaines de
     millisecondes ; le décalage est consigné à part.

Périmètre (règles d'engagement des Attack Plans) : cible http://localhost:3000 uniquement.
Aucune dépendance hors bibliothèque standard.

Usage :
    python attacks/run-scenarios.py [RB-01 RB-03 ...]      # défaut : les six
Sortie : attacks/results/scenarios-<horodatage>.json et un résumé à l'écran.

Variables : TARGET (défaut http://localhost:3000), INDEXER_URL (https://localhost:9200),
INDEXER_USER (admin), INDEXER_PASSWORD (SecretPassword), ALERT_TIMEOUT (90 s).
"""
import base64
import http.cookiejar
import json
import os
import ssl
import subprocess
import sys
from datetime import timedelta
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone

TARGET = os.environ.get("TARGET", "http://localhost:3000")
INDEXER = os.environ.get("INDEXER_URL", "https://localhost:9200")
IDX_AUTH = base64.b64encode(
    f"{os.environ.get('INDEXER_USER', 'admin')}:{os.environ.get('INDEXER_PASSWORD', 'SecretPassword')}".encode()
).decode()
ALERT_TIMEOUT = int(os.environ.get("ALERT_TIMEOUT", "90"))
CTX = ssl._create_unverified_context()  # certificat auto-signé de la pile locale

if urllib.parse.urlparse(TARGET).hostname not in ("localhost", "127.0.0.1"):
    sys.exit("Règles d'engagement : la cible doit être l'instance locale (localhost).")


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):
        return None


class Client:
    """Client HTTP minimal : cookies de session, pas de redirection suivie, XFF et UA fixes."""

    def __init__(self, source_ip, user_agent):
        self.headers = {"X-Forwarded-For": source_ip, "User-Agent": user_agent}
        self.opener = urllib.request.build_opener(
            urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()), NoRedirect)
        self.log = []

    def req(self, method, path, form=None, raw_path=False):
        url = TARGET + path
        data = urllib.parse.urlencode(form).encode() if form is not None else None
        r = urllib.request.Request(url, data=data, method=method, headers=self.headers)
        t = now()
        try:
            with self.opener.open(r, timeout=20) as resp:
                status = resp.status
        except urllib.error.HTTPError as e:
            status = e.code
        self.log.append({"t": t, "method": method, "path": path, "status": status})
        return status

    def get(self, path, params=None):
        if params:
            path += "?" + urllib.parse.urlencode(params, quote_via=urllib.parse.quote)
        return self.req("GET", path)

    def post(self, path, form):
        return self.req("POST", path, form)


def now():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def parse(ts):
    ts = ts.replace("Z", "+00:00")
    if len(ts) > 6 and ts[-5] in "+-" and ts[-3] != ":":  # +0000 -> +00:00
        ts = ts[:-2] + ":" + ts[-2:]
    return datetime.fromisoformat(ts)


def app_events(source_ip, since):
    """Événements du scénario dans app.json (horloge de la VM Docker, comme le manager)."""
    out = subprocess.run(["docker", "exec", "supportdesk", "grep", "-F", f'"source_ip":"{source_ip}"',
                          "/var/log/app/app.json"], capture_output=True, text=True, encoding="utf-8").stdout
    evs = [json.loads(l) for l in out.splitlines() if l.strip()]
    return [e for e in evs if parse(e["timestamp"]) >= parse(since)]


def alerts_for(source_ip, since):
    q = {"size": 200, "sort": [{"data.timestamp": "asc"}, {"timestamp": "asc"}],
         "query": {"bool": {"filter": [
             {"term": {"data.source_ip": source_ip}},
             {"term": {"rule.groups": "sentinelx"}},
             {"range": {"timestamp": {"gte": since}}}]}},
         "_source": ["timestamp", "rule.id", "rule.level", "rule.description",
                     "data.timestamp", "data.request_id", "data.endpoint", "data.event_type"]}
    r = urllib.request.Request(INDEXER + "/wazuh-alerts-*/_search", data=json.dumps(q).encode(),
                               method="POST", headers={"Content-Type": "application/json",
                                                       "Authorization": "Basic " + IDX_AUTH})
    with urllib.request.urlopen(r, context=CTX, timeout=20) as resp:
        hits = json.load(resp)["hits"]["hits"]
    return [h["_source"] for h in hits]


def wait_alerts(source_ip, since, expected):
    deadline = time.time() + ALERT_TIMEOUT
    got = []
    while time.time() < deadline:
        got = alerts_for(source_ip, since)
        ids = {a["rule"]["id"] for a in got}
        if all(e in ids for e in expected):
            # l'indexation se fait par lots : on attend que le nombre d'alertes soit stable 8 s
            stable_since, n = time.time(), len(got)
            while time.time() - stable_since < 8 and time.time() < deadline:
                time.sleep(2)
                got = alerts_for(source_ip, since)
                if len(got) != n:
                    stable_since, n = time.time(), len(got)
            return got
        time.sleep(2)
    return got


# ----------------------------------------------------------------------------- scénarios
def rb01(c):
    for p in ["password", "123456", "Admin123", "admin", "P@ssw0rd", "Welcome1", "qwerty",
              "letmein", "changeme", "Admin_1234"]:
        c.post("/login", {"email": "admin@supportdesk.local", "password": p})
        time.sleep(1)


def login(c, email, password):
    c.post("/login", {"email": email, "password": password})


def rb02(c):
    login(c, "jdupont@supportdesk.local", "User_123")
    c.get("/tickets", {"status": "open' OR '1'='1"})
    c.get("/tickets", {"status": "x' UNION SELECT 1,2,3,4,5,6,7,8--"})
    c.post("/tickets/search", {"search": "printer' OR '1'='1"})
    c.get("/tickets", {"status": "'"})


def rb03(c):
    login(c, "jdupont@supportdesk.local", "User_123")
    c.get("/kb/view", {"doc": "../../../../etc/passwd"})
    c.req("GET", "/kb/view?doc=..%2f..%2f..%2f..%2fetc%2fpasswd")
    c.headers["User-Agent"] = "gobuster/3.6"
    for p in ["admin.php", ".env", "backup.zip", "config", "phpmyadmin", "wp-login.php",
              ".git/config", "server-status", "api", "uploads", "old", "test", "hidden"]:
        c.get("/" + p)


def rb04(c):
    login(c, "jdupont@supportdesk.local", "User_123")
    c.get("/tickets/1/export")
    c.get("/tickets/3/export")
    for i in [5, 7, 8, 9, 11]:
        c.get(f"/tickets/{i}/export")


def rb05(c):
    login(c, "admin@supportdesk.local", "Admin_123")
    for u in ["http://prometheus:9090/api/v1/targets", "http://169.254.169.254/latest/meta-data/",
              "file:///etc/hostname", "https://example.com"]:
        c.post("/admin/fetch", {"url": u})


def rb06(c):
    for p in ["password", "123456", "Admin123", "Welcome1", "qwerty", "letmein", "Admin_123"]:
        c.post("/login", {"email": "admin@supportdesk.local", "password": p})
        time.sleep(1)
    c.get("/dashboard")
    for i in [3, 5, 7, 8, 9, 11, 12, 13, 14, 15]:
        c.get(f"/tickets/{i}/export")


SCENARIOS = {
    "RB-01": (rb01, "203.0.113.11", "SentinelX-RB01/1.0", ["100100", "100101"], True),
    "RB-02": (rb02, "203.0.113.12", "SentinelX-RB02/1.0", ["100200", "100201", "100202"], False),
    "RB-03": (rb03, "203.0.113.13", "SentinelX-RB03/1.0", ["100210", "100302", "100303"], False),
    "RB-04": (rb04, "203.0.113.14", "SentinelX-RB04/1.0", ["100400", "100403"], False),
    "RB-05": (rb05, "203.0.113.15", "SentinelX-RB05/1.0", ["100401"], False),
    "RB-06": (rb06, "203.0.113.16", "SentinelX-RB06/1.0", ["100101", "100103", "100400", "100403"], True),
}


def run(name, last_auth_failure):
    fn, ip, ua, expected, auth = SCENARIOS[name]
    if auth and last_auth_failure:
        # 100402 corrèle les échecs d'un même remote_addr sur 60 s : on laisse la fenêtre se vider
        # pour qu'un scénario d'authentification ne soit pas attribué à la rotation d'IP.
        wait = 65 - (time.time() - last_auth_failure)
        if wait > 0:
            print(f"  attente {wait:.0f} s (fenêtre de 100402)")
            time.sleep(wait)
    c = Client(ip, ua)
    t_start = now()
    fn(c)
    t_end = now()
    # Marge de 5 s : l'horloge de la VM Docker Desktop peut dériver de celle de l'hôte.
    since = (parse(t_start) - timedelta(seconds=5)).isoformat(timespec="milliseconds").replace("+00:00", "Z")
    alerts = wait_alerts(ip, since, expected)
    events = app_events(ip, since)
    t_debut_app = events[0]["timestamp"] if events else t_start
    t0 = parse(t_debut_app)
    rows = []
    for a in alerts:
        t_alert = parse(a["timestamp"])
        t_log = parse(a["data"]["timestamp"])
        rows.append({
            "rule": a["rule"]["id"], "level": a["rule"]["level"], "description": a["rule"]["description"],
            "endpoint": a["data"].get("endpoint"), "request_id": a["data"].get("request_id"),
            "t_log": a["data"]["timestamp"], "t_alerte": a["timestamp"],
            "detection_latency_s": round((t_alert - t_log).total_seconds(), 3),
            "dwell_time_s": round((t_alert - t0).total_seconds(), 3)})
    ids = [r["rule"] for r in rows]
    first = {}
    for r in rows:
        first.setdefault(r["rule"], r)
    return {"scenario": name, "source_ip": ip, "user_agent": ua, "t_debut": t_debut_app,
            "t_debut_hote": t_start, "t_fin_hote": t_end,
            "decalage_horloge_vm_hote_s": round((t0 - parse(t_start)).total_seconds(), 3),
            "app_events": [{"timestamp": e["timestamp"], "event_type": e["event_type"],
                            "endpoint": e.get("endpoint"), "status_code": e.get("status_code"),
                            "request_id": e.get("request_id")} for e in events],
            "requests": c.log, "expected": expected,
            "missing": [e for e in expected if e not in ids], "alerts": rows,
            "first_alert_by_rule": {k: {"t_alerte": v["t_alerte"], "dwell_time_s": v["dwell_time_s"],
                                        "detection_latency_s": v["detection_latency_s"]}
                                    for k, v in first.items()},
            "auth": auth}


def main():
    names = [a.upper() for a in sys.argv[1:]] or list(SCENARIOS)
    results, last_auth = [], None
    for n in names:
        print(f"== {n}")
        res = run(n, last_auth)
        if res["auth"]:
            last_auth = time.time()
        results.append(res)
        seq = " ".join(f"{a['rule']}({a['level']})" for a in res["alerts"])
        print(f"  {len(res['requests'])} requêtes, alertes : {seq or 'aucune'}")
        for rule, v in res["first_alert_by_rule"].items():
            print(f"    {rule} : dwell {v['dwell_time_s']} s, détection {v['detection_latency_s']} s")
        print("  CONFORME" if not res["missing"] else f"  MANQUANT : {res['missing']}")
    os.makedirs("attacks/results", exist_ok=True)
    out = f"attacks/results/scenarios-{datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')}.json"
    with open(out, "w", encoding="utf-8") as f:
        json.dump(results, f, ensure_ascii=False, indent=1)
    print(f"\nRésultats : {out}")
    sys.exit(1 if any(r["missing"] for r in results) else 0)


if __name__ == "__main__":
    main()
