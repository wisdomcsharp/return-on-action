# Return on Action

Turn a pile of energy bills, a sites list and a few emails into a costed carbon plan, a board business case and an emissions disclosure, with every number traceable to its source.

It answers three questions: **what should we do next, what is the impact, and what is the return?**

**Live demo:** [return-on-action.vercel.app](https://return-on-action.vercel.app) (private; password required)

## What it does

1. **Reads messy data.** Bill exports from any supplier, a sites list, free-text emails. It fixes duplicates, typos, mixed formats and estimated bills, and fills gaps from the emails. Every fix is listed.
2. **Works out the footprint.** Scope 1 and 2 per site, using official UK emission factors.
3. **Recommends actions.** LED, heat pumps, solar, heating controls and more, based on each site's facts.
4. **Prices the plan.** Payback, net value and the best set of actions within a budget. Change any assumption and it re-plans instantly.
5. **Writes the reports.** A one-page board case, and a disclosure draft with a checklist of what to confirm before publishing.
6. **Counts what's beyond energy.** Fuel-card exports, heating oil and LPG, refrigerant top-ups, water bills, waste registers and travel exports are counted row by row with the UK government's 2025 conversion factors (full set). Each factor names the sheet and row it came from. Other fuels, vehicles and refrigerants go into Scope 1 and the total, and vehicle fuel into the SECR energy figure. Water, waste and travel are reported as Scope 3, beside the total. What can't be counted (an email mentioning the vans, a supplier asking about plastics) becomes an item to triage, with its source, an owner and a drafted message, and the disclosure flags it until the records arrive. It connects data too: water bills joined to floor areas show which site may have a leak.
7. **Maps to the frameworks.** The disclosure draft shows what the report already answers for SECR, UK SRS, CSRD (ESRS E1), CDP and TCFD, requirement by requirement, with links to the evidence. Gaps get a fix in the app or a drafted request to whoever holds the answer. It also reads the company's own board minutes, risk registers and policies, quoting the passage behind each match. Anyone can type an answer for a gap; it's recorded with their name and the date and shown as stated by the team, not evidenced. It's a map of the climate requirements, not a compliance check, and it never claims governance, risk or scenario work from bills.
8. **Answers questions.** Ask anything about a report. Answers come only from its data: every sentence cites its evidence, a sentence using a figure that isn't in the report is removed, and what the data can't answer is said.

Click any number to see how it was calculated and the file and row it came from.

Try it with **a sample company**: each click makes up a new one (2 to 5 UK sites, a year of messy bills, an email, and often fuel cards, an F-gas log, a waste register or travel), so no two demo reports are the same. It reads CSV, Excel, PDF bills, and photos or scans of bills (these need the AI). It works with whatever you have. Bills without a sites list, a sites list without bills (energy is then estimated from CIBSE TM46 benchmarks for each site's size), or both. Anything estimated is flagged, and you can add or remove files later and rebuild the report.

## Built to be trusted

- **Sourced defaults.** Prices, costs and factors come from official UK data where it exists, and every figure is labelled with its source.
- **AI is checked.** Any number the AI writes must exist in the data; if it doesn't, the rules-based text is used instead.
- **It learns from your team.** Quotes, corrections and rejected actions are recorded with who, when and why, shared by everyone who signs in, and used in every report.
- **No made-up figures.** Anything the data can't support (market-based Scope 2, Scope 3) is shown as a task, not a number.

## Stack

Next.js and TypeScript in front. A Python agent behind it, built with LangGraph and served by FastAPI:

```
ingest → footprint → recommend → simulate → brief → disclose → uncover
```

The AI steps use OpenAI and are optional; without a key the agent runs on rules and says so. Reports and decisions are stored in Postgres (Neon) when a database is connected, and in the browser otherwise.

## Run it

```bash
python3 -m venv .venv && .venv/bin/pip install -r requirements-dev.txt uvicorn
npm install
npm run dev      # web on :3000, agent on :8000
```

Open `http://localhost:3000`. Optional settings go in a `.env.local` file (see `.env.example`):

| Variable | What it does |
|---|---|
| `OPENAI_API_KEY` | Switches on the AI steps |
| `OPENAI_MODEL` | The model to use (default `gpt-4.1-mini`) |
| `DATABASE_URL` | Postgres connection string; turns on shared team storage |
| `DEMO_PASSWORD` | Puts the app behind a sign-in page; everyone with the password shares one workspace |

## Project layout

```
api/                    Python, served by FastAPI (on Vercel, api/index.py is the function)
  index.py              HTTP routes: analyse, simulate, ask, frameworks, extract, sample, store
  store.py              Team storage in Postgres, one space per password
  agent/
    graph.py            The LangGraph pipeline: every node, and the evidence behind every figure
    clean.py            Reading messy CSVs: site names, dates, units, duplicates, typos
    extract.py          Reading PDFs, Excel and photos (the photos and scans need the AI)
    activity.py         Fuel, vehicles, refrigerants, water, waste and travel × DESNZ 2025 factors
    reference.py        Official UK prices, factors and costs, each with its source
    finance.py          Costs, savings, NPV, and the best plan within budget
    uncover.py          Also found: items beyond electricity and gas, to triage
    frameworks.py       SECR, UK SRS, CSRD, CDP, TCFD: requirement by requirement
    ask.py              Answers questions only from the report, every sentence cited
    samples.py          Made-up sample companies, messy on purpose
    llm.py              The optional AI calls (none of them is trusted without a check)
app/                    Next.js entry: page.tsx (routes), layout and styles
components/             One file per part of the screen: ReportView, Plan, Fixes, Disclosure, Frameworks…
lib/                    Types, formatting and the API client shared by the components
tests/                  pytest, one file per area; conftest.py holds the shared sample report
data/sample/            The fixed sample company
```

## Tests

```bash
npm test          # 123 tests, rules only: fast, free, same answer every time
npm run test:ai   # the same tests with the AI steps on (uses the key in .env.local)
npm run typecheck
```

They cover data cleaning, the footprint, plan quality, the disclosure, items beyond energy and their factors, documents and typed answers, the framework map, answers to questions, and that every number in the reports comes from the data. They run on every push (GitHub Actions).

---

Sample data is for a fictional company.
