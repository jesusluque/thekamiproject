// Builds the project site (thekamiproject.org) from docs/ into deploy/site/public: copies every file and renders each
// .md as an .html page, as GitHub Pages did. Usage: npx -y -p marked@16 node deploy/site/build.mjs
import { cpSync, rmSync, readdirSync, readFileSync, writeFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { execSync } from "node:child_process";

const here = dirname(fileURLToPath(import.meta.url)), docs = join(here, "../../docs"), out = join(here, "public");
const bin = realpathSync(execSync("command -v marked").toString().trim());          // npx puts it on the PATH
const { marked } = await import(pathToFileURL(join(dirname(bin), "../lib/marked.esm.js")));

const esc = s => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const slug = s => s.toLowerCase().replace(/<[^>]+>|&\w+;/g, "").replace(/[^\p{L}\p{N}\s_-]/gu, "").trim().replace(/\s/g, "-");
const css = readFileSync(join(docs, "index.html"), "utf8").match(/:root \{[^\n]+\n[^\n]+/)[0];

rmSync(out, { recursive: true, force: true });
cpSync(docs, out, { recursive: true, filter: f => !/(CNAME|\.DS_Store)$/.test(f) });
for (const f of readdirSync(docs).filter(f => f.endsWith(".md"))) {
  const md = readFileSync(join(docs, f), "utf8"), title = (md.match(/^# (.+)$/m)?.[1] || f).replace(/[`*]/g, "");
  const body = marked.parse(md, { gfm: true })
    .replace(/<h([1-6])>(.*?)<\/h\1>/g, (_, n, t) => `<h${n} id="${slug(t)}">${t}</h${n}>`)
    .replace(/href="(?!https?:)([^":]+)\.md(#[^"]*)?"/g, 'href="$1.html$2"')
    .replace(/<pre><code class="language-mermaid">([\s\S]*?)<\/code><\/pre>/g, '<pre class="mermaid">$1</pre>')
    .replace(/<table>/g, '<div class="table"><table>').replace(/<\/table>/g, "</table></div>");
  const mermaid = body.includes('class="mermaid"') ? readFileSync(join(docs, "index.html"), "utf8").match(/<script type="module">[\s\S]*?<\/script>/)?.[0] || "" : "";
  writeFileSync(join(out, f.replace(/\.md$/, ".html")), `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · kami</title>
<style>
  ${css}
  * { box-sizing:border-box } body { margin:0; background:var(--bg); color:var(--ink); font:17px/1.6 -apple-system, "Segoe UI", Inter, system-ui, sans-serif }
  main { max-width:900px; margin:auto; padding:32px 24px 72px; overflow-wrap:break-word } a { color:var(--accent) } img { max-width:100%; border-radius:10px }
  h1,h2,h3 { line-height:1.2; letter-spacing:-.01em } h2 { margin-top:40px } code { font-size:.88em; background:var(--card); border-radius:4px; padding:1px 5px }
  pre { background:var(--card); border:1px solid var(--line); border-radius:10px; padding:16px; overflow-x:auto } pre code { padding:0 }
  .table { overflow-x:auto } table { border-collapse:collapse } td,th { border:1px solid var(--line); padding:6px 10px; text-align:left; vertical-align:top }
  blockquote { margin:16px 0; padding:0 16px; border-left:3px solid var(--accent) }
</style></head><body><main><p><a href="/">← kami</a></p>
${body}</main>
${mermaid}</body></html>
`);
}
console.log(readdirSync(out).join(" "));
