# Return on Action

An agent that turns messy sustainability data into a board-ready business case, with every number traceable to its source.

It answers three questions: **what should we do next, what's the impact, and what's the return**, financially and environmentally.

## How it works for a user

1. **Reports list.** Every report is one row with its headline numbers. A finished sample report is there on first visit.
2. **+ Create report.** Drag in as many files as you like: bill exports from any number of suppliers, a sites list, and notes or emails. Files are recognised by their columns, not their names, and common column names (Location, Consumption, Amount…) are understood.
3. **The report opens finished.** The answer is at the top (invest → saved → emissions → net value). Tick actions in or out and everything updates.

Reports are kept in the browser (no database in this demo).

## What it does

1. **Ingest:** reads energy bills, a sites register and a free-text email. It fixes site names, mixed date formats and units, duplicates, a 10× meter typo and an estimated bill, and pulls missing readings out of the email. Each fix is listed with a confidence score.
2. **Footprint:** annual kWh and tCO2e per site, using DESNZ 2025 emission factors.
3. **Recommend:** candidate actions (LED, heat pump, solar, heating controls, destratification, green tariff) based on each site's facts. If an AI key is set, it adds site-specific reasoning and risks.
4. **Simulate:** payback, NPV, £ per tonne and the best plan within budget, found by trying every combination. Sliders re-price the plan instantly.
5. **Brief:** a one-page business case for the board.

- **Evidence:** click any number to see how it was calculated, what it was built from, and the file and row it came from.
- **Memory:** reject an action or correct an assumption and the agent remembers it on the next run.
- **Honesty:** green-tariff tonnes are kept separate from physical (location-based) reductions.

## Stack

Next.js, React and TypeScript in front; a Python agent behind it, built with **LangGraph** (`ingest → footprint → recommend → simulate → brief`) and served by FastAPI. The AI steps use OpenAI and are optional; without a key the agent runs on rules and the UI says so.

## Run it

```bash
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt uvicorn
npm install
cp .env.example .env.local   # optional: add OPENAI_API_KEY to switch on the AI steps
npm run dev               # web on :3000, agent API on :8000
```

## Evals

```bash
npm run eval
```

26 checks covering site matching, date parsing, extraction from free text, the full pipeline on the messy sample, plan optimality, and a check that **every number in the board brief comes from the data** (no invented figures). With a key set, the AI path is evaluated too. A failing check exits non-zero, so the evals can gate CI.

## Notes

- The sample data is for a fictional company.
- Defaults are official UK figures where they exist (DESNZ energy prices and solar costs and output, UK ETS carbon price, Green Book discount rate, a government-funded heat pump field trial). Other figures come from Carbon Trust guidance or are labelled as estimates.
- Every action shows where each figure comes from (Official UK data / Industry guide / Estimate), and any figure can be corrected in the app.

## Deploy on Vercel

The app is served at **/Annwn** only (nothing at `/`), every page and response is marked no-index, and
`/robots.txt` disallows everything.

1. Push this repo to GitHub (private) and import it in Vercel (Add New → Project). Framework: Next.js; leave the rest.
2. In the Vercel project, **Settings → Environment Variables**, add:
   - `OPENAI_API_KEY`: your OpenAI key (switches on the AI steps)
   - `DEMO_PASSWORD`: the password to send with the link (without it the demo is open)
   - `OPENAI_MODEL`: optional, defaults to `gpt-4.1-mini`
3. Deploy (or Redeploy after adding variables). Share `https://<your-domain>/Annwn` and the password.

Keys stay in Vercel and are read only by the server; they are never sent to the browser or stored in git.
Locally, put the same variables in `.env.local` (git-ignored).
