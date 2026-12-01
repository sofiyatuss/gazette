/* Small polyfills for the Kindle's older app engine. Each one only runs if the feature is missing. */
(function () {
  var AP = Array.prototype, SP = String.prototype, OP = Object;
  if (!OP.assign) {
    OP.assign = function (t) {
      for (var i = 1; i < arguments.length; i++) {
        var s = arguments[i];
        if (s) { for (var k in s) { if (Object.prototype.hasOwnProperty.call(s, k)) { t[k] = s[k]; } } }
      }
      return t;
    };
  }
  if (!OP.values) { OP.values = function (o) { var r = []; for (var k in o) { if (Object.prototype.hasOwnProperty.call(o, k)) { r.push(o[k]); } } return r; }; }
  if (!OP.entries) { OP.entries = function (o) { var r = []; for (var k in o) { if (Object.prototype.hasOwnProperty.call(o, k)) { r.push([k, o[k]]); } } return r; }; }
  if (!AP.includes) { AP.includes = function (x) { for (var i = 0; i < this.length; i++) { if (this[i] === x || (x !== x && this[i] !== this[i])) { return true; } } return false; }; }
  if (!AP.find) { AP.find = function (f, t) { for (var i = 0; i < this.length; i++) { if (f.call(t, this[i], i, this)) { return this[i]; } } return undefined; }; }
  if (!AP.findIndex) { AP.findIndex = function (f, t) { for (var i = 0; i < this.length; i++) { if (f.call(t, this[i], i, this)) { return i; } } return -1; }; }
  if (!AP.fill) { AP.fill = function (v) { for (var i = 0; i < this.length; i++) { this[i] = v; } return this; }; }
  if (!SP.includes) { SP.includes = function (s, p) { return this.indexOf(s, p || 0) !== -1; }; }
  if (!SP.startsWith) { SP.startsWith = function (s, p) { p = p || 0; return this.substr(p, s.length) === s; }; }
  if (!SP.endsWith) { SP.endsWith = function (s) { return this.length >= s.length && this.substr(this.length - s.length) === s; }; }
  if (!SP.repeat) { SP.repeat = function (n) { var r = ""; for (var i = 0; i < n; i++) { r += this; } return r; }; }
  if (!SP.padStart) {
    SP.padStart = function (len, ch) {
      var s = String(this); ch = ch === undefined ? " " : String(ch);
      while (s.length < len) { s = ch + s; }
      return s.length > len ? s.slice(s.length - len) : s;
    };
  }
  if (!SP.trim) { SP.trim = function () { return this.replace(/^\s+|\s+$/g, ""); }; }

  // A minimal Set, good enough for de-duplicating lists of strings and ids.
  if (typeof window.Set !== "function") {
    var MiniSet = function (items) {
      this._v = [];
      this.size = 0;
      if (items) { for (var i = 0; i < items.length; i++) { this.add(items[i]); } }
    };
    MiniSet.prototype.add = function (x) { if (this._v.indexOf(x) < 0) { this._v.push(x); this.size = this._v.length; } return this; };
    MiniSet.prototype.has = function (x) { return this._v.indexOf(x) >= 0; };
    MiniSet.prototype["delete"] = function (x) { var i = this._v.indexOf(x); if (i >= 0) { this._v.splice(i, 1); this.size = this._v.length; return true; } return false; };
    MiniSet.prototype.clear = function () { this._v = []; this.size = 0; };
    MiniSet.prototype.forEach = function (f, t) { var v = this._v.slice(); for (var i = 0; i < v.length; i++) { f.call(t, v[i], v[i], this); } };
    MiniSet.prototype.values = function () { var v = this._v.slice(), i = 0; return { next: function () { return i < v.length ? { value: v[i++], done: false } : { value: undefined, done: true }; } }; };
    MiniSet.prototype.__mini = true;
    window.Set = MiniSet;
  }
  // Array.from that understands strings, array-likes and the Set above.
  var nativeFrom = Array.from;
  Array.from = function (src, fn, t) {
    var out = [];
    if (src && src.__mini) { out = src._v.slice(); }
    else if (nativeFrom) { return nativeFrom.call(Array, src, fn, t); }
    else if (src && typeof src.forEach === "function" && typeof src.length !== "number") { src.forEach(function (v) { out.push(v); }); }
    else if (src && src.length !== undefined) { for (var i = 0; i < src.length; i++) { out.push(typeof src === "string" ? src.charAt(i) : src[i]); } }
    return fn ? out.map(fn, t) : out;
  };

  var EP = window.Element && Element.prototype;
  if (EP) {
    if (!EP.matches) { EP.matches = EP.webkitMatchesSelector || function (s) { var m = (this.ownerDocument || document).querySelectorAll(s), i = m.length; while (--i >= 0 && m[i] !== this) { /* */ } return i > -1; }; }
    if (!EP.closest) { EP.closest = function (s) { var el = this; while (el && el.nodeType === 1) { if (el.matches(s)) { return el; } el = el.parentNode; } return null; }; }
    if (!EP.remove) { EP.remove = function () { if (this.parentNode) { this.parentNode.removeChild(this); } }; }
  }
  if (!window.requestAnimationFrame) { window.requestAnimationFrame = function (f) { return setTimeout(function () { f(Date.now()); }, 16); }; }
  if (!Date.now) { Date.now = function () { return new Date().getTime(); }; }
  if (!Number.isFinite) { Number.isFinite = function (x) { return typeof x === "number" && isFinite(x); }; }
  if (!Number.isInteger) { Number.isInteger = function (x) { return typeof x === "number" && isFinite(x) && Math.floor(x) === x; }; }
  if (!Math.trunc) { Math.trunc = function (x) { return x < 0 ? Math.ceil(x) : Math.floor(x); }; }
  if (!Math.sign) { Math.sign = function (x) { return x > 0 ? 1 : x < 0 ? -1 : +x; }; }

  // Older engines can't work out the height of an SVG that is only given a width.
  // Every half second, give such pictures the height their viewBox implies (does nothing on modern browsers).
  function fixSvgs() {
    var svgs = document.getElementsByTagName("svg");
    for (var i = 0; i < svgs.length; i++) {
      var el = svgs[i], vb = el.getAttribute("viewBox");
      if (!vb || el.getAttribute("height")) { continue; }
      var p = vb.split(/[\s,]+/), w = el.clientWidth || (el.parentNode && el.parentNode.clientWidth) || 0;
      if (!w || !+p[2]) { continue; }
      var want = Math.round(w * (+p[3]) / (+p[2]));
      var have = el.getBoundingClientRect ? el.getBoundingClientRect().height : 0;
      if (Math.abs(have - want) > 2) { el.style.height = want + "px"; }
    }
  }
  setInterval(fixSvgs, 500);
})();

