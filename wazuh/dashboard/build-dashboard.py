#!/usr/bin/env python3
"""Génère wazuh/dashboard/sentinelx-dashboard.ndjson (saved objects du dashboard Wazuh).

Le fichier .ndjson versionné est la source de vérité importée par wazuh/scripts/import-dashboard.sh ;
ce script ne sert qu'à le régénérer après une modification. Aucune dépendance.

Contenu (exigence du sujet : filtres par sévérité, chronologie, type d'événement et source) :
  - index pattern wazuh-alerts-* (même identifiant que celui de l'application Wazuh) ;
  - recherche enregistrée « SentinelX - alertes » (groupe sentinelx, colonnes utiles au triage) ;
  - contrôles : sévérité (rule.level, curseur), type d'événement, source, règle ;
  - chronologie des alertes empilée par sévérité ;
  - répartitions par sévérité, par type d'événement, par source et par règle ;
  - dashboard « SentinelX - Détection » qui assemble le tout.
"""
import json
import os

IDX = "wazuh-alerts-*"
QUERY = {"query": "rule.groups:sentinelx", "language": "kuery"}
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "sentinelx-dashboard.ndjson")


def search_source(query=QUERY):
    return json.dumps({"query": query, "filter": [],
                       "indexRefName": "kibanaSavedObjectMeta.searchSourceJSON.index"})


IDX_REF = [{"name": "kibanaSavedObjectMeta.searchSourceJSON.index", "type": "index-pattern", "id": IDX}]


def vis(vid, title, vtype, params, aggs, description=""):
    return {"id": vid, "type": "visualization", "attributes": {
        "title": title, "description": description, "version": 1, "uiStateJSON": "{}",
        "visState": json.dumps({"title": title, "type": vtype, "params": params, "aggs": aggs}),
        "kibanaSavedObjectMeta": {"searchSourceJSON": search_source()}}, "references": IDX_REF}


def count(aid="1"):
    return {"id": aid, "enabled": True, "type": "count", "schema": "metric", "params": {}}


def terms(aid, field, schema, size=10, label=None, order_by="1"):
    p = {"field": field, "size": size, "order": "desc", "orderBy": order_by, "otherBucket": False,
         "missingBucket": False}
    if label:
        p["customLabel"] = label
    return {"id": aid, "enabled": True, "type": "terms", "schema": schema, "params": p}


def table_params(per_page=10):
    return {"perPage": per_page, "showPartialRows": False, "showMetricsAtAllLevels": False,
            "sort": {"columnIndex": None, "direction": None}, "showTotal": True, "totalFunc": "sum",
            "percentageCol": ""}


objects = []

objects.append({"id": IDX, "type": "index-pattern", "attributes": {
    "title": IDX, "timeFieldName": "timestamp"}, "references": []})

objects.append({"id": "sentinelx-search-alerts", "type": "search", "attributes": {
    "title": "SentinelX - alertes", "description": "Alertes du groupe sentinelx, colonnes de triage",
    "columns": ["rule.id", "rule.level", "rule.description", "data.event_type", "data.source_ip",
                "data.endpoint", "data.user_agent", "data.request_id"],
    "sort": [["timestamp", "desc"]], "version": 1,
    "kibanaSavedObjectMeta": {"searchSourceJSON": search_source()}}, "references": IDX_REF})

for sid, title, q in [
        ("sentinelx-search-auth", "SentinelX - Authentification",
         "rule.groups:sentinelx and rule.id:(100100 or 100101 or 100102 or 100103 or 100402)"),
        ("sentinelx-search-web", "SentinelX - Attaques web",
         "rule.id:(100200 or 100201 or 100202 or 100210 or 100211 or 100220)"),
        ("sentinelx-search-recon", "SentinelX - Reconnaissance",
         "rule.id:(100300 or 100301 or 100302 or 100303 or 100310)"),
        ("sentinelx-search-access", "SentinelX - Contrôle d'accès",
         "rule.id:(100400 or 100401 or 100403 or 100404)")]:
    objects.append({"id": sid, "type": "search", "attributes": {
        "title": title, "description": "", "columns": objects[1]["attributes"]["columns"],
        "sort": [["timestamp", "desc"]], "version": 1,
        "kibanaSavedObjectMeta": {"searchSourceJSON": search_source({"query": q, "language": "kuery"})}},
        "references": IDX_REF})

controls = []
refs = []
for i, (field, label, ctype) in enumerate([
        ("rule.level", "Sévérité (rule.level)", "range"),
        ("data.event_type", "Type d'événement", "list"),
        ("data.source_ip", "Source (data.source_ip)", "list"),
        ("rule.id", "Règle", "list")]):
    c = {"id": str(i + 1), "fieldName": field, "label": label, "type": ctype, "parent": "",
         "indexPatternRefName": f"control_{i}_index_pattern"}
    c["options"] = ({"decimalPlaces": 0, "step": 1} if ctype == "range" else
                    {"type": "terms", "multiselect": True, "dynamicOptions": True, "size": 20, "order": "desc"})
    controls.append(c)
    refs.append({"name": f"control_{i}_index_pattern", "type": "index-pattern", "id": IDX})
objects.append({"id": "sentinelx-vis-controls", "type": "visualization", "attributes": {
    "title": "SentinelX - filtres", "description": "Filtres par sévérité, type d'événement, source et règle",
    "version": 1, "uiStateJSON": "{}",
    "visState": json.dumps({"title": "SentinelX - filtres", "type": "input_control_vis", "aggs": [],
                            "params": {"controls": controls, "updateFiltersOnChange": True,
                                       "useTimeFilter": True, "pinFilters": False}}),
    "kibanaSavedObjectMeta": {"searchSourceJSON": json.dumps({"query": {"query": "", "language": "kuery"},
                                                              "filter": []})}},
    "references": refs})

objects.append(vis("sentinelx-vis-timeline", "SentinelX - chronologie par sévérité", "histogram", {
    "type": "histogram", "addTooltip": True, "addLegend": True, "legendPosition": "right",
    "times": [], "addTimeMarker": False,
    "categoryAxes": [{"id": "CategoryAxis-1", "type": "category", "position": "bottom", "show": True,
                      "scale": {"type": "linear"}, "labels": {"show": True, "filter": True, "truncate": 100},
                      "title": {}}],
    "valueAxes": [{"id": "ValueAxis-1", "name": "LeftAxis-1", "type": "value", "position": "left", "show": True,
                   "scale": {"type": "linear", "mode": "normal"},
                   "labels": {"show": True, "rotate": 0, "filter": False, "truncate": 100},
                   "title": {"text": "Alertes"}}],
    "seriesParams": [{"show": True, "type": "histogram", "mode": "stacked",
                      "data": {"label": "Alertes", "id": "1"}, "valueAxis": "ValueAxis-1",
                      "drawLinesBetweenPoints": True, "showCircles": True}],
    "grid": {"categoryLines": False}, "labels": {"show": False}, "thresholdLine": {"show": False}},
    [count(),
     {"id": "2", "enabled": True, "type": "date_histogram", "schema": "segment",
      "params": {"field": "timestamp", "useNormalizedOpenSearchInterval": True, "interval": "auto",
                 "drop_partials": False, "min_doc_count": 1, "extended_bounds": {}, "customLabel": "Temps"}},
     terms("3", "rule.level", "group", 10, "Sévérité")]))

objects.append(vis("sentinelx-vis-severity", "SentinelX - alertes par sévérité", "pie", {
    "type": "pie", "addTooltip": True, "addLegend": True, "legendPosition": "right", "isDonut": True,
    "labels": {"show": True, "values": True, "last_level": True, "truncate": 100}},
    [count(), terms("2", "rule.level", "segment", 10, "Sévérité")]))

objects.append(vis("sentinelx-vis-event-type", "SentinelX - alertes par type d'événement", "table",
                   table_params(), [count(), terms("2", "data.event_type", "bucket", 20, "Type d'événement")]))

objects.append(vis("sentinelx-vis-sources", "SentinelX - alertes par source", "table", table_params(), [
    count(),
    {"id": "3", "enabled": True, "type": "max", "schema": "metric",
     "params": {"field": "rule.level", "customLabel": "Sévérité max"}},
    terms("2", "data.source_ip", "bucket", 20, "Source (data.source_ip)")]))

objects.append(vis("sentinelx-vis-rules", "SentinelX - alertes par règle", "table", table_params(), [
    count(), terms("2", "rule.id", "bucket", 30, "Règle"),
    terms("3", "rule.description", "bucket", 1, "Description"),
    terms("4", "rule.level", "bucket", 1, "Niveau")]))

panels, prefs = [], []
layout = [  # (id, type, x, y, w, h)
    ("sentinelx-vis-controls", "visualization", 0, 0, 48, 8),
    ("sentinelx-vis-timeline", "visualization", 0, 8, 32, 14),
    ("sentinelx-vis-severity", "visualization", 32, 8, 16, 14),
    ("sentinelx-vis-event-type", "visualization", 0, 22, 16, 14),
    ("sentinelx-vis-sources", "visualization", 16, 22, 16, 14),
    ("sentinelx-vis-rules", "visualization", 32, 22, 16, 14),
    ("sentinelx-search-alerts", "search", 0, 36, 48, 18),
]
for i, (oid, otype, x, y, w, h) in enumerate(layout):
    panels.append({"version": "2.19.0", "gridData": {"x": x, "y": y, "w": w, "h": h, "i": str(i + 1)},
                   "panelIndex": str(i + 1), "embeddableConfig": {}, "panelRefName": f"panel_{i}"})
    prefs.append({"name": f"panel_{i}", "type": otype, "id": oid})

objects.append({"id": "sentinelx-dashboard", "type": "dashboard", "attributes": {
    "title": "SentinelX - Détection",
    "description": "Alertes SentinelX : filtres par sévérité, type d'événement, source et règle ; chronologie",
    "panelsJSON": json.dumps(panels), "optionsJSON": json.dumps({"hidePanelTitles": False, "useMargins": True}),
    "version": 1, "timeRestore": True, "timeFrom": "now-24h", "timeTo": "now", "refreshInterval":
    {"pause": False, "value": 10000},
    "kibanaSavedObjectMeta": {"searchSourceJSON": json.dumps({"query": QUERY, "filter": []})}},
    "references": prefs})

with open(OUT, "w", encoding="utf-8", newline="\n") as f:
    for o in objects:
        f.write(json.dumps(o, ensure_ascii=False) + "\n")
print(f"{len(objects)} objets -> {OUT}")
