import re
import unittest
from unittest import mock

from requests.structures import CaseInsensitiveDict

import scanner


def snapshot(final_url="https://example.com/", headers=None, cookies=(), html=b"", dmarc=None):
    return {"url": final_url, "final_url": final_url, "headers": CaseInsensitiveDict(headers or {}), "cookies": list(cookies),
            "meta": scanner.read_meta(html), "dmarc": {"policy": "reject", "percent": 100} if dmarc is None else dmarc}


GOOD_HEADERS = {
    "Strict-Transport-Security": "max-age=31536000",
    "Content-Security-Policy": "default-src 'self'; frame-ancestors 'none'",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Server": "nginx",
}


class ChecksTest(unittest.TestCase):
    def test_perfect_site_scores_100(self):
        score, results, fixes = scanner.run_checks([snapshot(headers=GOOD_HEADERS, cookies=["PHPSESSID=1; Secure; HttpOnly"])])
        self.assertEqual(score, 100)
        self.assertEqual(fixes, [])

    def test_bare_http_site_only_gets_cookie_and_version_points(self):
        score, _, fixes = scanner.run_checks([snapshot(final_url="http://example.com/")])
        self.assertEqual(score, 15 + 10 + 6)  # fake email blocked, no cookies set, no version leaked
        self.assertEqual(fixes[0]["id"], "https")  # biggest fix first

    def test_individual_rules(self):
        self.assertFalse(scanner.check_csp(snapshot(headers={"Content-Security-Policy-Report-Only": "x"}))[0])
        self.assertTrue(scanner.check_framing(snapshot(headers={"x-frame-options": "sameorigin"}))[0])
        self.assertFalse(scanner.check_referrer(snapshot(headers={"Referrer-Policy": "unsafe-url"}))[0])
        self.assertFalse(scanner.check_version_leak(snapshot(headers={"Server": "Apache/2.4.41"}))[0])
        self.assertTrue(scanner.check_version_leak(snapshot(headers={"Server": "cloudflare"}))[0])

    def test_short_hsts_earns_less(self):
        def hsts(value):
            return scanner.check_hsts(snapshot(headers={"Strict-Transport-Security": value}))
        for value, grade in {"max-age=31536000; preload": True, "max-age=16070400": 0.5, "max-age=2592000": 0.5,
                             "max-age=2591999": False, "max-age=300": False, "max-age=0": False, "nonsense": False}.items():
            self.assertEqual(hsts(value)[0], grade, value)
        self.assertIn("5 minutes", hsts("max-age=300")[1])
        _, results, fixes = scanner.run_checks([snapshot(headers=GOOD_HEADERS | {"Strict-Transport-Security": "max-age=2592000"})])
        self.assertEqual((results[1]["passed"], results[1]["earned"]), (False, 8))  # half of 15, rounded
        self.assertEqual(fixes[0]["fix"], "Set an HSTS header that lasts a year")
        _, results, _ = scanner.run_checks([snapshot(headers={"Strict-Transport-Security": "max-age=2592000"}), snapshot()])
        self.assertEqual(results[1]["earned"], 4)
        self.assertIn("0 of 2 pages pass", results[1]["detail"])  # says why it earned less than half
        self.assertIn("No Strict-Transport-Security", results[1]["detail"])

    def test_fake_email_must_be_blocked(self):
        def grade(**dmarc):
            return scanner.check_email(snapshot(dmarc=dmarc))[0]
        self.assertEqual([grade(policy=p, percent=100) for p in ("reject", "quarantine", "none")], [True, True, False])
        self.assertEqual((grade(), grade(policy="reject", percent=20)), (False, 0.5))

    def test_finds_the_dmarc_record(self):
        records = {"_dmarc.example.com": ["v=DMARC1; p=reject; sp=none"], "_dmarc.half.org": ["V=DMARC1;P=Quarantine;pct=50"],
                   "_dmarc.twice.org": ["v=DMARC1; p=reject", "v=DMARC1; p=none"], "_dmarc.nhs.uk": ["v=DMARC1; p=reject"]}
        with mock.patch.object(scanner, "txt_records", lambda name: records.get(name, [])):
            self.assertEqual(scanner.find_dmarc("www.example.com"), {"policy": "reject", "percent": 100})
            self.assertEqual(scanner.find_dmarc("shop.example.com"), {"policy": "none", "percent": 100})
            self.assertEqual(scanner.find_dmarc("half.org"), {"policy": "quarantine", "percent": 50})
            self.assertEqual(scanner.find_dmarc("twice.org"), {})
            self.assertEqual(scanner.find_dmarc("www.trust.nhs.uk"), {})  # nhs.uk's own record isn't the trust's

    def test_failed_dns_lookup_is_not_a_failed_check(self):
        def broken(*args, **kwargs):
            raise scanner.requests.ConnectionError()
        with mock.patch.object(scanner.requests, "get", broken), self.assertRaisesRegex(ValueError, "email records"):
            scanner.txt_records("_dmarc.example.com")

    def test_only_login_cookies_need_protecting(self):
        def passes(*cookies):
            return scanner.check_cookies(snapshot(cookies=cookies))[0]
        for name in ("PHPSESSID", "JSESSIONID", "ASP.NET_SessionId", "connect.sid", "auth_token", "login"):
            self.assertFalse(passes(f"{name}=1; Secure"), name)
            self.assertTrue(passes(f"{name}=1; Secure; HttpOnly"), name)
        for name in ("device_type", "AWSALB", "SERVERID", "lang", "author", "csrftoken", "XSRF-TOKEN"):
            self.assertTrue(passes(f"{name}=1"), name)
        self.assertFalse(passes("device_type=pc", "PHPSESSID=1; HttpOnly"))

    def test_settings_in_page_code_count(self):
        csp = b'<meta http-equiv="Content-Security-Policy" content="default-src \'self\'; frame-ancestors \'none\'">'
        self.assertTrue(scanner.check_csp(snapshot(html=b"<HEAD>" + csp + b"</HEAD>"))[0])
        self.assertFalse(scanner.check_framing(snapshot(html=csp))[0])  # browsers ignore frame-ancestors here
        for ignored in (b"<!--" + csp + b"-->", b"<script>'" + csp + b"'</script>", b"</head><body>" + csp,
                        csp.replace(b"Policy", b"Policy-Report-Only")):
            self.assertFalse(scanner.check_csp(snapshot(html=ignored))[0], ignored)
        self.assertTrue(scanner.check_referrer(snapshot(html=b'<meta content="origin" name="referrer">'))[0])
        unsafe = b'<meta name="referrer" content="unsafe-url">'
        self.assertFalse(scanner.check_referrer(snapshot(html=unsafe, headers={"Referrer-Policy": "origin"}))[0])


class PagesTest(unittest.TestCase):
    def test_points_follow_the_share_of_pages_passing(self):
        good, bare = snapshot(headers=GOOD_HEADERS), snapshot(final_url="https://example.com/login?token=x")
        score, results, fixes = scanner.run_checks([good, bare])
        csp = next(r for r in results if r["id"] == "csp")
        self.assertEqual((csp["passed"], csp["earned"]), (False, 8))  # half of 15, rounded
        self.assertEqual(csp["detail"], "1 of 2 pages pass. example.com/login: No Content-Security-Policy header.")
        self.assertEqual(score + sum(f["points"] for f in fixes), 100)
        self.assertIn("Add a Content-Security-Policy on every page", [f["fix"] for f in fixes])

    def test_https_links_dont_make_up_for_a_plain_http_home_page(self):
        _, results, _ = scanner.run_checks([snapshot(final_url="http://example.com/"), snapshot()])
        self.assertEqual(results[0]["earned"], 0)

    def test_one_exposed_login_cookie_loses_all_the_points(self):
        _, results, _ = scanner.run_checks([snapshot(), snapshot(cookies=["PHPSESSID=1"])])
        cookies = next(r for r in results if r["id"] == "cookies")
        self.assertEqual((cookies["passed"], cookies["earned"]), (False, 0))
        self.assertIn("PHPSESSID", cookies["detail"])

    def test_links_stay_on_the_site_with_sign_in_first(self):
        html = b"""<a href="/about#team">A</a><a href="/about">A</a><a href="/map.pdf">P</a><a href="/">Home</a>
            <a href="https://evil.com/">E</a><a href="https://notexample.com/">N</a><a href="mailto:a@example.com">M</a>
            <a href="http://[bad">B</a><a>none</a><a href="https://accounts.example.com/start">S</a>"""
        self.assertEqual(scanner.find_links(html, "https://www.example.com/"),
                         ["https://accounts.example.com/start", "https://www.example.com/about"])

    def test_gov_uk_is_not_one_site(self):
        self.assertTrue(scanner.same_site("my.leeds.gov.uk", "www.leeds.gov.uk"))
        self.assertFalse(scanner.same_site("www.leeds.gov.uk", "www.gov.uk"))

    def test_only_visits_allowed_pages_on_public_addresses(self):
        class Reply:
            raw = None
            def __init__(self, url, body="", status=200):
                self.url, self.text, self.content, self.status_code, self.ok = url, body, body.encode(), status, status < 400
                self.headers = {"Content-Type": "text/html"}

        visited = []
        def fake_get(url, user_agent):
            visited.append(url)
            if url.endswith("/robots.txt"):
                return Reply(url, "User-agent: *\nDisallow: /private")
            return Reply("https://elsewhere.com/" if url.endswith("/away") else url, status=404 if url.endswith("/gone") else 200)

        def fake_public(host):
            if host == "internal.example.com":
                raise ValueError("private")

        home = snapshot() | {"links": ["https://internal.example.com/x", "https://example.com/private", "https://example.com/a",
                                       "https://example.com/away", "https://example.com/gone", "https://example.com/b",
                                       "https://example.com/too-many"]}
        with mock.patch.object(scanner, "get", fake_get), mock.patch.object(scanner, "assert_public", fake_public):
            pages = scanner.other_pages(home, "UA")
        self.assertEqual([p["url"] for p in pages], ["https://example.com/a", "https://example.com/b"])
        self.assertEqual(visited.count("https://example.com/robots.txt"), 1)
        for never in ("https://internal.example.com/x", "https://example.com/private", "https://example.com/too-many"):
            self.assertNotIn(never, visited)


class InputTest(unittest.TestCase):
    def test_normalise_host(self):
        self.assertEqual(scanner.normalise_host("https://WWW.Example.com/page?x=1"), "www.example.com")
        self.assertEqual(scanner.normalise_host("example.com"), "example.com")
        with self.assertRaises(ValueError):
            scanner.normalise_host("ftp://example.com")

    def test_refuses_local_addresses(self):
        for host in ("localhost", "127.0.0.1", "192.168.1.1", "169.254.169.254"):
            with self.assertRaises(ValueError):
                scanner.assert_public(host)


class DefconTest(unittest.TestCase):
    def test_band_edges(self):
        cases = {100: 5, 90: 5, 89: 4, 75: 4, 74: 3, 60: 3, 59: 2, 40: 2, 39: 1, 0: 1}
        self.assertEqual({score: scanner.defcon(score)["level"] for score in cases}, cases)


class FailureMessageTest(unittest.TestCase):
    def test_explains_each_kind_of_failure(self):
        import requests
        reset = requests.ConnectionError("('Connection aborted.', ConnectionResetError(10054, 'forcibly closed'))")
        self.assertIn("network may be blocking", scanner.explain_failure("x.com", reset))
        self.assertIn("didn't answer", scanner.explain_failure("x.com", requests.Timeout()))
        self.assertIn("certificate", scanner.explain_failure("x.com", requests.exceptions.SSLError()))
        self.assertEqual(scanner.explain_failure("x.com", requests.ConnectionError("refused")), "Couldn't connect to x.com.")


class BotProtectionTest(unittest.TestCase):
    """take_snapshot falls back to the tool identity when the browser one is blocked."""

    def run_with(self, blocked_for):
        calls = []

        def fake_fetch(host, user_agent):
            calls.append(user_agent)
            return snapshot() | {"blocked_status": 403 if user_agent in blocked_for else None}

        original_fetch, original_public = scanner.fetch_snapshot, scanner.assert_public
        scanner.fetch_snapshot, scanner.assert_public = fake_fetch, lambda host: None
        try:
            return scanner.take_snapshot("example.com"), calls
        finally:
            scanner.fetch_snapshot, scanner.assert_public = original_fetch, original_public

    def test_browser_identity_used_when_not_blocked(self):
        snap, calls = self.run_with(blocked_for=())
        self.assertEqual((snap["scanned_as"], len(calls)), ("browser", 1))

    def test_falls_back_to_tool_identity(self):
        snap, calls = self.run_with(blocked_for=(scanner.BROWSER_UA,))
        self.assertEqual((snap["scanned_as"], calls), ("tool", [scanner.BROWSER_UA, scanner.TOOL_UA]))

    def test_reports_when_both_blocked(self):
        with self.assertRaisesRegex(ValueError, "bot protection"):
            self.run_with(blocked_for=(scanner.BROWSER_UA, scanner.TOOL_UA))


class GlossaryTest(unittest.TestCase):
    def terms(self, text):
        return [scanner.WORDS[word] for word in re.findall(scanner.WORD_PATTERN, text)]

    def test_finds_words_but_not_parts_of_addresses(self):
        self.assertEqual(self.terms("http:// redirected to https://."), ["http", "redirect", "https"])
        self.assertEqual(self.terms("No X-Content-Type-Options: nosniff header."), ["X-Content-Type-Options", "headers"])
        self.assertEqual(self.terms("Login cookies missing Secure or HttpOnly: cookiesession1."), ["login cookies", "Secure", "HttpOnly"])
        self.assertEqual(self.terms("3 of 5 pages pass. www.example.com/help/cookies/scripts: cookies.example.com"), [])
        self.assertEqual(self.terms("DEFCON 5: Secure"), ["DEFCON"])

    def test_every_check_has_explained_words(self):
        self.assertLessEqual(set(scanner.WORDS.values()), set(scanner.GLOSSARY))
        for check in scanner.CHECKS:
            for text in (check["name"], check["fix"], check["gap"]):
                self.assertTrue(self.terms(text), text)


class SummaryTest(unittest.TestCase):
    def test_sector_averages_and_gap(self):
        def site(sector, score, csp):
            checks = [{"id": c["id"], "passed": c["id"] != "csp" or csp} for c in scanner.CHECKS]
            return {"sector": sector, "score": score, "checks": checks, "host": f"{sector}{score}"}

        sites = [site("A", 80, True), site("A", 60, False), site("B", 40, False),
                 {"sector": "B", "score": None, "checks": [], "host": "down", "error": "x"}]
        s = scanner.summarise(sites)
        self.assertEqual(s["scanned"], 3)
        self.assertEqual(len(s["failed"]), 1)
        self.assertEqual(s["sector_avg"], {"A": 70, "B": 40})
        self.assertEqual(s["gap_text"], "have pages with no Content-Security-Policy")
        self.assertEqual(s["gap_pct"], 67)
        self.assertEqual(s["lowest"][0]["score"], 40)


if __name__ == "__main__":
    unittest.main()
