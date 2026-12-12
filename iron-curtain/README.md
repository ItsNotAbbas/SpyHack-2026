# Iron Curtain

Scores UK public-sector websites out of 100 on 9 passive security checks, gives each one a DEFCON rating, and compares universities, local councils and NHS trusts.

SpyHack '26 entry for the Solutions main challenge, based on NCSC problem book CC3: "How do we create and adopt meaningful measures of cyber security?"

![The front page](screenshots/overview.png)

## Run it
You need Python 3. These commands are for PowerShell on Windows:

```powershell
py -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe app.py
```

Then open http://127.0.0.1:5000.

| Command | What it does |
|---|---|
| `.\.venv\Scripts\python.exe scanner.py` | Rescans every site in `sites.csv` |
| `.\.venv\Scripts\python.exe -m unittest` | Runs the tests |

## How it works
- `scanner.py` visits a site's home page and up to 4 pages it links to, runs the 9 checks and works out the score.
- `app.py` shows the results as web pages.
- `results.json` holds our scan of 30 sites from 12 December 2026.

Scans only make normal page visits and look up public email records. There are no logins, port scans or attacks.

## Limits
- A score shows which visible protections are in place. It doesn't prove that a site is secure.
- The app is meant to run on your own computer. Before hosting it publicly, it needs to check every redirect and limit how often people can scan.
