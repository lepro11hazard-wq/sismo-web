# Sismo — multi-source tremor verification for Mount Cameroon

Mount Cameroon (Fako, 4,040 m) is one of Africa's most active volcanoes, and hundreds of thousands of people live on its slopes in Buea, Limbe and Tiko. When the ground shakes, the information is scattered. A few seismic stations see it. Simple seismoscopes record it. Residents feel it and talk about it by phone and SMS, sometimes as rumours or pranks. **Sismo fuses these three sources by time and place.** It locates the tremor, filters out noise, pranks and duplicates, and shows one event with an **explainable confidence score from 0 to 100** on a live 3D map. An analyst approves any public alert; Sismo never sends one on its own.

This repo is the **frontend** (plain HTML, CSS and JS, no build step). The backend, fusion engine and simulator are in the separate [`sismo-api`](https://github.com/lepro11hazard-wq/sismo-api) repo.

## Live links

| What | Link |
|---|---|
| Landing page | https://sismo-web.onrender.com |
| Live dashboard | https://sismo-web.onrender.com/dashboard.html |
| Citizen report (3 taps, works offline) | https://sismo-web.onrender.com/report.html |
| API docs (Swagger) | https://sismo-api-rbqc.onrender.com/docs |
| USSD | `*384*18985#` on the [Africa's Talking sandbox simulator](https://developers.africastalking.com/simulator) |

> Free hosting sleeps after 15 minutes. Open https://sismo-api-rbqc.onrender.com/ about a minute before the demo to wake it.

## 60-second demo

1. **Wake the API:** open https://sismo-api-rbqc.onrender.com/ and wait for `"status":"ok"`.
2. **Play:** open the [dashboard](https://sismo-web.onrender.com/dashboard.html) and press ▶. A simulated Buea tremor plays in 6 steps (station → seismoscopes → residents → fusion → score → analyst), and the confidence climbs **39 → 59 → 96**.
3. **Read the score:** open **Review** to see the score's parts, the gaps and conflicts, and the rejected Limbe prank.
4. **Approve:** press **Approve public alert**, then enter the analyst token and your name. The dashboard shows **"Alert approved by analyst"** with a **SANDBOX** line.
5. **SMS:** the alert arrives in the Africa's Talking sandbox simulator on the test numbers.
6. **Report as a resident:** dial `*384*18985#` in the simulator, or open [report.html](https://sismo-web.onrender.com/report.html) on a phone. The report appears live on the dashboard.

## How the fusion works (short)

Station picks, seismoscope records and citizen reports are grouped by time and place. Sismo locates the event from the stations' arrival times and checks each report against the shaking expected at its distance. It merges duplicates, rate-limits each phone, rejects pranks with a reason, and tracks each reporter's trust. The confidence (0–100) is **instruments /40 + seismoscopes /20 + citizens /30 + coherence /10**. Every change in the score is explained, and gaps and conflicts are listed. Full details are in the [sismo-api README](https://github.com/lepro11hazard-wq/sismo-api#how-the-fusion-works).

## Safety and privacy

- **Human approval before any alert.** The Approve button sends the analyst token in the `X-Analyst-Token` header. The token is kept only in the browser tab's `sessionStorage`, never in the code.
- **Phone numbers:** the report form sends the number once over HTTPS, and the server keeps only its SHA-256 hash. A report waiting offline keeps the number on the reporter's own phone until it is sent.
- **Sandbox only** for SMS and USSD.
- **Simulated data is labelled `SIMULATED`.** Real reports are not.

## Honest limitations

- **Simulated sensors:** station and seismoscope data and the Story-mode reports are simulated.
- **Approximate positions:** station, seismoscope and quarter positions must be verified on site.
- **Free hosting:** Render sleeps after 15 min, so the first load takes about 50 s.
- **SMS and USSD are sandbox only:** production needs a Cameroon short code.
- **Some pages are not rebuilt yet:** `sensor.html` and `lowband.html` are still early placeholders, and `dashboard-v2.html` is the old 2D dashboard, kept for reference.

## Pages

| Page | What it is |
|---|---|
| `index.html` | Landing page: scroll-driven eruption video, 3D Fako terrain that verifies a tremor as you scroll, sources, call to action |
| `dashboard.html` | Live 3D dashboard: stations, seismoscopes and report columns on real terrain; confidence and "why this score"; Story mode (`?play=1` autoplays); Analyst and Responder views; Approve |
| `report.html` | Citizen report in 3 big taps (felt? → strength → quarter), optional GPS and phone number, offline queue in `localStorage` |

## Tech stack

- Plain HTML, CSS and JavaScript (ES modules), no build tools.
- **Three.js r160** (in `vendor/`) for the 3D terrain. Heights come from real elevation data in `assets/terrain/dem.bin`, read with `fetch` so browser canvas noise can't change them. The texture is `relief.jpg`.
- Inter font; live data over the API's WebSocket `/ws/live`.
- The API address is set only in `js/config.js`: local runs use `http://127.0.0.1:8000`, the deployed site uses `https://sismo-api-rbqc.onrender.com`.
- Hosted as a Render Static Site (no build command, publish directory `.`).

## Run locally (Windows PowerShell)

Start sismo-api on port 8000 first (see its README). Then, in this folder:

```powershell
python serve.py
```

Open http://localhost:8080 (landing) or http://localhost:8080/dashboard.html.

`serve.py` is `http.server` plus HTTP Range requests, which the landing video needs to seek.

To rebuild the terrain after `tools/make_dem.py` regenerates `dem.png`:

```powershell
powershell -ExecutionPolicy Bypass -File tools\make_dem_bin.ps1
```

After changing CSS or JS, bump `?v=` in `dashboard.html` so browsers fetch the new files.

## Team

- _Name — role_ (to be filled in)
- _Name — role_
- _Name — role_
