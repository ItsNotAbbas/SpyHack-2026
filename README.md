# SpyHack 2026: our three entries

Our team entered three projects, one per challenge. Each folder is a complete project with its own README and run instructions.

| Folder | Project | Challenge |
|---|---|---|
| [`astra/`](astra/) | **ASTRA**: offline astronomical encryption. Keys come from a shared passphrase plus the real sky at an agreed time and place. Packages travel as sound between two laptops, as numbers-station groups or on paper. | Going Dark |
| [`iron-curtain/`](iron-curtain/) | **Iron Curtain**: scores UK public-sector websites out of 100 on 9 passive security checks, with a DEFCON rating, and compares universities, councils and NHS trusts. | Solutions main challenge (NCSC problem book CC3) |
| [`is-this-real/`](is-this-real/) | **Is this real?**: a desktop pet that fact-checks what is on your screen or what you hear, running local models through Ollama. Originally at [tszlokmarcuslam/Is-this-real-](https://github.com/tszlokmarcuslam/Is-this-real-). | Intelligence Evolved |

## Quick start

```powershell
# ASTRA (no install needed): open astra/index.html, or serve it for the microphone features
cd astra; npm test; python -m http.server 8765

# Iron Curtain
cd iron-curtain; py -m venv .venv; .\.venv\Scripts\python.exe -m pip install -r requirements.txt; .\.venv\Scripts\python.exe app.py

# Is this real? (needs Ollama, Rust and Node)
cd is-this-real; npm install; npm run dev
