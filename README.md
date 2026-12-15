# Return on Action

An agent that turns messy sustainability data into a board-ready business case, with every number traceable to its source.

It answers three questions: **what should we do next, what's the impact, and what's the return**, financially and environmentally.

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
cp .env.example .env      # optional: add OPENAI_API_KEY to switch on the AI steps
npm run dev               # web on :3000, agent API on :8000
```

## Evals

```bash
npm run eval
```

26 checks covering site matching, date parsing, extraction from free text, the full pipeline on the messy sample, plan optimality, and a check that **every number in the board brief comes from the data** (no invented figures). With a key set, the AI path is evaluated too. A failing check exits non-zero, so the evals can gate CI.

## Notes

- The sample data is for a fictional company.
- Action costs and savings are typical UK assumptions. They're shown on every card and can be edited in the app.
