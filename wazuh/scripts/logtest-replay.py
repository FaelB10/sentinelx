#!/usr/bin/env python3
"""Rejoue un fichier JSONL dans wazuh-logtest via l'API du manager, en UNE seule session.

Une session unique conserve l'état des règles à seuil (frequency / timeframe), comme
`wazuh-logtest` en interactif. Aucune dépendance hors bibliothèque standard.

Usage :
    python wazuh/scripts/logtest-replay.py [fichier.jsonl] [--json]

Variables d'environnement :
    WAZUH_API_URL       (défaut https://localhost:55000)
    WAZUH_API_USER      (défaut wazuh-wui)
    WAZUH_API_PASSWORD  (défaut : valeur de .env.example)
"""
import base64
import json
import os
import ssl
import sys
import urllib.request

API = os.environ.get("WAZUH_API_URL", "https://localhost:55000")
USER = os.environ.get("WAZUH_API_USER", "wazuh-wui")
PASSWORD = os.environ.get("WAZUH_API_PASSWORD", "MyS3cr37P450r.*-")
LOCATION = "/var/log/sentinelx/app.json"
CTX = ssl._create_unverified_context()  # certificat auto-signé de la pile locale


def call(method, path, token=None, body=None, basic=False):
    req = urllib.request.Request(API + path, method=method)
    if basic:
        cred = base64.b64encode(f"{USER}:{PASSWORD}".encode()).decode()
        req.add_header("Authorization", "Basic " + cred)
    else:
        req.add_header("Authorization", "Bearer " + token)
    data = None
    if body is not None:
        data = json.dumps(body).encode()
        req.add_header("Content-Type", "application/json")
    with urllib.request.urlopen(req, data=data, context=CTX, timeout=30) as r:
        return json.load(r)


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    as_json = "--json" in sys.argv
    path = args[0] if args else "wazuh/samples/rules-test-lines.jsonl"
    token = call("POST", "/security/user/authenticate", basic=True)["data"]["token"]
    session = None
    results = []
    with open(path, encoding="utf-8") as f:
        lines = [l.strip() for l in f if l.strip()]
    for n, line in enumerate(lines, 1):
        body = {"event": line, "log_format": "json", "location": LOCATION}
        if session:
            body["token"] = session
        data = call("PUT", "/logtest", token=token, body=body)["data"]
        session = data.get("token", session)
        rule = data.get("output", {}).get("rule", {})
        results.append({"line": n, "rule": rule.get("id"), "level": rule.get("level"),
                        "description": rule.get("description", "")})
    if session:
        try:
            call("DELETE", f"/logtest/sessions/{session}", token=token)
        except Exception:
            pass
    if as_json:
        print(json.dumps(results, ensure_ascii=False, indent=1))
    else:
        for r in results:
            print(f"{r['line']:>3}  {str(r['rule']):>7}  niv {str(r['level']):>2}  {r['description'][:110]}")


if __name__ == "__main__":
    main()
