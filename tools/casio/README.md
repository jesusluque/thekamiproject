# Casio DW-5600E and F-91W

`write.py` turns the printed picture of the two displays into one mesh per segment and mark, and gives the watches the functions of Casio's guides (module 3229 and module 593).

    fab/.venv/bin/python -B tools/casio/write.py --out DIR [--flexo DIR] [casio_dw5600 casio_f91w]

It only reads `flexo/package/<id>` and writes `DIR/<id>`. `laws.py` holds the behaviour, `lcd.py` the shapes, `texts.py` the sentences and the examples, which run in Python and in JavaScript before anything is written.
