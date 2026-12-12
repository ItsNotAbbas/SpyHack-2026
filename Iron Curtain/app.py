"""Iron Curtain web app: sector overview dashboard and single-site reports."""
import json

from flask import Flask, render_template, request

import scanner

app = Flask(__name__)
app.jinja_env.globals |= {
    "defcon": scanner.defcon, "glossary": scanner.GLOSSARY, "word_pattern": scanner.WORD_PATTERN,
    "word_numbers": {word: list(scanner.GLOSSARY).index(term) for word, term in scanner.WORDS.items()},
}


def load_results():
    if not scanner.RESULTS_JSON.exists():
        return None
    return json.loads(scanner.RESULTS_JSON.read_text(encoding="utf-8"))


@app.get("/")
def overview():
    data = load_results()
    summary = scanner.summarise(data["sites"]) if data else None
    return render_template("overview.html", data=data, s=summary, checks=scanner.CHECKS, active="sectors")


@app.get("/site")
def site():
    target = request.args.get("url", "").strip()
    if not target:
        return render_template("site.html", report=None, target="", active="site")
    data = load_results()
    report = None
    if data and not request.args.get("rescan"):
        try:
            host = scanner.normalise_host(target)
            report = next((s for s in data["sites"] if s["host"] == host and s["score"] is not None), None)
        except ValueError:
            pass
    report = report or scanner.scan_site(target)
    summary = scanner.summarise(data["sites"]) if data else None
    sector_avg = summary["sector_avg"].get(report["sector"]) if summary and report["sector"] else None
    # From CHECKS, not the report: saved scans may hold older wording.
    risks = {c["id"]: c["risk"] for c in scanner.CHECKS}
    return render_template("site.html", report=report, target=target, sector_avg=sector_avg, risks=risks, active="site")


@app.get("/method")
def method():
    return render_template("method.html", checks=scanner.CHECKS, active="method")


if __name__ == "__main__":
    app.run(debug=True)
