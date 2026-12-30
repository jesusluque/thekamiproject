// Small touches of the interface the stylesheet can't do alone: a slider's fill up to its value (--p, used by
// app.css for the red part of the track), kept as it moves and when a panel draws new sliders.
const fill = (r) => { const lo = +r.min || 0, hi = +(r.max || 100), v = +r.value; r.style.setProperty("--p", `${hi > lo ? ((v - lo) / (hi - lo)) * 100 : 0}%`); };
const all = (root) => root.querySelectorAll?.('input[type="range"]').forEach(fill);
addEventListener("input", (e) => { if (e.target.matches?.('input[type="range"]')) fill(e.target); }, true);
new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) { if (n.matches('input[type="range"]')) fill(n); else all(n); } })
  .observe(document.body, { childList: true, subtree: true });
all(document);
