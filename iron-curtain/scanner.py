"""Passive website security checks, scoring and sector summaries.

Answers NCSC problem book CC3 ("meaningful measures of cyber security"):
every site gets a score out of 100, and sectors are compared by averaging.
Only normal page requests are made, the same as a browser.
"""
import csv
import ipaddress
import json
import re
import socket
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin, urlparse
from urllib.robotparser import RobotFileParser

import requests
from requests.structures import CaseInsensitiveDict

TIMEOUT = 10
# Scan as a browser first: some sites (e.g. google.com) skip the https redirect and HSTS for non-browser clients.
# Bot protection on other sites blocks that browser identity, so take_snapshot() falls back to the plain tool one.
# Both end with IronCurtain/1.0 so site owners can see who visited.
BROWSER_UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
              "(KHTML, like Gecko) Chrome/131.0 Safari/537.36 IronCurtain/1.0")
TOOL_UA = "IronCurtain/1.0 (passive security header check)"
BLOCKED_STATUSES = {401, 403, 429, 503}
MAX_PAGES = 5  # the home page plus up to 4 it links to
SITES_CSV = Path(__file__).with_name("sites.csv")
RESULTS_JSON = Path(__file__).with_name("results.json")


# --- The 8 checks -----------------------------------------------------------
# Each takes a snapshot of one page and returns (passed, what we saw). 0.5 means it is there but weak, for half the points.

def check_https(s):
    if s["final_url"].startswith("https://"):
        return True, "http:// redirected to https://."
    return False, "http:// stays on plain http."


YEAR, MONTH = 31536000, 2592000  # seconds


def duration(seconds):
    size, unit = next((size, unit) for size, unit in ((86400, "day"), (3600, "hour"), (60, "minute"), (1, "second")) if seconds >= size)
    count = round(seconds / size)
    return f"{count} {unit}{'' if count == 1 else 's'}"


def check_hsts(s):
    value = s["headers"].get("Strict-Transport-Security")
    if not value:
        return False, "No Strict-Transport-Security header."
    match = re.search(r"max-age\s*=\s*\"?(\d+)", value, re.I)
    seconds = int(match.group(1)) if match else 0
    if seconds >= YEAR:
        return True, f"Set: {value}"
    if seconds == 0:
        return False, f"Switched off: {value}"
    return 0.5 if seconds >= MONTH else False, f"Browsers only remember it for {duration(seconds)}. A year is recommended."


def check_email(s):
    policy = s["dmarc"].get("policy")
    if policy is None:
        return False, "No DMARC record found."
    if policy not in ("quarantine", "reject"):
        return False, "DMARC only monitors fake email. It doesn't block it."
    if s["dmarc"]["percent"] < 100:
        return 0.5, f"DMARC is set to {policy}, but only for {s['dmarc']['percent']}% of fake email."
    return True, f"DMARC is set to {policy}."


def check_csp(s):
    if s["headers"].get("Content-Security-Policy"):
        return True, "Content-Security-Policy is set."
    if s["meta"].get("content-security-policy"):
        return True, "Content-Security-Policy is set in the page code."
    if s["headers"].get("Content-Security-Policy-Report-Only"):
        return False, "Only a report-only policy, which blocks nothing."
    return False, "No Content-Security-Policy header."


def check_nosniff(s):
    value = s["headers"].get("X-Content-Type-Options", "")
    if value.strip().lower() == "nosniff":
        return True, "Set to nosniff."
    return False, "No X-Content-Type-Options: nosniff header."


def check_framing(s):
    xfo = s["headers"].get("X-Frame-Options", "").strip().upper()
    csp = s["headers"].get("Content-Security-Policy", "").lower()
    if xfo in ("DENY", "SAMEORIGIN"):
        return True, f"X-Frame-Options is {xfo}."
    if "frame-ancestors" in csp:
        return True, "CSP sets frame-ancestors."
    return False, "Page can be framed by any site."


def check_referrer(s):
    # The page's own tag overrides the header. "always" is the old name for unsafe-url.
    value = s["meta"].get("referrer") or s["headers"].get("Referrer-Policy", "")
    if value and "unsafe-url" not in value.lower() and value.lower() != "always":
        return True, f"Set: {value}"
    return False, "No Referrer-Policy." if not value else "Set to unsafe-url, which leaks full URLs."


# CSRF tokens are left out: a site's own scripts are meant to read them.
# shortcut: goes by name, so it misses login cookies with unusual names. Upgrade if we ever scan signed-in pages.
LOGIN_COOKIE = re.compile(r"^(?!.*[cx]srf).*(sess|auth(?!or)|token|login|jwt|(?<![a-z])sid(?![a-z]))", re.I)


def check_cookies(s):
    cookies = s["cookies"]
    if not cookies:
        return True, "No cookies set."
    login = [raw for raw in cookies if LOGIN_COOKIE.match(raw.split("=")[0].strip())]
    if not login:
        return True, f"{len(cookies)} set, but none look like login cookies."
    bad = []
    for raw in login:
        flags = {part.split("=")[0].strip().lower() for part in raw.split(";")[1:]}
        if not {"secure", "httponly"} <= flags:
            bad.append(raw.split("=")[0].strip())
    if not bad:
        return True, f"Login cookies are Secure and HttpOnly ({len(login)} found)."
    return False, f"Login cookies missing Secure or HttpOnly: {', '.join(bad[:3])}."


def check_version_leak(s):
    leaks = [f"{name}: {s['headers'][name]}" for name in ("Server", "X-Powered-By", "X-AspNet-Version")
             if re.search(r"\d", s["headers"].get(name, ""))]
    if not leaks:
        return True, "No software version numbers in headers."
    return False, "Reveals " + "; ".join(leaks)


CHECKS = [
    {"id": "https", "name": "Redirects to HTTPS", "points": 20, "fn": check_https,
     "fix": "Redirect http to https", "gap": "don't force HTTPS",
     "why": "Visitors who type the plain address stay unencrypted, so anyone on the network can read or change the page.",
     "risk": "On public wifi, an attacker could swap a login page for a fake one and collect the passwords."},
    {"id": "hsts", "name": "HSTS header", "points": 15, "fn": check_hsts,
     "fix": "Set an HSTS header that lasts a year", "gap": "have pages with a weak or missing HSTS header",
     "why": "Tells browsers to always use https, so nobody can downgrade a visitor to plain http.",
     "risk": "A visit can still start on plain http, and an attacker can step in before the redirect to https happens."},
    {"id": "csp", "name": "Content-Security-Policy", "points": 15, "fn": check_csp,
     "fix": "Add a Content-Security-Policy", "gap": "have pages with no Content-Security-Policy",
     "why": "Limits which scripts can run, which blocks most cross-site scripting attacks.",
     "risk": "If an attacker sneaks a script onto a page, for example through a comment box, the browser simply runs it. It could steal data or change what visitors see."},
    {"id": "email", "name": "Fake email protection", "points": 15, "fn": check_email,
     "fix": "Set DMARC to quarantine or reject", "gap": "don't block fake email",
     "why": "Tells email providers to stop messages that pretend to come from this organisation.",
     "risk": "A scammer's message that uses the real address is more likely to reach people's inboxes, and trick them into giving away passwords or money."},
    {"id": "cookies", "name": "Protected login cookies", "points": 10, "fn": check_cookies,
     "fix": "Mark login cookies Secure and HttpOnly", "gap": "have unprotected login cookies",
     "why": "Stops login cookies being sent over http or read by injected scripts.",
     "risk": "A stolen login cookie can let an attacker into someone's account without knowing the password."},
    {"id": "nosniff", "name": "X-Content-Type-Options", "points": 7, "fn": check_nosniff,
     "fix": "Add X-Content-Type-Options: nosniff", "gap": "have pages with no nosniff header",
     "why": "Stops browsers guessing file types, which attackers use to run uploaded files as scripts.",
     "risk": "A file uploaded as harmless text could be run as a script, because the browser guessed its type wrong."},
    {"id": "framing", "name": "Clickjacking protection", "points": 8, "fn": check_framing,
     "fix": "Block framing (X-Frame-Options or frame-ancestors)", "gap": "have pages any site can frame",
     "why": "Stops other sites loading this page invisibly and tricking visitors into clicking it.",
     "risk": "An attacker can lay the real site, invisible, over a fake page. A click on \"play video\" then presses a real button, such as \"delete account\"."},
    {"id": "version", "name": "No server version leak", "points": 6, "fn": check_version_leak,
     "fix": "Hide software version numbers", "gap": "leak software versions",
     "why": "Exact version numbers help attackers look up known bugs.",
     "risk": "A site that announces an old version tells attackers which known bugs to try first."},
    {"id": "referrer", "name": "Referrer-Policy", "points": 4, "fn": check_referrer,
     "fix": "Add a Referrer-Policy", "gap": "have pages with no Referrer-Policy",
     "why": "Stops full page addresses, which can hold private details, leaking to other sites.",
     "risk": "A link clicked on a private page can pass that page's full address to the next site. Newer browsers limit this by default, which is why it's worth the fewest points."},
]
assert sum(c["points"] for c in CHECKS) == 100

# Plain meanings for technical and themed words. base.html makes them hoverable wherever they appear on the site.
GLOSSARY = {
    # Web basics
    "http": "The old way of loading web pages. Nothing is scrambled, so anyone on the same network can read or change what you see.",
    "https": "The secure version of http. It scrambles everything between you and the website, so nobody in between can read or change it.",
    "unencrypted": "Not scrambled, so anyone on the same network can read it.",
    "redirect": "Sending a visitor on to another address automatically.",
    "downgrade": "Pushing a visitor from https back to the unsafe http.",
    "certificate": "A website's proof that it really is the site it says it is. https doesn't work properly without one.",
    "headers": "Notes a website sends along with each page, telling the browser how to handle it.",
    "page code": "The text behind a web page that tells the browser what to show.",
    "scripts": "Small programs that run inside a web page. Good ones power things like menus and forms. Bad ones can steal information.",
    "cookies": "Small files a website stores in your browser, for example to remember your settings.",
    "URL": "A web address, such as https://example.com/page.",
    # The checks
    "HSTS header": "A note from the website telling your browser to only ever use https from now on, even if you type or click an http address.",
    "max-age": "How many seconds your browser should remember the https-only rule. 31536000 seconds is one year.",
    "includeSubDomains": "Makes the https-only rule cover addresses under the same name too, such as shop.example.com.",
    "preload": "Asks for the site to be on a list built into browsers, so https is used even on your very first visit.",
    "Content-Security-Policy": "A list of which scripts are allowed to run on a page. If an attacker sneaks in their own, the browser can refuse to run it.",
    "report-only": "A trial version of a policy. It reports problems but doesn't block anything.",
    "cross-site scripting": "An attack that sneaks a bad script onto a trusted website, so it runs for people who visit.",
    "login cookies": "Small files that keep you signed in. Anyone who steals one may be able to use your account without your password.",
    "Secure": "A cookie setting that means the cookie is only sent over https, so it can't be read on the way.",
    "HttpOnly": "A cookie setting that hides the cookie from scripts on the page, so a bad script can't steal it.",
    "X-Content-Type-Options": "When set to nosniff, tells the browser to trust the file type the website gives, not guess. A wrong guess could run a harmless-looking file as a script.",
    "clickjacking": "Tricking someone into clicking a hidden button, by putting a real website invisibly over a fake page.",
    "framing": "Showing a website inside another website. Attackers can hide the real site this way and trick you into clicking its buttons.",
    "X-Frame-Options": "A setting that says whether other websites can show this one inside their own pages.",
    "SAMEORIGIN": "Only this website can show the page inside another page.",
    "DENY": "Nobody can show this page inside another page.",
    "frame-ancestors": "The newer version of X-Frame-Options. It lists exactly which websites can show this one inside their pages.",
    "software version numbers": "Details like \"Apache 2.4.41\". They help attackers look up known bugs in that exact version.",
    "Server": "A header that can reveal which software the website runs on.",
    "X-Powered-By": "A header that can reveal which software built the page.",
    "Referrer-Policy": "Controls how much of a page's address is passed on when you click a link to another website.",
    "origin": "Other websites only see this site's name, not the full page address.",
    "same-origin": "Only this website sees the page's address. Other websites get nothing.",
    "strict-origin-when-cross-origin": "Other websites only see this site's name, not the full page address.",
    "no-referrer-when-downgrade": "Other https websites see the full page address. http websites get nothing.",
    "unsafe-url": "Every website you click through to sees the full page address.",
    "fake email": "Messages that pretend to come from a real organisation. Scammers use them to steal passwords and money.",
    "DMARC": "A public record that tells email providers what to do with messages faking an organisation's address.",
    "quarantine": "Put fake messages in the spam folder.",
    "reject": "Refuse fake messages, so they never arrive.",
    # How we scan
    "passive": "Only looking at what a website shows every visitor, without testing or attacking it.",
    "port scans": "Testing every way into a computer to see which are open. We never do this.",
    "probing": "Poking at a website to find weak spots, such as guessing hidden pages. We never do this.",
    "robots.txt": "A file where a website tells automated visitors which pages to avoid.",
    "bot protection": "Software that blocks automated visitors, even harmless ones like this scanner.",
    "NCSC": "The National Cyber Security Centre, the UK government's experts on staying safe online.",
    "CC3": "The NCSC problem this project answers: finding meaningful ways to measure cyber security.",
    # Cold War theme
    "DEFCON": "A Cold War alert scale. DEFCON 5 is the safest and DEFCON 1 is the most serious.",
    "theatre": "A military word for an area of operations. Here it means a group of similar sites, such as local councils.",
    "reconnaissance": "A military word for gathering information. Here it means visiting the websites.",
    "countermeasure": "A military word for a step that protects against a threat. Here it means a fix.",
}
# Other spellings of the same words. Capitalised versions are added below.
SPELLINGS = {
    "HTTPS": "https", "redirects": "redirect", "redirected": "redirect", "header": "headers", "script": "scripts",
    "cookie": "cookies", "URLs": "URL", "Strict-Transport-Security": "HSTS header", "HSTS": "HSTS header",
    "includeSubdomains": "includeSubDomains", "CSP": "Content-Security-Policy", "login cookie": "login cookies",
    "X-Content-Type-Options: nosniff": "X-Content-Type-Options", "nosniff": "X-Content-Type-Options",
    "framed": "framing", "frame": "framing", "software versions": "software version numbers",
    "version numbers": "software version numbers", "server version": "software version numbers",
    "SAME-ORIGIN": "same-origin", "theatres": "theatre", "countermeasures": "countermeasure",
}
WORDS = {term: term for term in GLOSSARY} | SPELLINGS
WORDS |= {word[0].upper() + word[1:]: term for word, term in WORDS.items()}
# The browser uses this pattern too, so it sticks to syntax that Python and JavaScript share.
# Words inside addresses (example.com/cookies) and the "DEFCON 5: Secure" rating don't count.
WORD_PATTERN = (r"(?<![\w/.-])(?<!\d: (?=Secure))(" + "|".join(map(re.escape, sorted(WORDS, key=len, reverse=True)))
                + r")(?![\w/-]|\.\w)")


# Cold War alert scale: DEFCON 5 is peacetime, DEFCON 1 is the most severe.
DEFCON_BANDS = [(90, 5, "Secure"), (75, 4, "Low risk"), (60, 3, "Elevated"), (40, 2, "High risk"), (0, 1, "Critical")]


def defcon(score):
    """The DEFCON band for a score out of 100."""
    return next({"level": level, "label": label} for floor, level, label in DEFCON_BANDS if score >= floor)


def run_checks(pages):
    """Run every check on every page (home page first). Returns (score, results, fixes).

    A check earns the share of its points that matches the share of pages passing it. A weak pass counts as half.
    """
    results, fixes = [], []
    for check in CHECKS:
        outcomes = [check["fn"](page) for page in pages]
        good = sum(passed for passed, _ in outcomes)
        full = sum(passed == 1 for passed, _ in outcomes)
        detail = outcomes[0][1]
        if len({passed for passed, _ in outcomes}) > 1:  # pages differ, so name the worst one
            page, (_, problem) = min(zip(pages, outcomes), key=lambda pair: pair[1][0])
            detail = f"{full} of {len(pages)} pages pass. {page_name(page['url'])}: {problem}"
        # Other pages can't make up for a home page left on http, or for one page exposing the login cookie.
        if (check["id"] == "https" and not outcomes[0][0]) or (check["id"] == "cookies" and good < len(pages)):
            good = 0
        result = {k: v for k, v in check.items() if k != "fn"} | {
            "passed": good == len(pages), "earned": round(check["points"] * good / len(pages)), "detail": detail}
        results.append(result)
        if not result["passed"]:
            fixes.append(result | {"points": result["points"] - result["earned"],
                                   "fix": result["fix"] + (" on every page" if good and full else "")})
    return sum(r["earned"] for r in results), results, sorted(fixes, key=lambda f: -f["points"])


# --- Fetching ---------------------------------------------------------------

def normalise_host(target):
    """Turn 'example.com', 'https://example.com/page' etc. into a bare hostname."""
    target = target.strip()
    parsed = urlparse(target if "://" in target else "http://" + target)
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        raise ValueError("Enter a website address like example.com")
    return parsed.hostname.lower()


def assert_public(host):
    """Refuse private, local and reserved addresses, so the form can't be used to reach internal machines."""
    try:
        infos = socket.getaddrinfo(host, None)
    except socket.gaierror:
        raise ValueError(f"Couldn't find {host}. Check the address.")
    for info in infos:
        if not ipaddress.ip_address(info[4][0].split("%")[0]).is_global:
            raise ValueError("Refusing to scan a private or local address.")


def get(url, user_agent):
    # shortcut: redirect targets aren't re-checked by assert_public; re-check each hop if this is ever hosted publicly.
    return requests.get(url, timeout=TIMEOUT, headers={"User-Agent": user_agent}, allow_redirects=True)


def read_meta(html):
    """Security settings in the page's <head>: browsers obey these as well as the headers."""
    found = {}

    class Parser(HTMLParser):
        def handle_starttag(self, tag, attrs):
            attrs = {k: (v or "").strip() for k, v in attrs}
            key = (attrs.get("http-equiv") or attrs.get("name") or "").lower()
            if tag == "meta" and key in ("content-security-policy", "referrer") and attrs.get("content"):
                found[key] = attrs["content"]

    Parser().feed(re.split(rb"</head", html, maxsplit=1, flags=re.I)[0].decode("utf-8", "replace"))
    return found


def page_name(url):
    """A page's address without the query string, which can be long or hold private details."""
    parsed = urlparse(url)
    return parsed.hostname + parsed.path


# Every council, trust or university sits under one of these, so they aren't one site.
SHARED_DOMAINS = {"gov.uk", "nhs.uk", "ac.uk"}
DOCUMENT = re.compile(r"\.(pdf|docx?|xlsx?|pptx?|csv|zip|jpe?g|png|gif|svg|webp|mp[34]|ics|xml|rss)$", re.I)
SIGN_IN = re.compile(r"log-?in|sign-?in|//accounts?\.", re.I)


def same_site(host, home):
    """True for the home page's own host and its subdomains, such as accounts.google.com for www.google.com."""
    base = home.removeprefix("www.")
    return host in (home, base) or (base not in SHARED_DOMAINS and host.endswith("." + base))


def find_links(html, home_url):
    """Pages on the same site that the home page links to: one sign-in page first, then page order."""
    home, found = urlparse(home_url), {}

    class Parser(HTMLParser):
        def handle_starttag(self, tag, attrs):
            href = dict(attrs).get("href")
            if tag != "a" or not href:
                return
            try:
                url = urljoin(home_url, href.strip()).split("#")[0]
                link = urlparse(url)
            except ValueError:  # malformed address
                return
            if link.scheme in ("http", "https") and same_site(link.hostname or "", home.hostname) \
                    and not DOCUMENT.search(link.path) and (link.hostname, link.path or "/") != (home.hostname, home.path or "/"):
                found.setdefault((link.hostname, link.path), url)

    Parser().feed(html.decode("utf-8", "replace"))
    links = list(found.values())
    sign_in = next((url for url in links if SIGN_IN.search(url)), None)
    return [sign_in] + [url for url in links if url != sign_in] if sign_in else links


def robots_for(host, user_agent):
    """The site's rules for automated visitors, or None if they can't be read."""
    try:
        assert_public(host)
        response = get(f"https://{host}/robots.txt", user_agent)
    except (ValueError, requests.RequestException):
        return None
    if response.status_code >= 500:
        return None
    rules = RobotFileParser()
    rules.parse(response.text.splitlines() if response.ok else [])
    return rules


def other_pages(home, user_agent):
    """Visit up to MAX_PAGES - 1 pages the home page links to. Pages that fail or leave the site are skipped."""
    robots, chosen = {}, []
    for url in home["links"]:
        if len(chosen) == MAX_PAGES - 1:
            break
        host = urlparse(url).hostname
        if host not in robots:
            robots[host] = robots_for(host, user_agent)
        if robots[host] and robots[host].can_fetch("IronCurtain", url):
            chosen.append(url)

    def visit(url):
        try:
            response = get(url, user_agent)
        except requests.RequestException:
            return None
        ok = (response.status_code == 200 and "html" in response.headers.get("Content-Type", "")
              and same_site(urlparse(response.url).hostname, urlparse(home["url"]).hostname))
        return read_page(response) if ok else None

    with ThreadPoolExecutor(max_workers=MAX_PAGES) as pool:
        visited = [page for page in pool.map(visit, chosen) if page]
    seen = {page_name(home["url"]): home}
    for page in visited:  # two links can redirect to the same page
        seen.setdefault(page_name(page["url"]), page)
    return list(seen.values())[1:]


def read_page(response):
    """What the checks need from one page."""
    raw = getattr(response.raw, "headers", None)
    return {"url": response.url, "final_url": response.url, "headers": CaseInsensitiveDict(response.headers),
            "cookies": raw.getlist("Set-Cookie") if hasattr(raw, "getlist") else [],
            "meta": read_meta(response.content)}


def txt_records(name):
    """Public DNS text records, looked up over https so it works on networks that block normal DNS lookups."""
    for resolver in ("https://dns.google/resolve", "https://cloudflare-dns.com/dns-query"):
        try:
            reply = requests.get(resolver, params={"name": name, "type": "TXT"}, timeout=TIMEOUT,
                                 headers={"Accept": "application/dns-json"}).json()
        except requests.RequestException:
            continue
        if reply.get("Status") in (0, 3):  # answered, or no such name
            return [a["data"].replace('" "', "").strip('"') for a in reply.get("Answer", []) if a["type"] == 16]
    raise ValueError(f"Couldn't look up the email records for {name}, so the site can't be scored. Try again in a moment.")


def find_dmarc(host):
    """The DMARC policy for a site's email, from its own domain or the one above it. Empty if there isn't one."""
    domain = name = host.removeprefix("www.")
    while "." in name and (name == domain or name not in SHARED_DOMAINS):
        records = [r for r in txt_records(f"_dmarc.{name}") if r.lower().startswith("v=dmarc1")]
        if len(records) == 1:  # more than one is invalid, and email providers ignore them all
            tags = {k.strip().lower(): v.strip().lower() for k, _, v in (part.partition("=") for part in records[0].split(";"))}
            policy = tags.get("p", "none")
            percent = tags.get("pct", "")
            return {"policy": policy if name == domain else tags.get("sp", policy),
                    "percent": int(percent) if percent.isdigit() else 100}
        if records:
            return {}
        name = name.partition(".")[2]
    return {}


def looks_blocked(response):
    """True when bot protection answered instead of the real site (a challenge or block page)."""
    return response.status_code in BLOCKED_STATUSES or (response.status_code == 202 and not response.content)


def explain_failure(host, error):
    """Turn a requests error into a plain-English reason the site couldn't be scanned."""
    if isinstance(error, requests.Timeout):
        return f"{host} didn't answer within {TIMEOUT} seconds. It may be down or very slow."
    if isinstance(error, requests.exceptions.SSLError):
        return f"{host} has a broken or untrusted HTTPS certificate, and plain http didn't work either."
    if "ConnectionResetError" in str(error):
        return (f"The connection to {host} was cut off. Your network may be blocking this site "
                "(UK internet providers block many piracy sites), or the site refuses automated requests.")
    return f"Couldn't connect to {host}."


def fetch_snapshot(host, user_agent=BROWSER_UA):
    """One request to http://host (following redirects), plus https://host if http didn't get there."""
    response, https_response, error = None, None, None
    try:
        response = get(f"http://{host}", user_agent)
    except requests.RequestException as e:
        error = e
    if response is None or not response.url.startswith("https://"):
        try:
            https_response = get(f"https://{host}", user_agent)
        except requests.RequestException as e:
            error = e
        if response is None and https_response is None:
            raise ValueError(explain_failure(host, error))
        # `is not None`, not `or`: a Response is falsy on 4xx/5xx, and those still carry headers.
        headers_from = https_response if https_response is not None else response
        final_url = response.url if response is not None else f"http://{host}/ (no response)"
    else:
        headers_from, final_url = response, response.url
    blocked = [r.status_code for r in (response, https_response) if r is not None and looks_blocked(r)]
    return read_page(headers_from) | {"final_url": final_url, "links": find_links(headers_from.content, headers_from.url),
                                      "blocked_status": blocked[0] if blocked else None}


def take_snapshot(host):
    """Scan as a browser; if bot protection answers instead of the site, try again as a plain tool."""
    assert_public(host)
    snapshot = fetch_snapshot(host, BROWSER_UA)
    if snapshot["blocked_status"] is None:
        return snapshot | {"scanned_as": "browser"}
    try:
        retry = fetch_snapshot(host, TOOL_UA)
    except ValueError:
        retry = None
    if retry is not None and retry["blocked_status"] is None:
        return retry | {"scanned_as": "tool"}
    raise ValueError(f"{host}'s bot protection blocked the scan (HTTP {snapshot['blocked_status']}), "
                     "so its real headers couldn't be seen.")


def scan_site(target, sector=None):
    """Scan one site. Never raises: failures come back with an error message and no score."""
    result = {"sector": sector, "scanned_at": now()}
    try:
        result["host"] = normalise_host(target)
        home = take_snapshot(result["host"])
        pages = [home] + other_pages(home, BROWSER_UA if home["scanned_as"] == "browser" else TOOL_UA)
        dmarc = find_dmarc(result["host"])
        score, checks, fixes = run_checks([page | {"dmarc": dmarc} for page in pages])
        result |= {"score": score, "checks": checks, "fixes": fixes, "error": None,
                   "scanned_as": home["scanned_as"], "pages": [page_name(p["url"]) for p in pages]}
    except ValueError as e:
        result |= {"host": result.get("host", target), "score": None, "checks": [], "fixes": [], "error": str(e)}
    except requests.RequestException as e:
        result |= {"host": result.get("host", target), "score": None, "checks": [], "fixes": [],
                   "error": f"Request failed: {type(e).__name__}"}
    return result


def scan_all(csv_path=SITES_CSV, out_path=RESULTS_JSON):
    """Scan every site in the CSV (columns: sector, site) and save results.json."""
    with open(csv_path, newline="", encoding="utf-8") as f:
        rows = [r for r in csv.DictReader(f) if r.get("site", "").strip()]
    with ThreadPoolExecutor(max_workers=10) as pool:
        sites = list(pool.map(lambda r: scan_site(r["site"], r["sector"].strip()), rows))
    data = {"scanned_at": now(), "sites": sites}
    Path(out_path).write_text(json.dumps(data, indent=2), encoding="utf-8")
    return data


def now():
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")


# --- Sector summary ---------------------------------------------------------

def pct(part, whole):
    return round(100 * part / whole) if whole else 0


def summarise(sites):
    """Turn per-site results into the numbers the sector dashboard shows."""
    ok = [s for s in sites if s["score"] is not None]
    if not ok:
        return None
    sectors = list(dict.fromkeys(s["sector"] or "Other" for s in ok))
    by_sector = {name: [s for s in ok if (s["sector"] or "Other") == name] for name in sectors}

    def pass_rate(group, check_id):
        return pct(sum(c["passed"] for s in group for c in s["checks"] if c["id"] == check_id), len(group))

    sector_rows = sorted(
        ({"name": name, "count": len(group), "avg": round(sum(s["score"] for s in group) / len(group))}
         for name, group in by_sector.items()),
        key=lambda r: -r["avg"])
    check_rows = [{"name": c["name"], "rates": [pass_rate(by_sector[name], c["id"]) for name in sectors]}
                  for c in CHECKS]
    overall = {c["id"]: pass_rate(ok, c["id"]) for c in CHECKS}
    gap = min(CHECKS, key=lambda c: overall[c["id"]])
    return {
        "scanned": len(ok),
        "failed": [s for s in sites if s["score"] is None],
        "avg": round(sum(s["score"] for s in ok) / len(ok)),
        "https_pct": overall["https"],
        "gap_pct": 100 - overall[gap["id"]],
        "gap_text": gap["gap"],
        "gap_why": gap["why"],
        "sectors": sectors,
        "sector_rows": sector_rows,
        "sector_avg": {r["name"]: r["avg"] for r in sector_rows},
        "check_rows": check_rows,
        "lowest": sorted(ok, key=lambda s: s["score"])[:5],
    }


if __name__ == "__main__":
    data = scan_all()
    for site in data["sites"]:
        print(f"{site['score'] if site['score'] is not None else 'ERR':>4}  {site['host']}  {site['error'] or ''}")
