#!/usr/bin/env python3
"""Check what a visitor would trip over: links to pages that aren't here, and install
commands that fetch nothing, or somebody else's program. Needs only Python.

    python3 scripts/check_site.py
"""
import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SKIP = {"dist", "templates", ".git", "node_modules"}
# Pages left as they are on purpose: one kept as it was, and one draft for a site that has
# not been built, which nothing links to.
ARCHIVE = {"archive-front-door-quilt-studio.html", "pages/education.html"}
# Names that were on this site and are not ours, or do not exist.
WRONG = {
    r"@quilt/[a-z]+": "there is no @quilt scope of ours; the package is @superinstance/quilt-core",
    r"cargo install (quilt-rust|pincher|flux-core)\b": "not our crate; see the flagship's docs/packages.md",
    r"pip install (qgit|flux-runtime|plato-sdk)\b": "somebody else's package on PyPI",
    r"(npm install|npx) superinstance\b(?!-)": "somebody else's package on npm",
}


def pages():
    for p in sorted(ROOT.rglob("*")):
        rel = p.relative_to(ROOT)
        if p.suffix in (".html", ".md") and not SKIP & set(rel.parts) and rel.as_posix() not in ARCHIVE:
            yield rel, p.read_text(errors="replace")


def missing(rel, text):
    # Links built by a script are not links yet.
    text = re.sub(r"<script\b.*?</script>", "", text, flags=re.S | re.I)
    for link in re.findall(r'\bhref="([^"#?]+)', text):
        if re.match(r"[a-z][a-z0-9+.-]*:|//|[${']", link, re.I):
            continue
        base = ROOT if link.startswith("/") else (ROOT / rel).parent
        target = Path(os.path.normpath(base / link.lstrip("/")))
        if not (target.exists() or target.with_name(target.name + ".html").exists()):
            yield link


def main():
    bad, seen = [], 0
    for rel, text in pages():
        seen += 1
        if rel.suffix == ".html":
            bad += [f"{rel}: links to {l}, which isn't here" for l in sorted(set(missing(rel, text)))]
        for pattern, why in WRONG.items():
            bad += [f"{rel}: `{m[0]}`: {why}" for m in re.finditer(pattern, text)]
    print("\n".join(bad) or f"{seen} pages: every local link leads somewhere, and no install command leads astray.")
    return bool(bad)


if __name__ == "__main__":
    sys.exit(main())
