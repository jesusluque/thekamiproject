// Sharing one object: its own address (/o/<id>, a page with only that object and its controls) and its package as a
// ZIP made here in the page from the files the site serves, with the licence and the trademark notice inside.

const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export function crc32(b) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

const TEXT = /\.(usda|json|txt|md|mtlx|ies|csv)$/i;
async function deflate(b) {
  if (typeof CompressionStream === "undefined") return null;
  return new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer());
}

/** A ZIP (no ZIP64: under 4 GB) of [{name, data: Uint8Array}], as a Blob. Text is compressed, pictures are stored. */
export async function zip(files, date = new Date()) {
  const enc = new TextEncoder(), parts = [], dir = [];
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  const day = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  let at = 0, dirBytes = 0;
  for (const f of files) {
    const name = enc.encode(f.name), packed = TEXT.test(f.name) ? await deflate(f.data) : null, body = packed || f.data;
    const head = (sig, central) => {
      const v = new DataView(new ArrayBuffer(central ? 46 : 30));
      let o = 0; const u16 = (x) => { v.setUint16(o, x, true); o += 2; }, u32 = (x) => { v.setUint32(o, x, true); o += 4; };
      u32(sig); if (central) u16(20);
      u16(20); u16(0x0800); u16(packed ? 8 : 0); u16(time); u16(day); u32(crc); u32(body.length); u32(f.data.length); u16(name.length); u16(0);
      if (central) { u16(0); u16(0); u16(0); u32(0); u32(at); }
      return new Uint8Array(v.buffer);
    };
    const crc = crc32(f.data), local = head(0x04034b50, false), central = head(0x02014b50, true);
    parts.push(local, name, body); dir.push(central, name);
    at += local.length + name.length + body.length; dirBytes += central.length + name.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, dirBytes, true); end.setUint32(16, at, true);
  return new Blob([...parts, ...dir, new Uint8Array(end.buffer)], { type: "application/zip" });
}

export const shareUrl = (id, origin = location.origin) => `${origin}/o/${encodeURIComponent(id)}`;

/** What goes in: not the maker's own reports (data/, unless the USD names the file), test results or local MCP config. */
export function shareFiles(files, usda) {
  return files.filter((f) => !/^(renders\/|mcp\.json$|twin_test\.json$)|\.usdz$/.test(f) && (!f.startsWith("data/") || usda.includes(f)));
}

/** Whose model it is when it was made from someone else's: {attribution, license, url} from the USD (twin:attribution,
 *  twin:license, twin:source:url, on the root or its Function), or null: kami's own work. */
export function creditOf(L, root) {
  const v = (n) => (L.str(root, n) || L.str(`${root}/Function`, n) || "").trim(), url = v("twin:source:url");
  const c = { attribution: v("twin:attribution"), license: v("twin:license"), url: /^https?:\/\//i.test(url) ? url : "" };
  return c.attribution || c.license || c.url ? c : null;
}

function creditText(id, name, url, c) {
  return `${name} (${id})
${url}

THIS MODEL IS BASED ON WORK BY OTHERS
Attribution: ${c.attribution || "see the source"}
Licence:     ${c.license || "see the source"}
Source:      ${c.url || "see README_EN.txt"}
Changes: converted to a kami object (joints, physics, logic and documentation added). Keep this attribution, the
licence and this note of the changes when you share it.

kami is an independent project with no commercial purpose, not affiliated with, sponsored by or endorsed by the authors of the source or the
brands portrayed. No rights over any trademark, logo, trade dress, registered design or patent are granted.
All copyrights in material by others (photographs, logos, artwork, texts, ROMs, software) belong to their own authors.

kami's own additions (physics data, documentation): CC BY 4.0, "${name}" from kami (thekamiproject) by jesus luque
  https://creativecommons.org/licenses/by/4.0/
Logic scripts inside the USD (twin:script:*): MIT, copyright (c) 2026 jesus luque
  https://opensource.org/license/mit
Full text: ${new URL("/license.html", url).href}

Provided as is, without warranty.
`;
}

export function licenceText(id, name, url, credit = null) {
  if (credit) return creditText(id, name, url, credit);
  return `${name} (${id})
${url}

THE PRODUCT BELONGS TO ITS OWN BRAND
This model portrays a real product. Its name, logos, brand and design belong to their respective owners and are used
only to identify the object. kami is an independent project with no commercial purpose, not affiliated with, sponsored by or endorsed by them.
No rights over any trademark, logo, trade dress, registered design or patent are granted.
All copyrights in material by others (photographs, logos, artwork, texts, ROMs, software) belong to their own authors.

LICENCE
Model (kami's own work: geometry, materials, physics data, documentation): CC BY 4.0
  https://creativecommons.org/licenses/by/4.0/
  Credit: "${name}" from kami (thekamiproject) by jesus luque, CC BY 4.0
Logic scripts inside the USD (twin:script:*): MIT, copyright (c) 2026 jesus luque
  https://opensource.org/license/mit
Material by others (logos, printed artwork, pieces cut from photographs, ROMs) keeps its own terms; pieces cut from
CC BY-SA photographs stay under CC BY-SA. The sources are listed in README_EN.txt.
Full text: ${new URL("/license.html", url).href}

Provided as is, without warranty.
`;
}

/** The object's package as {blob, name}. `say` hears the progress. */
export async function packObject(id, name, say = () => {}, credit = null) {
  const get = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(`${u}: ${r.status}`); return new Uint8Array(await r.arrayBuffer()); };
  const r = await fetch(`/api/files?id=${encodeURIComponent(id)}`);
  if (!r.ok) throw new Error(`no package ${id}`);
  const root = `${id}.usda`, all = (await r.json()).files, usda = await get(`/pkg/${id}/${root}`);
  const list = shareFiles(all, new TextDecoder().decode(usda)), out = new Array(list.length);
  let done = 0, next = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (next < list.length) {
      const i = next++, f = list[i];
      out[i] = { name: `${id}/${f}`, data: f === root ? usda : await get(`/pkg/${id}/${f.split("/").map(encodeURIComponent).join("/")}`) };
      say(`Downloading ${++done} of ${list.length} files…`);
    }
  }));
  // a physics declaration that flexo keeps outside the USD: without it the object would lose it
  const ph = await fetch(`/flexo/physics/${id}.json`).then((x) => (x.ok ? x.text() : "")).catch(() => "");
  if (ph.trim() && ph.trim() !== "{}") out.push({ name: `${id}/twin_physics.json`, data: new TextEncoder().encode(ph) });
  out.push({ name: `${id}/LICENSE.txt`, data: new TextEncoder().encode(licenceText(id, name, shareUrl(id), credit)) });
  say("Making the ZIP…");
  return { blob: await zip(out), name: `${id}.zip`, files: out.length };
}
