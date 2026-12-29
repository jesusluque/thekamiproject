# SPDX-License-Identifier: GPL-3.0-or-later
"""kami's engine: a Node process (engine/engine.mjs) spoken to in JSON lines."""
import glob
import json
import os
import shutil
import stat
import subprocess
import sys
import tempfile
import threading

HERE = os.path.dirname(os.path.abspath(__file__))
MIN_NODE = 20


class KamiError(Exception):
    pass


def find_node(chosen=""):
    """Node: the one chosen in the preferences, the one shipped with the add-on, or the computer's own."""
    exe = "node.exe" if os.name == "nt" else "node"
    home = os.path.expanduser("~")
    own = os.path.join(HERE, "node", exe)
    if os.path.isfile(own) and os.name != "nt" and not os.access(own, os.X_OK):
        os.chmod(own, os.stat(own).st_mode | stat.S_IXUSR)
    # a program opened from the desktop does not see the shell's PATH: the usual places are tried too
    tries = [chosen, own, shutil.which("node") or "", "/opt/homebrew/bin/node", "/usr/local/bin/node", "/usr/bin/node",
             os.path.join(os.environ.get("ProgramFiles", r"C:\Program Files"), "nodejs", "node.exe")]
    tries += sorted(glob.glob(os.path.join(home, ".nvm", "versions", "node", "*", "bin", "node")), reverse=True)
    return next((t for t in tries if t and os.path.isfile(t)), "")


class Engine:
    def __init__(self):
        self.p = None
        self.n = 0
        self.got = {}
        self.cv = threading.Condition()
        self.log = os.path.join(tempfile.gettempdir(), f"kami_blender_{os.getpid()}.log")

    @property
    def alive(self):
        return self.p is not None and self.p.poll() is None

    def start(self, node, packages):
        if self.alive:
            return self.call("hello", packages=packages)
        exe = find_node(node)
        if not exe:
            raise KamiError("Node.js was not found. Install it (nodejs.org, version 20 or later) or set its path in the add-on's preferences")
        flags = subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0
        self.got = {}
        with open(self.log, "w", encoding="utf-8") as err:
            self.p = subprocess.Popen([exe, os.path.join(HERE, "engine", "engine.mjs")], stdin=subprocess.PIPE,
                                      stdout=subprocess.PIPE, stderr=err, cwd=HERE, creationflags=flags)
        threading.Thread(target=self._read, args=(self.p,), daemon=True).start()
        r = self.call("hello", timeout=20, packages=packages)
        if int(r["node"].lstrip("v").split(".")[0]) < MIN_NODE:
            self.stop()
            raise KamiError(f"Node.js {r['node']} is too old: version {MIN_NODE} or later is needed")
        return r

    def _read(self, p):
        for line in p.stdout:
            try:
                r = json.loads(line)
            except ValueError:
                continue
            with self.cv:
                self.got[r.get("id")] = r
                self.cv.notify_all()
        with self.cv:
            self.cv.notify_all()

    def send(self, method, **args):
        """Ask without waiting: the request's number, for `take`."""
        if not self.alive:
            raise KamiError(f"kami's engine is not running{self.tail()}")
        self.n += 1
        try:
            self.p.stdin.write((json.dumps({"id": self.n, "method": method, "args": args}) + "\n").encode())
            self.p.stdin.flush()
        except OSError as e:
            raise KamiError(f"kami's engine stopped{self.tail()}") from e
        return self.n

    def take(self, i):
        """(True, result) once the answer is here, else (False, None)."""
        with self.cv:
            r = self.got.pop(i, None)
        if r is None:
            if not self.alive:
                raise KamiError(f"kami's engine stopped{self.tail()}")
            return False, None
        if "error" in r:
            raise KamiError(r["error"])
        return True, r["result"]

    def call(self, method, timeout=300, **args):
        i, p = self.send(method, **args), self.p
        with self.cv:
            if not self.cv.wait_for(lambda: i in self.got or p.poll() is not None, timeout):
                raise KamiError(f"{method}: no answer in {timeout} s")
        return self.take(i)[1]

    def tail(self):
        try:
            with open(self.log, encoding="utf-8", errors="replace") as f:
                t = f.read()[-400:].strip()
            return f": {t}" if t else ""
        except OSError:
            return ""

    def stop(self):
        p, self.p = self.p, None
        if p and p.poll() is None:
            p.stdin.close()
            try:
                p.wait(3)
            except subprocess.TimeoutExpired:
                p.kill()


ENGINE = Engine()
