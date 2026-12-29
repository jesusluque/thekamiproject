"""Build the catalogue of kami packages (docs/CATALOG.md and docs/catalog.json) from a package folder.

    python3 tools/catalog.py /path/to/package-or-kami-models
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def first(rx: str, text: str, default: str = "") -> str:
    m = re.search(rx, text, re.M)
    return m.group(1).strip() if m else default


def entry(pkg: Path) -> dict | None:
    readme = pkg / "README_EN.txt"
    usda = pkg / f"{pkg.name}.usda"
    if not readme.is_file():
        return None
    text = readme.read_text(errors="replace")
    title = text.splitlines()[0]
    name = title.split(" -- ", 1)[1] if " -- " in title else title
    controls = re.search(r"^CONTROLS\n-+\n(.*?)\n\n", text, re.S | re.M)
    n_controls = len(re.findall(r"^\* ", controls.group(1), re.M)) if controls else 0
    ports, version = [], ""
    if usda.is_file():
        u = usda.read_text(errors="replace")
        ports = sorted(set(re.findall(r"twin:port:([a-z0-9_]+)", u)))
        version = first(r'twin:version = "([^"]+)"', u)
    size = first(r"^Overall size \(built\): \[([^\]]+)\]", text)
    return {
        "id": pkg.name,
        "name": name,
        "category": first(r"^Category: (.+)$", text),
        "size_mm": [float(x) for x in size.split(",")] if size else None,
        "mass_kg": float(first(r"^Mass .*?: ([0-9.]+) kg", text, "0") or 0) or None,
        "controls": n_controls,
        "ports": ports,
        "version": version or None,
        "utility": pkg.name.startswith("util_"),
        "cartridge": pkg.name.startswith("gb_cart_"),
    }


def main(src: Path) -> None:
    items = [e for p in sorted(src.iterdir()) if p.is_dir() and (e := entry(p))]
    (ROOT / "docs" / "catalog.json").write_text(json.dumps(items, indent=1, ensure_ascii=False) + "\n")
    cats: dict[str, list[dict]] = {}
    for e in items:
        key = "utility" if e["utility"] else ("cartridge" if e["cartridge"] else (e["category"] or "other"))
        cats.setdefault(key, []).append(e)
    lines = ["# Catálogo de objetos kami", "",
             f"{len(items)} paquetes USD. Generado con `tools/catalog.py`; los datos completos están en "
             "[catalog.json](catalog.json).", ""]
    lines += ["| Categoría | Objetos |", "|---|---|"] + [f"| {k} | {len(v)} |" for k, v in sorted(cats.items())] + [""]
    for k, v in sorted(cats.items()):
        lines += [f"## {k} ({len(v)})", "", "| id | Objeto | Controls | Ports | Versión |", "|---|---|---|---|---|"]
        for e in v:
            ports = ", ".join(f"`{p}`" for p in e["ports"][:6]) + (" …" if len(e["ports"]) > 6 else "")
            lines.append(f"| `{e['id']}` | {e['name'].replace('|', '/')} | {e['controls']} | {ports} | {e['version'] or ''} |")
        lines.append("")
    (ROOT / "docs" / "CATALOG.md").write_text("\n".join(lines))
    print(len(items), "packages;", {k: len(v) for k, v in cats.items()})


if __name__ == "__main__":
    main(Path(sys.argv[1]))
