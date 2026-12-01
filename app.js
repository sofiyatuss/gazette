/* Sofi's Gazette: Kindle app.
   Plain ES5 (no arrow functions, no fetch, no promises) so it runs in the Kindle's old browser engine.
   Saves everything with localStorage, so it keeps working with no wifi. */
(function () {
  "use strict";

  // ------------------------------------------------------------ storage
  var memory = {};
  function load(key, fallback) {
    try {
      var v = window.localStorage.getItem(key);
      if (v) { return JSON.parse(v); }
    } catch (e) {
      if (memory[key]) { return JSON.parse(memory[key]); }
    }
    return fallback;
  }
  function save(key, value) {
    var s = JSON.stringify(value);
    memory[key] = s;
    try { window.localStorage.setItem(key, s); } catch (e) { /* in-memory only */ }
  }

  // ------------------------------------------------------------ helpers
  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;")
      .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function pad(n) { return n < 10 ? "0" + n : "" + n; }
  function todayKey(d) {
    d = d || new Date();
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }
  var DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  var MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August",
    "September", "October", "November", "December"];
  function parseKey(k) { var p = k.split("-"); return new Date(+p[0], +p[1] - 1, +p[2], 12); }
  function longDate(k) {
    var d = parseKey(k);
    return DAYS[d.getDay()] + " " + d.getDate() + " " + MONTHS[d.getMonth()] + " " + d.getFullYear();
  }
  function shortDate(k) {
    var d = parseKey(k);
    return DAYS[d.getDay()].slice(0, 3) + " " + d.getDate() + " " + MONTHS[d.getMonth()].slice(0, 3);
  }
  function dayNumber(k) { return Math.round((parseKey(k) - new Date(2026, 0, 1, 12)) / 86400000); }
  function clamp(x) { return Math.max(0, Math.min(100, x)); }
  function on(id, fn) { var el = $(id); if (el) { el.onclick = fn; } }

  // Size everything from the screen width, so it looks the same on every Kindle model.
  function setScale() {
    var w = window.innerWidth || document.documentElement.clientWidth || 600;
    var h = window.innerHeight || document.documentElement.clientHeight || 800;
    var base = Math.round(Math.min(w, h * 0.78) / 26);
    document.body.style.fontSize = Math.max(14, base) + "px";
  }

  // ------------------------------------------------------------ edition
  var edition = null;
  var netState = "idle"; // idle | loading | ok | offline

  function newer(a, b) { // is a newer than b?
    if (!b) { return true; }
    if (!a) { return false; }
    return (a.generated || a.date) > (b.generated || b.date);
  }

  function initEdition() {
    var cached = load("gz_edition", null);
    var bundled = window.GAZETTE_EDITION || null;
    edition = newer(bundled, cached) ? bundled : cached;
  }

  function refresh() {
    var url = window.GAZETTE_CONFIG && window.GAZETTE_CONFIG.editionUrl;
    if (!url) { return; }
    netState = "loading";
    if (screen === "front") { renderFront(); }
    var xhr = new XMLHttpRequest();
    var finished = false;
    function done(ok) {
      if (finished) { return; }
      finished = true;
      netState = ok ? "ok" : "offline";
      if (screen === "front") { renderFront(); }
    }
    try {
      xhr.open("GET", url + (url.indexOf("?") < 0 ? "?" : "&") + "t=" + new Date().getTime(), true);
      xhr.timeout = 15000;
      xhr.onreadystatechange = function () {
        if (xhr.readyState !== 4) { return; }
        if (xhr.status === 200) {
          try {
            var data = JSON.parse(xhr.responseText);
            if (data && data.sections) {
              if (newer(data, edition) || !edition) { edition = data; }
              save("gz_edition", edition);
              done(true);
              return;
            }
          } catch (e) { /* fall through */ }
        }
        done(false);
      };
      xhr.ontimeout = function () { done(false); };
      xhr.onerror = function () { done(false); };
      xhr.send();
      setTimeout(function () { done(false); }, 16000);
    } catch (e) { done(false); }
  }

  // ------------------------------------------------------------ the bird
  // Plop the pigeon, round and chubby. 1 = black, 2 = dark grey, 3 = light grey, . = white. One drawing per mood.
  var SPRITES = {
   "normal": [
    "...........1..........",
    "..........1.1.........",
    "........11111.........",
    "......113333311.......",
    ".....13333333331......",
    "....1333333333331.....",
    "...13333333311.331....",
    "...13333333311.331....",
    "..1333333333111333111.",
    "..133333333333333311..",
    "..13111333333332231...",
    "..11222132333333231...",
    ".1112222122......31...",
    "11.1122213.......1....",
    ".1.131113........1....",
    "....13333.......1.....",
    ".....13333.....1......",
    "......1133...11.......",
    "........11111.........",
    "........1....1........",
    ".......111..111......."
   ],
   "happy": [
    "...........1..........",
    "..........1.1.........",
    "........11111.........",
    "......113333311.......",
    ".....13333333331......",
    "....1333333333331.....",
    "...133333333313331....",
    "...133333333131331....",
    "..1333333331333133111.",
    "..133333333333333311..",
    "..13111333333332231...",
    "..11222132333333231...",
    ".1112222122......31...",
    "11.1122213.......1....",
    ".1.131113........1....",
    "....13333.......1.....",
    ".....13333.....1......",
    "......1133...11.......",
    "........11111.........",
    "........1....1........",
    ".......111..111......."
   ],
   "asleep": [
    "...........1......11..",
    "..........1.1......1..",
    "........11111.....11..",
    "......113333311.......",
    ".....13333333331......",
    "....1333333333331.....",
    "...133333333333331....",
    "...133333333333331....",
    "..1333333331333133111.",
    "..133333333311133311..",
    "..13111333333332231...",
    "..11222132333333231...",
    ".1112222122......31...",
    "11.1122213.......1....",
    ".1.131113........1....",
    "....13333.......1.....",
    ".....13333.....1......",
    "......1133...11.......",
    "........11111.........",
    "........1....1........",
    ".......111..111......."
   ],
   "hungry": [
    "...........1..........",
    "..........1.1.........",
    "........11111.........",
    "......113333311.......",
    ".....13333333331......",
    "....1333333333331.....",
    "...13333333311.331..1.",
    "...13333333311.331.1..",
    "..13333333331113331...",
    "..133333333333333311..",
    "..13111333333332231.1.",
    "..11222132333333231...",
    ".1112222122......31...",
    "11.1122213.......1....",
    ".1.131113........1....",
    "....13333.......1.....",
    ".....13333.....1......",
    "......1133...11.......",
    "........11111.........",
    "........1....1........",
    ".......111..111......."
   ],
   "sad": [
    "...........1..........",
    "..........1.1.........",
    "........11111.........",
    "......113333311.......",
    ".....13333313331......",
    "....1333333313331.....",
    "...13333333311.331....",
    "...13333333311.331....",
    "..1333333333111333111.",
    "..133333333333333311..",
    "..13111333333323331...",
    "..11222132333333331...",
    ".1112222122......31...",
    "11.1122213.......1....",
    ".1.131113........1....",
    "....13333.......1.....",
    ".....13333.....1......",
    "......1133...11.......",
    "........11111.........",
    "........1....1........",
    ".......111..111......."
   ]
  };
  function sprite(face) {
    var rows = SPRITES[face] || SPRITES.normal, g = [], y, x;
    for (y = 0; y < rows.length; y++) {
      g.push([]);
      for (x = 0; x < rows[y].length; x++) { var ch = rows[y].charAt(x); g[y].push(ch === "1" ? 1 : ch === "2" ? 2 : ch === "3" ? 3 : 0); }
    }
    return g;
  }

  function spriteHtml(face, cell) {
    var g = sprite(face), out = ['<table class="px">'], y, x, c;
    for (y = 0; y < g.length; y++) {
      out.push("<tr>");
      for (x = 0; x < g[y].length; x++) {
        c = g[y][x] === 1 ? "#000" : g[y][x] === 2 ? "#777" : g[y][x] === 3 ? "#ccc" : "#fff";
        out.push('<td style="width:' + cell + "px;height:" + cell + "px;background:" + c + '"></td>');
      }
      out.push("</tr>");
    }
    out.push("</table>");
    return out.join("");
  }

  var bird;
  function newBird() {
    return { name: "", born: todayKey(), berries: 3, full: 70, mood: 70, energy: 80, asleep: false,
      tick: new Date().getTime(), diary: [], lastEntry: "" };
  }

  function addDiary(text) {
    bird.diary.unshift({ d: todayKey(), t: text });
    if (bird.diary.length > 25) { bird.diary.length = 25; }
  }

  var MORNING = [
    "{n} woke early and watched the light come up.",
    "{n} tidied the nest and found an old seed. A good start.",
    "{n} practised her cooing. It needs work.",
    "{n} spent the morning looking out of the window.",
    "{n} found a breadcrumb and carried it around proudly.",
    "{n} sat very still and thought about clouds.",
    "{n} strutted to the edge of the page and back again."
  ];

  function tickBird() {
    var now = new Date().getTime();
    var hours = Math.min(72, Math.max(0, (now - bird.tick) / 3600000));
    if (bird.asleep) {
      bird.full = clamp(bird.full - 1.5 * hours);
      bird.energy = clamp(bird.energy + 12 * hours);
      bird.mood = clamp(bird.mood - 0.5 * hours);
      if (bird.energy >= 100 && hours > 0) { bird.asleep = false; }
    } else {
      bird.full = clamp(bird.full - 3 * hours);
      bird.mood = clamp(bird.mood - 2 * hours - (bird.full < 20 ? 2 * hours : 0));
      bird.energy = clamp(bird.energy - 4 * hours);
      if (bird.energy <= 0) { bird.asleep = true; }
    }
    bird.tick = now;
    var t = todayKey();
    if (bird.name && bird.lastEntry !== t) {
      bird.lastEntry = t;
      var line;
      if (bird.full < 20) { line = "{n} is hungry and keeps looking at the berry tin."; }
      else if (bird.mood < 25) { line = "{n} was a little lonely. Some company would help."; }
      else { line = MORNING[dayNumber(t) % MORNING.length]; }
      addDiary(line.replace("{n}", bird.name));
    }
    save("gz_bird", bird);
  }

  function face() {
    if (bird.asleep) { return "asleep"; }
    if (bird.full < 25) { return "hungry"; }
    if (bird.mood < 25) { return "sad"; }
    if (bird.mood > 70 && bird.full > 50) { return "happy"; }
    return "normal";
  }
  function words() {
    return {
      full: bird.full > 70 ? "Full" : bird.full > 40 ? "Content" : bird.full > 15 ? "Peckish" : "Hungry",
      mood: bird.mood > 70 ? "Cheerful" : bird.mood > 40 ? "Calm" : bird.mood > 15 ? "Mopey" : "Lonely",
      energy: bird.asleep ? "Asleep" : bird.energy > 60 ? "Wide awake" : bird.energy > 30 ? "Drowsy" : "Exhausted"
    };
  }

  // ------------------------------------------------------------ feather (daily word game)
  function answerFor(k) {
    var n = window.FEATHER_WORDS.length, step = 53, d = dayNumber(k);
    return window.FEATHER_WORDS[(((d * step) % n) + n) % n];
  }
  function scoreGuess(guess, answer) {
    var res = ["miss", "miss", "miss", "miss", "miss"], left = {}, i, ch;
    for (i = 0; i < 5; i++) {
      if (guess.charAt(i) === answer.charAt(i)) { res[i] = "hit"; }
      else { ch = answer.charAt(i); left[ch] = (left[ch] || 0) + 1; }
    }
    for (i = 0; i < 5; i++) {
      ch = guess.charAt(i);
      if (res[i] !== "hit" && left[ch]) { res[i] = "near"; left[ch]--; }
    }
    return res;
  }
  var game;
  function loadGame() {
    var t = todayKey();
    game = load("gz_feather", null);
    if (!game || game.date !== t) {
      game = { date: t, guesses: [], current: "", done: false, won: false, berries: 0 };
      save("gz_feather", game);
    }
  }

  // ------------------------------------------------------------ EVALUATE (lives in the evaluate/ folder)
  function neurdleToday() {
    var t = todayKey(), i, key, data, day;
    try {
      for (i = 0; i < window.localStorage.length; i++) {
        key = window.localStorage.key(i);
        if (/^evaluate\.v\d+\.progress$/.test(key)) {
          data = JSON.parse(window.localStorage.getItem(key));
          day = data && data.neurdle && data.neurdle.days && data.neurdle.days[t];
          if (day) { return day; }
        }
      }
    } catch (e) { /* no storage */ }
    return null;
  }
  function payNeurdle() {
    var day = neurdleToday(), t = todayKey();
    if (!day || !day.done || bird.neurdlePaid === t || !bird.name) { return; }
    var n = day.solved ? Math.max(1, 6 - (day.revealed || 5)) : 1;
    bird.neurdlePaid = t;
    bird.berries += n;
    addDiary(day.solved ? bird.name + " watched you crack the Neurdle with " + (day.revealed || 5) + " clue" + (day.revealed === 1 ? "" : "s") + "." :
      bird.name + " thought today's Neurdle was a tricky one too.");
    save("gz_bird", bird);
  }

  // ------------------------------------------------------------ screens
  var screen = "front";
  var app;

  function show(name) {
    screen = name;
    window.scrollTo(0, 0);
    if (name === "front") { renderFront(); }
    else if (name === "feather") { renderFeather(""); }
    else if (name === "bird") { renderBird(""); }
    else { renderSection(name); }
  }

  function renderFront() {
    if (!bird.name) { renderNaming(); return; }
    var t = todayKey(), h = [];
    h.push('<div class="masthead"><p class="edition">' + esc(longDate(t)) + "</p>");
    h.push('<div class="title">' + esc(edition ? edition.title : "Sofi's Gazette") + "</div>");
    h.push('<p class="tagline">' + esc(edition ? edition.tagline : "") + "</p></div>");
    h.push('<div class="double"></div>');

    var st;
    if (netState === "loading") { st = "Fetching today's edition…"; }
    else if (!edition) { st = "<b>No edition yet.</b> Connect to wifi and tap Refresh."; }
    else if (edition.date === t) {
      st = (netState === "offline" ? "<b>Offline</b> · " : "") + "Today's edition" +
        (edition.generated ? ", printed " + esc(edition.generated.slice(11, 16)) : "");
    } else {
      st = "<b>Saved edition from " + esc(shortDate(edition.date)) + "</b> · connect to wifi for today's";
    }
    h.push('<p class="status">' + st + ' · <button class="plain" id="refresh">' +
      (netState === "loading" ? "refreshing…" : "Refresh") + "</button></p>");

    if (edition) {
      h.push('<p class="label">Inside today</p><div class="toc">');
      for (var i = 0; i < edition.sections.length; i++) {
        var s = edition.sections[i], lead = "";
        if (s.articles && s.articles.length) { lead = s.articles[0].title; }
        else if (s.facts && s.facts.length) { lead = s.facts[0].value || s.facts[0].text || ""; }
        h.push('<div class="tocrow" id="sec-' + i + '"><span class="go">›</span><span class="n">' +
          esc(s.name) + '</span><span class="h">' + esc(lead.length > 70 ? lead.slice(0, 68) + "…" : lead) + "</span></div>");
      }
      h.push("</div>");
    }

    var w = words(), fstat;
    if (!game.done) { fstat = game.guesses.length ? "In progress: " + game.guesses.length + " of 6 guesses" : "Today's word is waiting"; }
    else if (game.won) { fstat = "Solved in " + game.guesses.length + " · won " + game.berries + " berr" + (game.berries === 1 ? "y" : "ies"); }
    else { fstat = "Not today. The word was " + answerFor(t).toUpperCase(); }

    var cell = Math.round(parseInt(document.body.style.fontSize, 10) * 0.15);
    h.push('<table class="tiles"><tr><td class="l"><div class="tile" id="go-feather"><div class="n">Feather ›</div><div class="d">' +
      esc(fstat) + '</div></td><td class="r"><div class="tile" id="go-bird"><div class="sprite">' + spriteHtml(face(), cell) +
      '</div><div class="n">' + esc(bird.name) + ' ›</div><div class="d">' + esc(w.full) + "<br/>" + esc(w.mood) + "<br/>" +
      bird.berries + " berr" + (bird.berries === 1 ? "y" : "ies") + "</div></div></td></tr></table>");
    var nd = neurdleToday(), nstat;
    if (!nd || (!nd.done && !(nd.guesses && nd.guesses.length))) { nstat = "Today's Neurdle is waiting"; }
    else if (!nd.done) { nstat = "Neurdle in progress"; }
    else if (nd.solved) { nstat = "Neurdle solved with " + (nd.revealed || 5) + " clue" + (nd.revealed === 1 ? "" : "s"); }
    else { nstat = "Neurdle done for today"; }
    h.push('<div class="tile evaluate" id="go-evaluate"><span class="n">EVALUATE ›</span> <span class="d">' + esc(nstat) + "</span></div>");
    app.innerHTML = h.join("");

    if (edition) {
      for (var j = 0; j < edition.sections.length; j++) {
        (function (k) { on("sec-" + k, function () { show(k); }); })(j);
      }
    }
    on("go-feather", function () { show("feather"); });
    on("go-bird", function () { show("bird"); });
    on("go-evaluate", function () { window.location.href = "evaluate/index.html"; });
    on("refresh", function () { refresh(); });
  }

  function renderNaming() {
    app.innerHTML = '<div class="masthead"><div class="title">Hello.</div></div><div class="double"></div>' +
      '<div class="bigsprite">' + spriteHtml("happy", Math.round(parseInt(document.body.style.fontSize, 10) * 0.45)) + "</div>" +
      '<p style="text-align:center">A little pigeon has moved into your Gazette.<br/>What would you like to call her?</p>' +
      '<p style="text-align:center"><input class="name" id="name" maxlength="14" value="Plop"/></p>' +
      '<p style="text-align:center"><button class="solid" id="ok">That\'s her name</button></p>';
    on("ok", function () {
      var n = ($("name").value || "").replace(/^\s+|\s+$/g, "") || "Plop";
      bird.name = n;
      addDiary(n + " moved into the Gazette and looked around approvingly.");
      bird.lastEntry = todayKey();
      save("gz_bird", bird);
      show("front");
    });
  }

  // --- reader: a section as pages you tap through
  var pageNo = 0, pageCount = 1;

  function sectionHtml(s) {
    var h = [], i, j, a;
    h.push('<div class="kicker">' + esc(s.name) + '</div><div class="blurb">' + esc(s.blurb) + "</div>");
    if (s.facts) {
      for (i = 0; i < s.facts.length; i++) {
        var f = s.facts[i];
        h.push('<p class="label">' + esc(f.label) + "</p>");
        if (f.value) { h.push('<div class="fact-value">' + esc(f.value) + "</div>"); }
        if (f.meta) { h.push('<div class="fact-meta">' + esc(f.meta) + "</div>"); }
        if (f.text) { h.push("<p>" + esc(f.text) + "</p>"); }
      }
    }
    if (s.articles) {
      for (i = 0; i < s.articles.length; i++) {
        a = s.articles[i];
        if (i > 0) { h.push('<div class="sep"></div>'); }
        h.push("<h2>" + esc(a.title) + '</h2><p class="byline">' + esc(a.source) + "</p>");
        if (a.body && a.body.length) {
          for (j = 0; j < a.body.length; j++) {
            var para = a.body[j], verse = para.indexOf("\n") >= 0;
            h.push("<p" + (verse ? ' class="verse"' : "") + ">" + esc(para).replace(/\n/g, "<br/>") + "</p>");
          }
        } else if (a.summary) { h.push("<p>" + esc(a.summary) + "</p>"); }
      }
    }
    if (s.briefs && s.briefs.length) {
      h.push('<div class="sep"></div><p class="label">' + esc(s.briefs_title || "In brief") + "</p>");
      for (i = 0; i < s.briefs.length; i++) {
        a = s.briefs[i];
        h.push('<p class="brief"><b>' + esc(a.title) + "</b>" + (a.summary ? " " + esc(a.summary) : "") +
          ' <span class="src">' + esc(a.source) + "</span></p>");
      }
    }
    if (!s.facts && !(s.articles && s.articles.length) && !(s.briefs && s.briefs.length)) {
      h.push("<p>Nothing came in for this section today.</p>");
    }
    h.push('<p class="end">— end of section —</p>');
    return h.join("");
  }

  function renderSection(idx) {
    var s = edition.sections[idx];
    var next = idx + 1 < edition.sections.length ? edition.sections[idx + 1].name : "Front page";
    app.innerHTML =
      '<div class="bar"><button class="plain back" id="back">‹ Front page</button><span class="where">' +
      (idx + 1) + " of " + edition.sections.length + "</span></div>" +
      '<div class="pager" id="pager"><div class="pager-inner" id="inner">' + sectionHtml(s) + "</div></div>" +
      '<div class="nav"><button class="prev" id="prev">‹ Back</button><button class="next solid" id="next">Next ›</button>' +
      '<div class="count" id="count"></div></div>';

    var pager = $("pager"), inner = $("inner");
    var fs = parseInt(document.body.style.fontSize, 10);
    var lineH = Math.round(fs * 1.4);
    var avail = (window.innerHeight || 800) - $("pager").offsetTop - $("count").parentNode.offsetHeight - Math.round(fs * 1.4);
    var step = Math.max(lineH * 5, Math.floor(avail / lineH) * lineH);
    pager.style.height = step + "px";
    pageCount = Math.max(1, Math.ceil(inner.offsetHeight / step));
    pageNo = 0;

    function draw() {
      inner.style.top = (-pageNo * step) + "px";
      $("count").innerHTML = "Page " + (pageNo + 1) + " of " + pageCount;
      $("next").innerHTML = pageNo + 1 < pageCount ? "Next ›" : esc(next) + " ›";
      $("prev").innerHTML = pageNo > 0 ? "‹ Back" : "‹ Front";
    }
    function fwd() {
      if (pageNo + 1 < pageCount) { pageNo++; draw(); }
      else if (idx + 1 < edition.sections.length) { show(idx + 1); }
      else { show("front"); }
    }
    function bwd() {
      if (pageNo > 0) { pageNo--; draw(); } else { show("front"); }
    }
    on("next", fwd);
    on("prev", bwd);
    on("back", function () { show("front"); });
    // Tap the right two-thirds of the text to turn the page, the left third to go back, like a book.
    pager.onclick = function (e) {
      var x = e.clientX || 0, w = window.innerWidth || 600;
      if (x < w / 3) { bwd(); } else { fwd(); }
    };
    draw();
  }

  // --- feather
  var ROWS = ["qwertyuiop", "asdfghjkl", "zxcvbnm"];

  function renderFeather(message) {
    var t = todayKey(), answer = answerFor(t), h = [], r, c, letters = {}, i;
    h.push('<div class="bar"><button class="plain back" id="back">‹ Front page</button><span class="where">' +
      esc(shortDate(t)) + "</span></div>");
    h.push('<div class="ftitle">Feather</div><div class="fsub">Find the five-letter word in six guesses</div>');
    h.push('<table class="grid">');
    for (r = 0; r < 6; r++) {
      var g = r < game.guesses.length ? game.guesses[r] : (r === game.guesses.length && !game.done ? game.current : "");
      var sc = r < game.guesses.length ? scoreGuess(g, answer) : null;
      h.push("<tr>");
      for (c = 0; c < 5; c++) {
        h.push('<td class="' + (sc ? sc[c] : "") + '">' + esc(g.charAt(c)) + "</td>");
        if (sc) {
          var ch = g.charAt(c), rank = { miss: 1, near: 2, hit: 3 };
          if (!letters[ch] || rank[sc[c]] > rank[letters[ch]]) { letters[ch] = sc[c]; }
        }
      }
      h.push("</tr>");
    }
    h.push("</table>");
    h.push('<div class="legend">Black: right spot · Dashed: in the word, wrong spot · Grey: not in the word</div>');
    h.push('<div class="msg" id="msg">' + esc(message) + "</div>");

    if (game.done) {
      h.push('<p style="text-align:center">' + (game.won ?
        "Solved! " + esc(bird.name) + " gets " + game.berries + " berr" + (game.berries === 1 ? "y" : "ies") + "." :
        "The word was <b>" + esc(answer.toUpperCase()) + "</b>. " + esc(bird.name) + " still gets a consolation berry.") + "</p>");
      h.push('<p style="text-align:center">A new word arrives tomorrow.</p>');
      h.push('<p style="text-align:center"><button class="solid" id="tobird">Go and see ' + esc(bird.name) + " ›</button></p>");
    } else {
      h.push('<div class="kb">');
      for (i = 0; i < ROWS.length; i++) {
        h.push('<div class="kbrow">');
        if (i === 2) { h.push('<span class="key wide" id="k-enter">Enter</span>'); }
        for (c = 0; c < ROWS[i].length; c++) {
          var L = ROWS[i].charAt(c);
          h.push('<span class="key ' + (letters[L] || "") + '" id="k-' + L + '">' + L + "</span>");
        }
        if (i === 2) { h.push('<span class="key wide" id="k-del">Delete</span>'); }
        h.push("</div>");
      }
      h.push("</div>");
    }
    app.innerHTML = h.join("");
    on("back", function () { show("front"); });
    on("tobird", function () { show("bird"); });
    if (!game.done) {
      for (i = 0; i < ROWS.length; i++) {
        for (c = 0; c < ROWS[i].length; c++) {
          (function (L) {
            on("k-" + L, function () {
              if (game.current.length < 5) { game.current += L; save("gz_feather", game); renderFeather(""); }
            });
          })(ROWS[i].charAt(c));
        }
      }
      on("k-del", function () { game.current = game.current.slice(0, -1); save("gz_feather", game); renderFeather(""); });
      on("k-enter", function () { submitGuess(answer); });
    }
  }

  function submitGuess(answer) {
    if (game.current.length < 5) { renderFeather("Five letters, please."); return; }
    game.guesses.push(game.current);
    var won = game.current === answer;
    game.current = "";
    if (won || game.guesses.length >= 6) {
      game.done = true;
      game.won = won;
      game.berries = won ? Math.max(1, 7 - game.guesses.length) : 1;
      bird.berries += game.berries;
      addDiary(won ? bird.name + " watched you solve Feather in " + game.guesses.length + " and bobbed her head approvingly." :
        bird.name + " sat with you through a hard Feather. Tomorrow's will be easier.");
      save("gz_bird", bird);
    }
    save("gz_feather", game);
    renderFeather(won ? "Lovely." : (game.done ? "" : ""));
  }

  // --- bird
  function renderBird(message) {
    tickBird();
    var w = words(), h = [], i, fs = parseInt(document.body.style.fontSize, 10);
    h.push('<div class="bar"><button class="plain back" id="back">‹ Front page</button><span class="where">Day ' +
      (dayNumber(todayKey()) - dayNumber(bird.born) + 1) + " together</span></div>");
    h.push('<div class="birdname">' + esc(bird.name) + '</div><p class="birdsub">the Gazette\'s pigeon</p>');
    h.push('<div class="bigsprite">' + spriteHtml(face(), Math.round(fs * 0.42)) + "</div>");
    h.push('<table class="stats"><tr><td><div class="k">Hunger</div><div class="v">' + w.full +
      '</div></td><td><div class="k">Mood</div><div class="v">' + w.mood +
      '</div></td><td><div class="k">Energy</div><div class="v">' + w.energy + "</div></td></tr></table>");
    h.push('<div class="msg">' + esc(message) + "</div>");
    h.push('<div class="actions"><button class="solid" id="feed">Feed a berry</button><button id="pet">Stroke</button><button id="sleep">' +
      (bird.asleep ? "Wake up" : "Tuck in") + "</button></div>");
    h.push('<p class="berries">' + bird.berries + " berr" + (bird.berries === 1 ? "y" : "ies") +
      " in the tin · win more with Feather and Neurdle</p>");
    h.push('<p class="label">Diary</p><div class="diary">');
    for (i = 0; i < Math.min(5, bird.diary.length); i++) {
      h.push('<p><span class="dd">' + esc(shortDate(bird.diary[i].d)) + "</span> " + esc(bird.diary[i].t) + "</p>");
    }
    h.push("</div>");
    app.innerHTML = h.join("");
    on("back", function () { show("front"); });
    on("feed", function () {
      var m;
      if (bird.asleep) { m = bird.name + " is asleep. Breakfast can wait."; }
      else if (bird.berries < 1) { m = "The tin is empty. Play Feather to win berries."; }
      else if (bird.full >= 95) { m = bird.name + " is too full for another one."; }
      else {
        bird.berries--; bird.full = clamp(bird.full + 30); bird.mood = clamp(bird.mood + 5);
        m = bird.name + " pecked up the berry very neatly.";
        if (bird.full >= 95) { addDiary(bird.name + " had a proper feast today."); }
      }
      save("gz_bird", bird); renderBird(m);
    });
    on("pet", function () {
      var m;
      if (bird.asleep) { m = bird.name + " fluffs up in her sleep."; bird.mood = clamp(bird.mood + 3); }
      else { bird.mood = clamp(bird.mood + 12); m = bird.mood >= 100 ? bird.name + " is as happy as a pigeon can be." : bird.name + " coos and leans into your finger."; }
      save("gz_bird", bird); renderBird(m);
    });
    on("sleep", function () {
      bird.asleep = !bird.asleep;
      var m = bird.asleep ? "Goodnight, " + bird.name + "." : bird.name + " blinks and stretches.";
      if (bird.asleep) { addDiary(bird.name + " was tucked in with a leaf for a blanket."); }
      save("gz_bird", bird); renderBird(m);
    });
  }

  // ------------------------------------------------------------ start
  function start() {
    app = $("app");
    setScale();
    bird = load("gz_bird", null) || newBird();
    if (bird.name === "Pip") { bird.name = "Plop"; save("gz_bird", bird); }
    tickBird();
    payNeurdle();
    loadGame();
    initEdition();
    show("front");
    refresh();
  }

  if (document.readyState === "complete" || document.readyState === "interactive") { start(); }
  else { window.onload = start; }
})();
