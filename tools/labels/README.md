# Label fixes

Puts right the lettering (and the few flickering faces) of 57 Kami objects: prints that ran off their part, sank into it,
overlapped, stood off the common line, or lay in the same plane as another surface.

```sh
python fix.py <packages> <out> [--tools DIR] [id ...]
```

* `<packages>` holds one folder per object; it is only read. Corrected copies go to `<out>/<id>`.
* `--tools` is the folder with `twin_version.py`. Each copy gets a new patch version, content hash, `spec.json`, README and usdz.
* Needs Python with `pxr`, `numpy` and Pillow, and the macOS system fonts.
* Run it once, on the uncorrected package: moves are relative.

`FIXES` in `fix.py` has one entry per object. `plate_jvc.py` draws the rating plate of the JVC C-1455 after its photograph.
