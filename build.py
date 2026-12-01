#!/usr/bin/env python3
"""Builds today's Gazette as a Kindle-friendly EPUB and (optionally) emails it.

Only uses Python's standard library, so it runs on GitHub Actions with no installs.

    python build.py            # write edition.json for the Kindle app
    python build.py --epub     # also build the ebook (gazette.epub)
    python build.py --send     # build, then email it to your Kindle
    python build.py --sample   # build an offline sample edition (no internet)
"""
import datetime as dt
import email.message
import email.utils
import html
import json
import math
import os
import re
import smtplib
import sys
import urllib.request
import uuid
import xml.etree.ElementTree as ET
import zipfile
from html.parser import HTMLParser
from pathlib import Path
from zoneinfo import ZoneInfo

HERE = Path(__file__).parent
CONFIG = json.loads((HERE / "settings.json").read_text(encoding="utf-8"))
UA = "Mozilla/5.0 (compatible; PersonalGazette/1.0)"
TIMEOUT = 20


# ----------------------------------------------------------------- fetching

def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
        return r.read()


def strip_tags(s):
    s = re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", s or "", flags=re.S | re.I)
    s = re.sub(r"<[^>]+>", " ", s)
    return re.sub(r"\s+", " ", html.unescape(s)).strip()


def parse_feed(raw):
    """Return [{title, link, summary, date}] from RSS or Atom bytes."""
    items = []
    root = ET.fromstring(raw)
    for el in root.iter():
        tag = el.tag.split("}")[-1]
        if tag not in ("item", "entry"):
            continue
        d = {}
        for ch in el:
            t = ch.tag.split("}")[-1]
            if t == "title":
                d["title"] = strip_tags(ch.text or "")
            elif t == "link":
                d["link"] = (ch.text or ch.get("href") or "").strip()
            elif t in ("description", "summary") and "summary" not in d:
                d["summary"] = strip_tags(ch.text or "")
            elif t in ("pubDate", "published", "updated") and "date" not in d:
                d["date"] = (ch.text or "").strip()
            elif t in ("encoded", "content") and ch.text:
                d["html"] = ch.text
        if d.get("title"):
            items.append(d)
    return items


class ParagraphGrabber(HTMLParser):
    """Collects <p> text, preferring paragraphs inside <article>."""
    SKIP = {"script", "style", "nav", "footer", "aside", "figure", "form", "header"}

    def __init__(self, min_len=70):
        super().__init__()
        self.min_len = min_len
        self.depth_article = 0
        self.skip = 0
        self.in_p = False
        self.buf = []
        self.article_ps, self.all_ps = [], []

    def handle_starttag(self, tag, attrs):
        if tag == "article":
            self.depth_article += 1
        elif tag in self.SKIP:
            self.skip += 1
        elif tag == "p" and not self.skip:
            self.in_p, self.buf = True, []
        elif tag == "br" and self.in_p:
            self.buf.append("\n")

    def handle_endtag(self, tag):
        if tag == "article":
            self.depth_article = max(0, self.depth_article - 1)
        elif tag in self.SKIP:
            self.skip = max(0, self.skip - 1)
        elif tag == "p" and self.in_p:
            self.in_p = False
            text = "\n".join(re.sub(r"[ \t\r\f\v]+", " ", line).strip()
                             for line in "".join(self.buf).split("\n")).strip()
            text = re.sub(r"\n{2,}", "\n", text)
            if len(text) >= self.min_len:
                self.all_ps.append(text)
                if self.depth_article:
                    self.article_ps.append(text)

    def handle_data(self, data):
        if self.in_p:
            self.buf.append(data)


JUNK = re.compile(r"(subscribe|sign up|newsletter|cookie|all rights reserved|"
                  r"follow us|advertis|click here|related:|image:|getty images)", re.I)


def full_text(url, max_paras=14):
    """Best-effort article body so you can read it offline. Falls back to []."""
    try:
        p = ParagraphGrabber()
        p.feed(fetch(url).decode("utf-8", "replace"))
        paras = p.article_ps if len(p.article_ps) >= 3 else p.all_ps
        paras = [x for x in paras if not JUNK.search(x)]
        return paras[:max_paras]
    except Exception as e:
        print(f"  (no full text for {url}: {e})")
        return []


def feed_items(urls):
    out = []
    for u in urls:
        try:
            out += [dict(i, source=source_name(u)) for i in parse_feed(fetch(u))]
        except Exception as e:
            print(f"  feed failed {u}: {e}")
    return out


def source_name(url):
    host = re.sub(r"^www\.|^feeds\.", "", url.split("/")[2])
    return {"bbci.co.uk": "BBC News", "neurosciencenews.com": "Neuroscience News",
            "sciencedaily.com": "ScienceDaily", "aeon.co": "Aeon",
            "psyche.co": "Psyche"}.get(host, host)


def interleave(items_by_feed_order):
    """Mix feeds so one source doesn't take every slot."""
    by_src = {}
    for i in items_by_feed_order:
        by_src.setdefault(i["source"], []).append(i)
    mixed, queues = [], list(by_src.values())
    while any(queues):
        for q in queues:
            if q:
                mixed.append(q.pop(0))
    seen, uniq = set(), []
    for i in mixed:
        key = i["title"].lower()[:60]
        if key not in seen:
            seen.add(key)
            uniq.append(i)
    return uniq


# ----------------------------------------------------------------- sections

def section_articles(key, full_count):
    cfg = CONFIG["sections"][key]
    items = interleave(feed_items(cfg["feeds"]))[: cfg["count"]]
    for n, it in enumerate(items):
        it["body"] = full_text(it["link"]) if n < full_count and it.get("link") else []
    return items


def parse_date(s):
    if not s:
        return None
    try:
        d = email.utils.parsedate_to_datetime(s)
    except Exception:
        try:
            d = dt.datetime.fromisoformat(s.replace("Z", "+00:00"))
        except Exception:
            return None
    return d if d.tzinfo else d.replace(tzinfo=dt.timezone.utc)


def post_body(item, max_paras=40):
    """Full text from the feed itself (Substack includes it), else from the web page."""
    if item.get("html"):
        p = ParagraphGrabber(min_len=1)
        p.feed(item["html"])
        paras = [x for x in p.all_ps if not JUNK.search(x) or len(x) > 300]
        if len(paras) >= 2:
            return paras[:max_paras]
    return full_text(item["link"]) if item.get("link") else []


SEEN = HERE / "seen.json"


def reading_room(today):
    cfg = CONFIG["sections"]["reading"]
    items = feed_items(cfg["feeds"])
    for sub in cfg.get("substacks", []):
        try:
            items += [dict(i, source=sub["name"]) for i in parse_feed(fetch(sub["feed"]))]
        except Exception as e:
            print(f"  substack failed {sub['name']}: {e}")
    seen = set(json.loads(SEEN.read_text()) if SEEN.exists() else [])
    now = dt.datetime.now(dt.timezone.utc)
    fresh_limit = now - dt.timedelta(days=cfg.get("fresh_days", 10))
    unseen = [i for i in items if i.get("link") and i["link"] not in seen]
    fresh = [i for i in unseen if (parse_date(i.get("date")) or now) >= fresh_limit]
    pool = fresh or unseen
    # newest first within each source; the source order rotates daily so everyone gets a turn
    by_src = {}
    for i in sorted(pool, key=lambda i: parse_date(i.get("date")) or now, reverse=True):
        by_src.setdefault(i["source"], []).append(i)
    names = sorted(by_src)
    if names:
        shift = (today.toordinal() * cfg["count"]) % len(names)
        names = names[shift:] + names[:shift]
    picks = []
    while len(picks) < cfg["count"] and any(by_src[n] for n in names):
        for n in names:
            if by_src[n] and len(picks) < cfg["count"]:
                picks.append(by_src[n].pop(0))
    for it in picks:
        it["body"] = post_body(it)
    if "--sample" not in sys.argv and picks:
        SEEN.write_text(json.dumps((list(seen) + [p["link"] for p in picks])[-300:], indent=0))
    return picks


def barca():
    tid = CONFIG["barca_espn_team_id"]
    events = []
    for league in ("esp.1", "uefa.champions", "esp.copa_del_rey"):
        url = f"https://site.api.espn.com/apis/site/v2/sports/soccer/{league}/teams/{tid}/schedule"
        for fixtures in ("", "?fixture=true"):
            try:
                data = json.loads(fetch(url + fixtures))
                events += data.get("events", [])
            except Exception as e:
                print(f"  espn {league}{fixtures} failed: {e}")
    games = {}
    for ev in events:
        try:
            comp = ev["competitions"][0]
            when = dt.datetime.fromisoformat(ev["date"].replace("Z", "+00:00"))
            teams = []
            for c in comp["competitors"]:
                sc = c.get("score")
                if isinstance(sc, dict):
                    sc = sc.get("displayValue")
                teams.append((c.get("homeAway"), c["team"]["displayName"], sc))
            teams.sort(key=lambda t: t[0] != "home")
            done = comp.get("status", ev.get("status", {})).get("type", {}).get("completed", False)
            league_name = ev.get("league", {}).get("name") or comp.get("type", {}).get("text") or ""
            games[ev["id"]] = dict(when=when, teams=teams, done=done, league=league_name)
        except Exception:
            continue
    now = dt.datetime.now(dt.timezone.utc)
    past = sorted([g for g in games.values() if g["done"]], key=lambda g: g["when"])
    future = sorted([g for g in games.values() if not g["done"] and g["when"] > now],
                    key=lambda g: g["when"])
    try:
        news = parse_feed(fetch("https://news.google.com/rss/search?q=%22FC+Barcelona%22&hl=en-GB&gl=GB&ceid=GB:en"))[:4]
        for n in news:  # Google titles end in " - Source"
            if " - " in n["title"]:
                n["title"], n["source"] = n["title"].rsplit(" - ", 1)
    except Exception as e:
        print(f"  barca news failed: {e}")
        news = []
    return dict(last=past[-1] if past else None, next=future[0] if future else None, news=news)


def horoscope():
    sign = CONFIG["horoscope_sign"]
    try:
        data = json.loads(fetch(
            f"https://horoscope-app-api.vercel.app/api/v1/get-horoscope/daily?sign={sign}&day=TODAY"))
        return data["data"]["horoscope_data"]
    except Exception as e:
        print(f"  horoscope failed: {e}")
        return None


def moon(today):
    """Moon phase from a known new moon (6 Jan 2000) and the synodic month."""
    days = (dt.datetime(today.year, today.month, today.day, 12) -
            dt.datetime(2000, 1, 6, 18, 14)).total_seconds() / 86400
    age = days % 29.530588853
    lit = round((1 - math.cos(2 * math.pi * age / 29.530588853)) / 2 * 100)
    names = [(1.0, "New Moon", "●"), (6.4, "Waxing Crescent", "☽"), (8.4, "First Quarter", "◑"),
             (13.8, "Waxing Gibbous", "◑"), (15.8, "Full Moon", "○"), (21.1, "Waning Gibbous", "◐"),
             (23.1, "Last Quarter", "◐"), (28.5, "Waning Crescent", "☾"), (29.6, "New Moon", "●")]
    for limit, name, sym in names:
        if age < limit:
            return dict(name=name, symbol=sym, lit=lit, age=round(age, 1))


# ----------------------------------------------------------------- rendering

def esc(s):
    return html.escape(s or "", quote=True)


def page(title, body):
    return f"""<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="en" xml:lang="en">
<head><title>{esc(title)}</title><link rel="stylesheet" type="text/css" href="style.css"/></head>
<body>
{body}
</body>
</html>"""


def kicker(name, blurb):
    return f'<p class="kicker">{esc(name)}</p><p class="blurb">{esc(blurb)}</p><hr class="rule"/>'


def article_html(it, lead=True):
    out = [f'<h2 class="{"head" if lead else "head small"}">{esc(it["title"])}</h2>',
           f'<p class="byline">{esc(it.get("source", ""))}</p>']
    paras = it.get("body") or []
    if paras:
        out += [f"<p>{esc(p).replace(chr(10), '<br/>')}</p>" for p in paras]
    elif it.get("summary"):
        out.append(f'<p>{esc(it["summary"])}</p>')
    if it.get("link"):
        out.append(f'<p class="more">Full story (needs wifi): <a href="{esc(it["link"])}">{esc(it.get("source") or "link")}</a></p>')
    return "\n".join(out)


def fmt_game(g, tz):
    when = g["when"].astimezone(tz)
    (_, home, hs), (_, away, as_) = g["teams"][0], g["teams"][1]
    if g["done"]:
        line = f"{home} {hs} – {as_} {away}"
    else:
        line = f"{home} vs {away}"
    return line, f'{g["league"]} · {when:%a %d %b, %H:%M}'


def render(edition, today, tz):
    s = CONFIG["sections"]
    pages = []  # (id, title, xhtml)

    # --- front page
    toc = []
    order = [("brain", s["brain"]["name"]), ("world", s["world"]["name"]),
             ("barca", "Barça"), ("stars", "The Stars"), ("reading", s["reading"]["name"])]
    for pid, name in order:
        first = ""
        if pid in ("brain", "world", "reading") and edition[pid]:
            first = edition[pid][0]["title"]
        elif pid == "barca" and edition["barca"]["next"]:
            first = "Next: " + fmt_game(edition["barca"]["next"], tz)[0]
        elif pid == "stars":
            first = f'{edition["moon"]["name"]} · your {CONFIG["horoscope_sign"]} reading'
        toc.append(f'<tr><td class="tocname"><a href="{pid}.xhtml">{esc(name)}</a></td>'
                   f'<td class="toclead">{esc(first)}</td></tr>')
    m = edition["moon"]
    front = f"""
<div class="masthead">
<p class="edition">No. {today.timetuple().tm_yday} · {today:%A %d %B %Y}</p>
<h1 class="title">{esc(CONFIG["title"])}</h1>
<p class="tagline">{esc(CONFIG["tagline"])}</p>
</div>
<hr class="double"/>
<p class="weather">Tonight: {esc(m["name"])}, {m["lit"]}% lit</p>
<h3 class="inside">Inside today</h3>
<table class="toc">{''.join(toc)}</table>
"""
    pages.append(("front", "Front page", page("Front page", front)))

    # --- brain
    b = edition["brain"]
    body = kicker(s["brain"]["name"], s["brain"]["blurb"])
    body += "\n<hr class=\"thin\"/>\n".join(article_html(it, lead=(n == 0)) for n, it in enumerate(b)) \
        or "<p>No new findings came in today.</p>"
    pages.append(("brain", s["brain"]["name"], page(s["brain"]["name"], body)))

    # --- world: lead story in full, the rest as a briefing
    w = edition["world"]
    body = kicker(s["world"]["name"], s["world"]["blurb"])
    if w:
        body += article_html(w[0])
        if len(w) > 1:
            body += '<hr class="thin"/><h3 class="briefs">In brief</h3>'
            for it in w[1:]:
                body += (f'<p class="brief"><b>{esc(it["title"])}.</b> {esc(it.get("summary", ""))} '
                         f'<span class="src">{esc(it["source"])}</span></p>')
    else:
        body += "<p>The news feeds were quiet this morning.</p>"
    pages.append(("world", s["world"]["name"], page(s["world"]["name"], body)))

    # --- barça
    bc = edition["barca"]
    body = kicker("Barça", "Results, fixtures and headlines")
    for label, g in (("Last result", bc["last"]), ("Next match", bc["next"])):
        if g:
            line, meta = fmt_game(g, tz)
            body += f'<p class="label">{label}</p><p class="score">{esc(line)}</p><p class="meta">{esc(meta)}</p>'
    if bc["news"]:
        body += '<hr class="thin"/><h3 class="briefs">Headlines</h3>'
        for n in bc["news"]:
            body += f'<p class="brief">{esc(n["title"])} <span class="src">{esc(n.get("source", ""))}</span></p>'
    if not (bc["last"] or bc["next"] or bc["news"]):
        body += "<p>No Barça news reached the press this morning.</p>"
    pages.append(("barca", "Barça", page("Barça", body)))

    # --- stars
    body = kicker("The Stars", f'{CONFIG["horoscope_sign"]} · and the sky tonight')
    body += f'<p class="label">Your day</p>'
    body += f'<p>{esc(edition["horoscope"])}</p>' if edition["horoscope"] else \
        "<p>The stars were unreachable this morning. Try again tomorrow.</p>"
    body += (f'<p class="label">The Moon</p>'
             f'<p class="center">{esc(m["name"])} · {m["lit"]}% illuminated · day {m["age"]} of the cycle</p>')
    pages.append(("stars", "The Stars", page("The Stars", body)))

    # --- reading room
    r = edition["reading"]
    body = kicker(s["reading"]["name"], s["reading"]["blurb"])
    body += article_html(r[0]) if r else "<p>No new essays today. A good day to reread one.</p>"
    pages.append(("reading", s["reading"]["name"], page(s["reading"]["name"], body)))

    body = '<p class="center end">— fin —</p><p class="center small">See you tomorrow morning.</p>'
    pages.append(("end", "The end", page("The end", body)))
    return pages


CSS = """
body { font-family: serif; margin: 0 4%; line-height: 1.45; }
p { margin: 0 0 0.7em 0; text-indent: 0; text-align: justify; }
a { color: black; }
.masthead { text-align: center; margin-top: 1.2em; }
.title { font-size: 2.3em; font-weight: bold; margin: 0.15em 0; letter-spacing: 0.02em; text-align: center; }
.edition, .tagline { text-align: center; font-size: 0.8em; text-transform: uppercase; letter-spacing: 0.12em; margin: 0; }
.tagline { text-transform: none; letter-spacing: 0; font-style: italic; font-size: 0.9em; }
hr.double { border: none; border-top: 3px double black; margin: 0.8em 0; }
hr.rule { border: none; border-top: 2px solid black; margin: 0.4em 0 1em 0; }
hr.thin { border: none; border-top: 1px solid #555; margin: 1.4em 25%; }
.weather { text-align: center; font-size: 0.9em; }
.inside { font-size: 0.85em; text-transform: uppercase; letter-spacing: 0.15em; margin: 1.2em 0 0.4em 0; }
table.toc { width: 100%; border-collapse: collapse; }
table.toc td { border-top: 1px solid #888; padding: 0.55em 0.3em; vertical-align: top; }
.tocname { font-weight: bold; width: 34%; }
.toclead { font-style: italic; font-size: 0.92em; }
.kicker { font-size: 1.5em; font-weight: bold; margin: 0.8em 0 0 0; text-align: left; }
.blurb { font-style: italic; font-size: 0.85em; margin: 0; text-align: left; }
h2.head { font-size: 1.35em; line-height: 1.2; margin: 0.6em 0 0.2em 0; }
h2.small { font-size: 1.15em; }
.byline, .src, .meta { font-size: 0.75em; text-transform: uppercase; letter-spacing: 0.08em; }
.byline { margin-bottom: 0.9em; text-align: left; }
.more { font-size: 0.8em; font-style: italic; }
.briefs { font-size: 0.85em; text-transform: uppercase; letter-spacing: 0.15em; }
.brief { text-align: left; }
.label { font-size: 0.8em; text-transform: uppercase; letter-spacing: 0.15em; margin-top: 1.2em; font-weight: bold; text-align: left; }
.score { font-size: 1.3em; font-weight: bold; margin: 0.1em 0; text-align: left; }
.moon { font-size: 3em; text-align: center; margin: 0.2em 0; }
.center { text-align: center; }
.end { margin-top: 3em; font-style: italic; }
.small { font-size: 0.85em; }
"""


def write_epub(pages, today, path):
    book_id = f"urn:uuid:{uuid.uuid4()}"
    title = f'{CONFIG["title"]} — {today:%a %d %b %Y}'
    stamp = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    manifest = "\n".join(f'<item id="{pid}" href="{pid}.xhtml" media-type="application/xhtml+xml"/>'
                         for pid, _, _ in pages)
    spine = "\n".join(f'<itemref idref="{pid}"/>' for pid, _, _ in pages)
    opf = f"""<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="bookid">{book_id}</dc:identifier>
<dc:title>{esc(title)}</dc:title>
<dc:creator>{esc(CONFIG["title"])}</dc:creator>
<dc:language>en</dc:language>
<dc:date>{today.isoformat()}</dc:date>
<meta property="dcterms:modified">{stamp}</meta>
</metadata>
<manifest>
<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
<item id="css" href="style.css" media-type="text/css"/>
{manifest}
</manifest>
<spine toc="ncx">
{spine}
</spine>
</package>"""
    nav_items = "".join(f'<li><a href="{pid}.xhtml">{esc(t)}</a></li>' for pid, t, _ in pages)
    nav = page("Contents", f'<nav epub:type="toc" id="toc"><h1>Contents</h1><ol>{nav_items}</ol></nav>')
    points = "".join(f'<navPoint id="n{i}" playOrder="{i + 1}"><navLabel><text>{esc(t)}</text></navLabel>'
                     f'<content src="{pid}.xhtml"/></navPoint>' for i, (pid, t, _) in enumerate(pages))
    ncx = f"""<?xml version="1.0" encoding="utf-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
<head><meta name="dtb:uid" content="{book_id}"/></head>
<docTitle><text>{esc(title)}</text></docTitle>
<navMap>{points}</navMap>
</ncx>"""
    container = """<?xml version="1.0" encoding="utf-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>"""
    with zipfile.ZipFile(path, "w") as z:
        z.writestr(zipfile.ZipInfo("mimetype"), "application/epub+zip", compress_type=zipfile.ZIP_STORED)
        z.writestr("META-INF/container.xml", container, zipfile.ZIP_DEFLATED)
        z.writestr("OEBPS/content.opf", opf, zipfile.ZIP_DEFLATED)
        z.writestr("OEBPS/nav.xhtml", nav, zipfile.ZIP_DEFLATED)
        z.writestr("OEBPS/toc.ncx", ncx, zipfile.ZIP_DEFLATED)
        z.writestr("OEBPS/style.css", CSS, zipfile.ZIP_DEFLATED)
        for pid, _, x in pages:
            z.writestr(f"OEBPS/{pid}.xhtml", x, zipfile.ZIP_DEFLATED)
    return title


# ----------------------------------------------------------------- sending

def send(path, title):
    msg = email.message.EmailMessage()
    msg["From"] = os.environ["SMTP_USER"]
    msg["To"] = os.environ["KINDLE_EMAIL"]
    msg["Subject"] = title
    msg.set_content("Today's edition is attached.")
    msg.add_attachment(path.read_bytes(), maintype="application", subtype="epub+zip",
                       filename=path.name)
    host = os.environ.get("SMTP_HOST", "smtp.gmail.com")
    with smtplib.SMTP_SSL(host, int(os.environ.get("SMTP_PORT", "465"))) as s:
        s.login(os.environ["SMTP_USER"], os.environ["SMTP_PASSWORD"])
        s.send_message(msg)
    print(f"Sent {path.name} to {msg['To']}")


# ----------------------------------------------------------------- main

def gather():
    print("The Brain…");   brain = section_articles("brain", full_count=2)
    print("The World…");   world = section_articles("world", full_count=1)
    print("Barça…");       bc = barca()
    print("The Stars…");   hs = horoscope()
    print("Reading Room…"); reading = reading_room(dt.datetime.now(ZoneInfo(CONFIG["timezone"])).date())
    return dict(brain=brain, world=world, barca=bc, horoscope=hs, reading=reading)


def to_json(edition, today, tz):
    """The edition as plain data, for the Kindle app."""
    s = CONFIG["sections"]

    def arts(items, full=True):
        return [dict(title=i["title"], source=i.get("source", ""), link=i.get("link", ""),
                     body=(i.get("body") or []) if full else [], summary=i.get("summary", ""))
                for i in items]

    bc, m = edition["barca"], edition["moon"]
    facts = []
    for label, g in (("Last result", bc["last"]), ("Next match", bc["next"])):
        if g:
            line, meta = fmt_game(g, tz)
            facts.append(dict(label=label, value=line, meta=meta))
    w = edition["world"]
    return dict(
        date=today.isoformat(),
        generated=dt.datetime.now(tz).isoformat(timespec="minutes"),
        title=CONFIG["title"], tagline=CONFIG["tagline"],
        moon=m,
        sections=[
            dict(id="brain", name=s["brain"]["name"], blurb=s["brain"]["blurb"],
                 articles=arts(edition["brain"])),
            dict(id="world", name=s["world"]["name"], blurb=s["world"]["blurb"],
                 articles=arts(w[:1]), briefs_title="In brief", briefs=arts(w[1:], full=False)),
            dict(id="barca", name="Barça", blurb="Results, fixtures and headlines",
                 facts=facts, briefs_title="Headlines", briefs=arts(bc["news"], full=False)),
            dict(id="stars", name="The Stars", blurb=f'{CONFIG["horoscope_sign"]} · and the sky tonight',
                 facts=[dict(label="Your day", text=edition["horoscope"] or
                             "The stars were unreachable this morning."),
                        dict(label="The Moon", value=m["name"],
                             meta=f'{m["lit"]}% illuminated · day {m["age"]} of the cycle')]),
            dict(id="reading", name=s["reading"]["name"], blurb=s["reading"]["blurb"],
                 articles=arts(edition["reading"])),
        ])


def main():
    tz = ZoneInfo(CONFIG["timezone"])
    today = dt.datetime.now(tz).date()
    if "--sample" in sys.argv:
        from sample import SAMPLE
        edition = SAMPLE(tz)
    else:
        edition = gather()
    edition["moon"] = moon(today)

    # 1) data file for the Kindle app, published on GitHub Pages
    data = json.dumps(to_json(edition, today, tz), ensure_ascii=False)
    (HERE / "edition.json").write_text(data, encoding="utf-8")
    (HERE / "edition.js").write_text("window.GAZETTE_EDITION = " + data + ";\n", encoding="utf-8")
    print("Wrote edition.json")

    # 2) optional ebook, emailed to the Kindle
    if "--epub" in sys.argv or "--send" in sys.argv:
        pages = render(edition, today, tz)
        path = HERE / "gazette.epub"
        title = write_epub(pages, today, path)
        print(f"Built {path}")
        if "--send" in sys.argv:
            if os.environ.get("SMTP_USER") and os.environ.get("KINDLE_EMAIL"):
                send(path, title)
            else:
                print("No email secrets set, so no ebook was sent (that's fine for the app).")


if __name__ == "__main__":
    main()
