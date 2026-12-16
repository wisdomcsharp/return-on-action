# Return on Action

Turn a pile of energy bills, a sites list and a few emails into a costed carbon plan, a board business case and an emissions disclosure, with every number traceable to its source.

It answers three questions: **what should we do next, what is the impact, and what is the return?**

## What it does

1. **Reads messy data.** Bill exports from any supplier, a sites list, free-text emails. It fixes duplicates, typos, mixed formats and estimated bills, and fills gaps from the emails. Every fix is listed.
2. **Works out the footprint.** Scope 1 and 2 per site, using official UK emission factors.
3. **Recommends actions.** LED, heat pumps, solar, heating controls and more, based on each site's facts.
4. **Prices the plan.** Payback, net value and the best set of actions within a budget. Change any assumption and it re-plans instantly.
5. **Writes the reports.** A one-page board case, and a disclosure draft with a checklist of what to confirm before publishing.

Click any number to see how it was calculated and the file and row it came from.

## Built to be trusted

- **Sourced defaults.** Prices, costs and factors come from official UK data where it exists, and every figure is labelled with its source.
- **AI is checked.** Any number the AI writes must exist in the data; if it doesn't, the rules-based text is used instead.
- **It learns from you.** Quotes, corrections and rejected actions are recorded with who, when and why, and used in every report.
- **No made-up figures.** Anything the data can't support (market-based Scope 2, Scope 3) is shown as a task, not a number.

## Stack

Next.js and TypeScript in front. A Python agent behind it, built with LangGraph and served by FastAPI:

```
ingest → footprint → recommend → simulate → brief → disclose
```

The AI steps use OpenAI and are optional; without a key the agent runs on rules and says so.

## Run it

```bash
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt uvicorn
npm install
npm run dev      # web on :3000, agent on :8000
```

Open `http://localhost:3000/Annwn`. To switch on the AI steps, add `OPENAI_API_KEY` to a `.env.local` file (see `.env.example`).

## Tests

```bash
npm run eval
```

46 checks covering data cleaning, the footprint, plan quality, the disclosure, and that every number in the reports comes from the data.

---

Sample data is for a fictional company.
