#!/usr/bin/env python3
"""The neon clock video, in two halves.

  neon_video.py requests [out.jsonl] [--fps 12] [--size 1280x720]
      writes the MCP requests for tools/mcp_session.ps1 (-Render): the clock is loaded, then every frame is
      operate/advance followed by one twin_view.
  neon_video.py editor [out.jsonl] [--fps 12] [--size 1920x1080]
      the same sequence in the Unreal editor (not -game): editor_setup lays the editor out (Kami console, the clock
      selected and framed), every change is a line typed into the Kami console, every frame is editor_capture.
  neon_video.py assemble answers.txt out.mp4 [--fps 12]
      takes mcp_session's answers, keeps the twin_view PNGs in order and joins them with ffmpeg.

Sequence (12 fps, 24 s): 10:08 at normal speed; 120x so the hands sweep about 20 minutes; the tube dims and comes
back; the tube off and on; the movement stopped and set to 12:00.
"""
import base64, json, os, subprocess, sys, tempfile

OBJ = "neon_clock_kami"


def requests(path, fps, w, h, view, editor=False):
    out, n = [], [0]

    def call(name, args):
        n[0] += 1
        out.append({"jsonrpc": "2.0", "id": n[0], "method": "tools/call", "params": {"name": name, "arguments": args}})

    def op(control, action, value=None):
        if editor:
            v = (1 if value else 0) if action == "toggle" else value
            call("editor_console", {"line": f"{OBJ}: set {control} {v:g}"})
            return
        a = {"object": OBJ, "control": control, "action": action}
        if value is not None:
            a["value" if action == "set" else "on"] = value
        call("operate", a)

    def frames(seconds, each=None):
        k = round(seconds * fps)
        for i in range(k):
            if each:
                each(i / max(k - 1, 1))
            call("advance", {"object": OBJ, "seconds": 1.0 / fps})
            if editor:
                call("editor_capture", {})
            else:
                call("twin_view", dict(view, width=w, height=h))

    n[0] += 1
    out.append({"jsonrpc": "2.0", "id": n[0], "method": "initialize", "params": {"protocolVersion": "2025-06-18"}})
    call("live", {"on": False})
    call("select_object", {"id": OBJ})
    if editor:
        call("editor_setup", {"object": OBJ, "width": w, "height": h})
    for c, v in (("set_h", 10), ("set_m", 8), ("set_s", 0), ("rate", 1), ("brightness", 0.8)):
        op(c, "set", v)
    op("neon", "toggle", True)
    op("running", "toggle", True)
    call("advance", {"object": OBJ, "seconds": 1})

    frames(3)                                                    # 10:08, normal speed
    op("rate", "set", 120)
    frames(10)                                                   # 120x: about 20 minutes
    op("rate", "set", 1)
    frames(4, lambda t: op("brightness", "set", round(0.8 - 0.7 * (1 - abs(2 * t - 1)) + 0.2 * t, 3)))  # dim, back
    op("neon", "toggle", False)
    frames(2)                                                    # tube off
    op("neon", "toggle", True)
    frames(2)                                                    # tube on
    op("running", "toggle", False)
    for c, v in (("set_h", 12), ("set_m", 0), ("set_s", 0)):
        op(c, "set", v)
    frames(3)                                                    # stopped at 12:00
    call("get_state", {"object": OBJ})
    with open(path, "w") as f:
        f.writelines(json.dumps(r) + "\n" for r in out)
    print(f"{path}: {len(out)} requests, {sum(1 for r in out if r.get('params', {}).get('name') in ('twin_view', 'editor_capture'))} frames")


def assemble(answers, mp4, fps):
    d = tempfile.mkdtemp(prefix="neon_frames_")
    k = 0
    for line in open(answers, encoding="utf-8", errors="replace"):
        if not line.startswith(">>"):
            continue
        try:
            m = json.loads(line.split(") ", 1)[1])
        except Exception:
            continue
        for c in m.get("result", {}).get("content", []):
            if c.get("type") == "image":
                open(os.path.join(d, f"f{k:05d}.png"), "wb").write(base64.b64decode(c["data"]))
                k += 1
    if not k:
        sys.exit("no frames in " + answers)
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(fps), "-i", os.path.join(d, "f%05d.png"),
                    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", "-movflags", "+faststart", mp4], check=True)
    print(f"{mp4}: {k} frames, {k / fps:.1f} s at {fps} fps (frames in {d})")


if __name__ == "__main__":
    a = sys.argv[1:]
    fps = int(a[a.index("--fps") + 1]) if "--fps" in a else 12
    if a and a[0] == "requests":
        w, h = map(int, (a[a.index("--size") + 1] if "--size" in a else "1280x720").split("x"))
        requests(a[1] if len(a) > 1 and not a[1].startswith("--") else "neon_video.jsonl", fps, w, h,
                 {"object": OBJ, "elevation": 8})
    elif a and a[0] == "editor":
        w, h = map(int, (a[a.index("--size") + 1] if "--size" in a else "1920x1080").split("x"))
        requests(a[1] if len(a) > 1 and not a[1].startswith("--") else "neon_editor.jsonl", fps, w, h, {}, editor=True)
    elif a and a[0] == "assemble":
        assemble(a[1], a[2], fps)
    else:
        sys.exit(__doc__)
