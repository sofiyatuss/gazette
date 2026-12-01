#!/usr/bin/env node
/*
 * Turns the EVALUATE web game into a Kindle-friendly copy that lives inside the Gazette app.
 *
 *   node kindleize-evaluate.js evaluate-source.html evaluate.html
 *
 * What it changes (the game itself, its cases and data are untouched):
 *  - JavaScript is rewritten to ES5, so the Kindle's older app engine can run it, and checked with a parser.
 *  - Small polyfills are added for the few newer functions the game uses (Object.assign, Array.from, Set…).
 *  - CSS variables are filled in, and every colour becomes a high-contrast grey for e-ink.
 *  - Animations and transitions are switched off; flexbox gets fallbacks for older engines.
 *  - Web fonts and the offline service worker are removed (everything is already on the Kindle).
 *  - A "‹ Gazette" button is added so you can get back to the paper.
 * Needs the `typescript` package (and optionally `acorn` for the ES5 check).
 */
"use strict";
const fs = require("fs");
const path = require("path");

function need(name) {
  const tries = [name, "/opt/npm-tools/node_modules/" + name, "/opt/node-tools/node_modules/" + name];
  for (const t of tries) { try { return require(t); } catch (e) { /* next */ } }
  return null;
}
const ts = need("typescript");
const acorn = need("acorn");
if (!ts) { console.error("Please install TypeScript first:  npm install typescript"); process.exit(1); }

const [src, outFile] = process.argv.slice(2);
if (!src || !outFile) { console.error("usage: node kindleize-evaluate.js evaluate-source.html evaluate.html"); process.exit(1); }
let html = fs.readFileSync(src, "utf8");

// ---------------------------------------------------------------- JavaScript → ES5
// Old engines don't know look-behind in regular expressions: rewrite  .split(/(?<=X)Y/)
html = html.replace(/\.split\(\/\(\?<=([^)]+)\)([^/]*)\/\)/g,
  (m, behind, rest) => `.replace(/(${behind})${rest}/g, '$1\\u0000').split('\\u0000')`);
// e-ink redraws the whole screen on every change: tick the Neurdle countdown once a minute, not every second
html = html.replace(/setInterval\(tick, 1000\)/g, "setInterval(tick, 60000)");
let n = 0, problems = 0;
html = html.replace(/<script>([\s\S]*?)<\/script>/g, (whole, code) => {
  n++;
  const out = ts.transpileModule(code, {
    compilerOptions: { target: ts.ScriptTarget.ES5, downlevelIteration: true, removeComments: false,
      module: ts.ModuleKind.None, alwaysStrict: false, noImplicitUseStrict: true }
  }).outputText;
  if (acorn) {
    try { acorn.parse(out, { ecmaVersion: 5 }); }
    catch (e) { problems++; console.error(`script ${n}: not ES5 after conversion: ${e.message}`); }
  }
  // "</script" inside a string would end the tag early
  return "<script>" + out.replace(/<\/script/gi, "<\\/script") + "</script>";
});
console.log(`JavaScript: ${n} scripts converted to ES5` + (acorn ? `, ${problems} problems` : " (no ES5 check: acorn missing)"));

// ---------------------------------------------------------------- CSS
function hexToRgb(h) {
  h = h.replace("#", "");
  if (h.length === 3 || h.length === 4) h = h.split("").map(c => c + c).join("");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
// Pastels become white or very light grey, mid tones mid grey, inks black: readable on e-ink.
function eink(r, g, b) {
  const L = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  let v;
  if (L >= 0.86) v = 255;
  else if (L >= 0.74) v = 235;
  else if (L >= 0.6) v = 200;
  else if (L >= 0.45) v = 140;
  else if (L >= 0.3) v = 70;
  else v = 0;
  const x = v.toString(16).padStart(2, "0");
  return "#" + x + x + x;
}
function greyColours(css) {
  css = css.replace(/#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\b/g, m => eink.apply(null, hexToRgb(m)));
  css = css.replace(/rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)\s*(?:[,/]\s*([\d.]+%?)\s*)?\)/g, (m, r, g, b, a) => {
    const gr = eink(+r, +g, +b);
    if (a === undefined) return gr;
    const v = parseInt(gr.slice(1, 3), 16);
    return `rgba(${v},${v},${v},${a})`;
  });
  return css;
}

function resolveVars(css) {
  const vars = {};
  css.replace(/:root\s*\{([\s\S]*?)\}/g, (m, body) => {
    body.replace(/(--[\w-]+)\s*:\s*([^;]+);/g, (mm, k, v) => { vars[k] = v.trim(); });
  });
  const sub = s => {
    for (let i = 0; i < 8 && /var\(/.test(s); i++) {
      s = s.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^()]*(?:\([^()]*\))?[^()]*))?\)/g,
        (m, k, fb) => (vars[k] !== undefined ? vars[k] : (fb !== undefined ? fb.trim() : "initial")));
    }
    return s;
  };
  for (const k of Object.keys(vars)) vars[k] = sub(vars[k]);
  return sub(css);
}

// Adds fallbacks in front of modern declarations, so older engines keep something sensible.
function fallbacks(css) {
  return css.replace(/([^{}]*)\{([^{}]*)\}/g, (whole, selector, body) => {
    const sel = selector.trim();
    const extra = [];
    const isColumn = /flex-direction\s*:\s*column/.test(body);
    const gapM = body.match(/(?:^|;)\s*(?:row-)?gap\s*:\s*([\d.]+(?:px|rem|em))/);
    const isGrid = /display\s*:\s*(inline-)?grid/.test(body);
    const isFlex = /display\s*:\s*(inline-)?flex/.test(body);
    // older engines ignore "gap": give the children a margin instead
    if (gapM && sel && !sel.startsWith("@") && (isGrid || isFlex)) {
      const parts = sel.split(",").map(x => x.trim() + " > *").join(", ");
      if (isGrid || isColumn) extra.push(`${parts} { margin-bottom: ${gapM[1]}; }`);
      else extra.push(`${parts} { margin-right: 6px; margin-bottom: 6px; }`);
    }
    const decls = body.split(";");
    const wraps = /flex-wrap\s*:\s*wrap/.test(body);
    const out = [];
    for (let d of decls) {
      const m = d.match(/^\s*([\w-]+)\s*:\s*([\s\S]+?)\s*$/);
      if (!m) { out.push(d); continue; }
      const prop = m[1], val = m[2];
      if (prop === "display" && /^(inline-)?flex\b/.test(val)) {
        if (isColumn) out.push(" display:block", " width:100%");   // a column is just stacking: plain blocks do that
        else if (!wraps) out.push(` display:-webkit-${val.startsWith("inline") ? "inline-box" : "box"}`);
        out.push(` display:-webkit-${val}`);
      }
      if (prop === "display" && /^(inline-)?grid\b/.test(val)) out.push(" display:block");
      if (prop === "flex-direction" && /column/.test(val)) out.push(" -webkit-box-orient:vertical");
      if (prop === "align-items") {
        const map = { center: "center", "flex-start": "start", start: "start", "flex-end": "end", end: "end", stretch: "stretch", baseline: "baseline" };
        if (map[val]) out.push(" -webkit-box-align:" + map[val]);
        out.push(" -webkit-align-items:" + val);
      }
      if (prop === "justify-content") {
        const map = { center: "center", "space-between": "justify", "flex-start": "start", start: "start", "flex-end": "end", end: "end" };
        if (map[val]) out.push(" -webkit-box-pack:" + map[val]);
        out.push(" -webkit-justify-content:" + val);
      }
      if (prop === "flex") {
        const g = parseFloat(val);
        if (!isNaN(g)) out.push(" -webkit-box-flex:" + g);
        out.push(" -webkit-flex:" + val);
      }
      // padding-block / margin-inline and friends → longhands
      const logical = prop.match(/^(padding|margin)-(block|inline)$/);
      if (logical) {
        const parts = val.split(/\s+/);
        const a = parts[0], b = parts[1] || parts[0];
        const sides = logical[2] === "block" ? ["top", "bottom"] : ["left", "right"];
        out.push(` ${logical[1]}-${sides[0]}:${a}`, ` ${logical[1]}-${sides[1]}:${b}`);
        continue;
      }
      if (/\b(max|min|clamp)\(|env\(/.test(val)) {
        // simple fallback: the first plain length in the value
        const first = val.replace(/env\([^,]+,\s*([^)]+)\)/g, "$1").match(/-?[\d.]+(px|rem|em|vh|vw|%)/);
        if (first) out.push(` ${prop}:${first[0]}`);
      }
      if (/calc\(/.test(val)) out.push(` ${prop}:${val.replace(/calc\(/g, "-webkit-calc(")}`);
      out.push(d);
    }
    return selector + "{" + out.join(";") + "}" + (extra.length ? "\n" + extra.join("\n") : "");
  });
}

const KINDLE_CSS = `
/* ---- Kindle / e-ink adjustments ---- */
*, *::before, *::after { -webkit-animation: none !important; animation: none !important;
  -webkit-transition: none !important; transition: none !important; }
[hidden] { display: none !important; }
html, body { background: #fff !important; background-image: none !important; }
.stage { padding: 8px !important; min-height: 0 !important; }
body, button, input, select, textarea { font-family: Georgia, "Bookerly", serif; }
svg { shape-rendering: crispEdges; }
.scene-box .scene { display: block; width: 100%; }
#gz-back { position: fixed; top: 6px; left: 6px; z-index: 9999; background: #000; color: #fff;
  font: bold 16px Georgia, serif; padding: 8px 12px; border: 0; text-decoration: none; }
.stage { padding-top: 48px !important; }
`;

let styleCount = 0;
html = html.replace(/<style>([\s\S]*?)<\/style>/g, (whole, css) => {
  styleCount++;
  css = resolveVars(css);
  css = greyColours(css);
  css = fallbacks(css);
  return "<style>" + css + KINDLE_CSS + "</style>";
});
console.log(`CSS: ${styleCount} stylesheet(s) converted`);
// colours set inside JavaScript (sprite palettes, inline styles) also go grey
html = html.replace(/(<script>[\s\S]*?<\/script>)/g, s => greyColours(s));

// ---------------------------------------------------------------- page tweaks
html = html.replace(/<link[^>]+fonts\.(googleapis|gstatic)\.com[^>]*>\s*/g, "");
html = html.replace(/<link[^>]+rel="(manifest|icon|apple-touch-icon)"[^>]*>\s*/g, "");
const POLYFILLS = fs.readFileSync(path.join(__dirname, "kindle-polyfills.js"), "utf8");
html = html.replace(/<head>/i, '<head>\n<script src="file:///mnt/us/mesquito/polyfill.min.js"></script>\n' +
  "<script>" + POLYFILLS + "</script>");
html = html.replace(/<body([^>]*)>/i, '<body$1>\n<a id="gz-back" href="index.html">‹ Gazette</a>');

fs.writeFileSync(outFile, html);
console.log(`Wrote ${outFile} (${Math.round(html.length / 1024)} KB)`);
if (problems) process.exit(2);
