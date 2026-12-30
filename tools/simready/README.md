# SimReady: what the parts do

NVIDIA's SimReady assets say which parts move and how far. They do not say that a pedal opens a lid. This folder adds that for the 528 objects with controls.

| File | What it does |
|---|---|
| `measure.py` | reads each package's joints and sizes into `geo/<id>.json` |
| `mech.py` | the mechanisms: push button, switch, trigger, motor, latch, pedal and lid, wheels that roll, needles, screws… |
| `recipes.py` | which mechanisms each kind of object has |
| `write.py` | writes the new function into the package (`<id>.usda`, `spec.json`, `mcp.json`, `README_EN.txt`) and runs its examples in Python and JavaScript |
| `check.py` | works every control and lists the ones that change nothing, the parts nothing moves and the parts that leave their limits |

```sh
P=/path/to/flexo/fab/.venv/bin/python
$P -B tools/simready/write.py --in IN --geo GEO --out OUT
$P -B tools/simready/check.py --in IN --geo GEO --out OUT
```

What a control does is our reading of the object, and the figures (speeds, times, pressures) are typical ones. Every package says so.

Two faults in the original joints are corrected: limits written in radians in fields that are in degrees, and shafts that stopped after half a turn.
