#!/usr/bin/env python3
"""The toolkit graph (TK0, 2026-11-25; docs/plan/toolkit.md).

Builds a graphify knowledge graph of every outward tool, centred on the map, for sessions to query:

    python3 scripts/toolkit_graph.py [--catalogue ../public-apis/README.md]
    graphify query "which geocoders do we have?" --graph toolkit/graphify-out/graph.json

Inputs, all structured, so every edge is EXTRACTED from a stated fact (a note's frontmatter, a catalogue row, a
source's code reference) except the catalogue-section-to-kind links, which are INFERRED and say so:
  - toolkit/registry.json: the DYT Brain's tool, skill and repo notes (scripts/toolkit-build.mjs);
  - toolkit/sources.json: the runtime sources and the code that calls them;
  - the map's own code, read by graphify's AST pass (no model, no key);
  - optionally the public-apis catalogue (MIT), one node per listed API, as "catalogue (not vetted)".

Writes toolkit/graphify-out/ (graph.json, graph.html, GRAPH_REPORT.md), which stays out of git like the brain's.
Run it with graphify's own Python (the shebang of the graphify command, or `uv tool run --from graphifyy python`).
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

from graphify.analyze import god_nodes, suggest_questions, surprising_connections
from graphify.build import build_from_json
from graphify.cluster import cluster, score_all
from graphify.export import to_html, to_json
from graphify.extract import collect_files, extract
from graphify.report import generate

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "toolkit" / "graphify-out"
CODE_PATHS = ["app/map", "server/storm", "server/buildings", "server/geocode.ts", "server/toolkit", "app/components/MapView.tsx"]

# Words a person uses for each runtime kind, put into labels so a plain question finds the source.
KIND_WORDS = {
    "basemap": "Street map tiles (basemap)",
    "imagery": "Aerial photo imagery",
    "geocoder": "Address search geocoder",
    "buildings": "Building footprints index",
    "storm_reports": "Storm reports (hail, wind, tornado)",
    "storm_history": "Storm report history",
    "storm_radar": "Radar hail estimate (MESH)",
    "storm_warnings": "Live weather warnings and alerts",
    "storm_outlooks": "Storm forecast outlooks",
    "city_records": "City permits and parcels records",
}

# Catalogue sections whose APIs could stand in for a runtime kind: an inference from the section's subject, so INFERRED.
SECTION_KINDS = {
    "Geocoding": ["geocoder"],
    "Weather": ["storm_reports", "storm_warnings", "storm_outlooks", "storm_radar"],
    "Environment": ["storm_reports"],
    "Government": ["city_records"],
    "Open Data": ["city_records", "buildings"],
    "Transportation": ["basemap"],
    "Photography": ["imagery"],
}


def slug(text: str) -> str:
    return re.sub(r"[^\w]+", "_", text.casefold()).strip("_")


class Graph:
    def __init__(self) -> None:
        self.nodes: dict[str, dict] = {}
        self.edges: list[dict] = []
        self._seen: set[tuple[str, str, str]] = set()

    def node(self, nid: str, label: str, source_file: str, kind: str, **attrs) -> str:
        if nid not in self.nodes:
            self.nodes[nid] = {"id": nid, "label": label, "file_type": "concept", "source_file": source_file, "source_location": None,
                               "source_url": attrs.pop("source_url", None), "captured_at": None, "author": None, "contributor": None,
                               "toolkit_kind": kind, **attrs}
        return nid

    def edge(self, a: str, b: str, relation: str, source_file: str, confidence: str = "EXTRACTED", score: float = 1.0) -> None:
        """One edge per (source, target, relation): a fact stated many times is still one fact."""
        if (a, b, relation) in self._seen:
            return
        self._seen.add((a, b, relation))
        self.edges.append({"source": a, "target": b, "relation": relation, "confidence": confidence, "confidence_score": score,
                           "source_file": source_file, "source_location": None, "weight": 1.0, "_origin": "semantic"})


def catalogue_rows(readme: Path):
    section = None
    for line in readme.read_text(encoding="utf-8").splitlines():
        h = re.match(r"^### (.+)$", line)
        if h:
            section = h.group(1).strip()
            continue
        m = re.match(r"^\| \[([^\]]+)\]\(([^)]+)\) \| (.*?) \| (.*?) \| (.*?) \| (.*?) \|", line)
        if m and section and not section.startswith("APIs Covered"):
            yield section, {"name": m.group(1).strip(), "url": m.group(2).strip(), "description": m.group(3).strip(),
                            "auth": m.group(4).strip().strip("`") or "No", "https": m.group(5).strip(), "cors": m.group(6).strip()}


def build(catalogue: Path | None) -> tuple[dict, dict]:
    reg = json.loads((ROOT / "toolkit/registry.json").read_text(encoding="utf-8"))
    src = json.loads((ROOT / "toolkit/sources.json").read_text(encoding="utf-8"))
    g = Graph()
    REG, SRC = "toolkit/registry.json", "toolkit/sources.json"

    hub = g.node("toolkit", "Toolkit (every outward tool)", REG, "hub")
    for status in ["using", "evaluating", "available", "idea", "rejected"]:
        g.edge(hub, g.node(f"status_{status}", f"Status: {status}", REG, "status"), "contains", REG)

    # Brain tool notes.
    for t in reg["tools"]:
        tid = g.node(f"tool_{slug(t['name'])}", t["name"], t["note"], "tool", status=t["status"], category=t["category"],
                     licence=t["licence"], cost=t["cost"], summary=t["summary"], brain_note=t["note"], source_url=t["url"],
                     aliases=t["aliases"])
        if t["category"]:
            cid = g.node(f"category_{slug(t['category'])}", f"Category: {t['category']}", REG, "category")
            g.edge(hub, cid, "contains", REG)
            g.edge(tid, cid, "references", t["note"])
        if t["status"]:
            g.edge(tid, f"status_{t['status']}", "references", t["note"])
        for product in t["used_in"] or []:
            pid = g.node(f"product_{slug(product)}", product, REG, "product")
            g.edge(tid, pid, "used_in", t["note"])
        for trade in t["trades"] or []:
            if trade.startswith("any"):
                continue
            g.edge(tid, g.node(f"trade_{slug(trade)}", f"Trade: {trade}", REG, "trade"), "applies_to_trade", t["note"])

    # Brain skill, skill pack, connector and repo notes.
    skills_hub = g.node("skills_and_repos", "Skills, connectors and repos", REG, "category")
    g.edge(hub, skills_hub, "contains", REG)
    for s in reg["skills_and_repos"]:
        sid = g.node(f"note_{slug(s['note'])}", s["name"], s["note"], s["type"] or "note", summary=s["summary"], brain_note=s["note"])
        g.edge(skills_hub, sid, "contains", s["note"])

    # The map's code, by graphify's AST pass.
    code_files: list[Path] = []
    for p in CODE_PATHS:
        path = ROOT / p
        code_files.extend(collect_files(path) if path.is_dir() else [path])
    ast = extract(code_files, cache_root=OUT.parent, root=ROOT)
    ast_ids = {n["id"] for n in ast["nodes"]}

    # Runtime sources: the kind, the order, the brain note, and the exact constant in the code.
    runtime_hub = g.node("runtime", "Runtime sources (the app calls these)", SRC, "hub")
    g.edge(hub, runtime_hub, "contains", SRC)
    rooftec = g.node("product_rooftec", "Rooftec", REG, "product")
    for kind, words in src["kinds"].items():
        g.edge(runtime_hub, g.node(f"kind_{kind}", f"Map needs {KIND_WORDS.get(kind, kind)}: {words}", SRC, "kind"), "contains", SRC)
    by_kind: dict[str, list[dict]] = {}
    for s in src["sources"]:
        by_kind.setdefault(s["kind"], []).append(s)
        place = "first choice" if s["order"] == 1 else f"fallback {s['order'] - 1}"
        label = f"{KIND_WORDS.get(s['kind'], s['kind'])} source, {place}: {s['name']} ({s['status'].replace('_', ' ')})"
        rid = g.node(f"source_{slug(s['id'])}", label, SRC, "runtime_source",
                     status=s["status"], endpoint=s["endpoint"], credit=s["credit"], refresh=s["refresh"], if_down=s["if_down"],
                     stores=s["stores"], licence=s["licence"], source_url=s["endpoint"])
        g.edge(rid, f"kind_{s['kind']}", "implements", SRC)
        g.edge(rid, rooftec, "used_in", SRC)
        g.edge(rid, f"tool_{slug(s['brain_note'])}", "references", SRC)
        for screen in s["used_by"]:
            g.edge(rid, g.node(f"screen_{slug(screen)}", f"Screen: {screen}", SRC, "screen"), "shares_data_with", SRC)
        for ref_key in ("code", "fields_code", "credit_code"):
            ref = s.get(ref_key)
            if not ref:
                continue
            stem = slug(re.sub(r"\.(ts|tsx|json)$", "", ref["module"]))
            target = f"{stem}_{slug(ref['export'])}" if ref.get("export") else stem
            if target not in ast_ids:
                target = stem if stem in ast_ids else None
            if target:
                g.edge(rid, target, "calls" if ref_key == "code" else "references", SRC)
    for kind, items in by_kind.items():
        items.sort(key=lambda s: s["order"])
        for a, b in zip(items, items[1:]):
            g.edge(f"source_{slug(a['id'])}", f"source_{slug(b['id'])}", "falls_back_to", SRC)

    # The public-apis catalogue: listed, not vetted.
    catalogue_count = 0
    if catalogue:
        CAT = f"{catalogue.parent.name}/{catalogue.name}"
        cat_hub = g.node("catalogue", "Catalogue: public-apis (listed, not vetted)", CAT, "hub")
        g.edge(hub, cat_hub, "contains", CAT)
        for section, row in catalogue_rows(catalogue):
            sec = g.node(f"catalogue_section_{slug(section)}", f"Catalogue: {section}", CAT, "category")
            g.edge(cat_hub, sec, "contains", CAT)
            for kind in SECTION_KINDS.get(section, []):
                g.edge(sec, f"kind_{kind}", "conceptually_related_to", CAT, "INFERRED", 0.65)
            aid = g.node(f"api_{slug(section)}_{slug(row['name'])}", row["name"], CAT, "catalogue_api", status="catalogue (not vetted)",
                         summary=row["description"], auth=row["auth"], https=row["https"], cors=row["cors"], source_url=row["url"])
            g.edge(aid, sec, "references", CAT)
            catalogue_count += 1

    extraction = {"nodes": ast["nodes"] + list(g.nodes.values()), "edges": ast["edges"] + g.edges, "hyperedges": [],
                  "input_tokens": 0, "output_tokens": 0}
    files = {"code": [str(f.relative_to(ROOT)) for f in code_files], "document": [REG, SRC] + ([f"{catalogue.parent.name}/{catalogue.name}"] if catalogue else [])}
    detection = {"total_files": len(files["code"]) + len(files["document"]), "total_words": 0, "files": files, "skipped_sensitive": [],
                 "scan_root": str(ROOT)}
    stats = {"tools": len(reg["tools"]), "skills_and_repos": len(reg["skills_and_repos"]), "runtime_sources": len(src["sources"]),
             "catalogue_apis": catalogue_count, "code_nodes": len(ast["nodes"])}
    return extraction, {"detection": detection, "stats": stats}


def label_community(G, members: list[str]) -> str:
    kinds: dict[str, int] = {}
    for nid in members:
        d = G.nodes[nid]
        key = d.get("category") or d.get("toolkit_kind") or ("code" if d.get("file_type") == "code" else "other")
        if d.get("toolkit_kind") == "catalogue_api":
            key = "catalogue"
        kinds[key] = kinds.get(key, 0) + 1
    top = max(kinds.items(), key=lambda kv: kv[1])[0]
    return {"code": "Map code", "catalogue": "Catalogue APIs", "runtime_source": "Runtime sources", "tool": "Tools"}.get(top, str(top))[:40]


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--catalogue", type=Path, help="the public-apis README.md (optional)")
    ap.add_argument("--no-viz", action="store_true")
    a = ap.parse_args()
    if a.catalogue and not a.catalogue.is_file():
        print(f"toolkit graph: no catalogue at {a.catalogue}", file=sys.stderr)
        return 2
    OUT.mkdir(parents=True, exist_ok=True)
    extraction, meta = build(a.catalogue.resolve() if a.catalogue else None)
    G = build_from_json(extraction, root=ROOT)
    if G.number_of_nodes() == 0:
        print("toolkit graph: empty", file=sys.stderr)
        return 1
    communities = cluster(G)
    cohesion = score_all(G, communities)
    labels = {cid: f"{label_community(G, m)} {cid}" for cid, m in communities.items()}
    gods = god_nodes(G)
    surprises = surprising_connections(G, communities)
    questions = suggest_questions(G, communities, labels)
    if not to_json(G, communities, str(OUT / "graph.json"), force=True, community_labels=labels):
        print("toolkit graph: graph.json not written", file=sys.stderr)
        return 1
    report = generate(G, communities, cohesion, labels, gods, surprises, meta["detection"], {"input": 0, "output": 0}, str(ROOT),
                      suggested_questions=questions)
    (OUT / "GRAPH_REPORT.md").write_text(report, encoding="utf-8")
    (OUT / "toolkit_stats.json").write_text(json.dumps(meta["stats"], indent=2) + "\n", encoding="utf-8")
    if not a.no_viz:
        to_html(G, communities, str(OUT / "graph.html"), community_labels=labels)
    s = meta["stats"]
    print(f"toolkit graph: {G.number_of_nodes()} nodes, {G.number_of_edges()} edges, {len(communities)} communities "
          f"({s['tools']} tools, {s['skills_and_repos']} skill and repo notes, {s['runtime_sources']} runtime sources, "
          f"{s['catalogue_apis']} catalogue APIs, {s['code_nodes']} code nodes) -> {OUT.relative_to(ROOT)}/")
    return 0


if __name__ == "__main__":
    sys.exit(main())
