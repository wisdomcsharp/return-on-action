<p align="center">
  <img src="docs/banner.svg" alt="Return on Action: open-source carbon accounting agent that turns energy bills into Scope 1, 2 and 3 emissions, a costed decarbonisation plan and SECR, UK SRS and CSRD disclosure drafts" width="100%">
</p>

<p align="center">
  <a href="https://github.com/wisdomcsharp/return-on-action/actions/workflows/tests.yml"><img alt="Tests" src="https://github.com/wisdomcsharp/return-on-action/actions/workflows/tests.yml/badge.svg"></a>
  <img alt="Python 3.9+" src="https://img.shields.io/badge/python-3.9%2B-3776AB?logo=python&logoColor=white">
  <img alt="Next.js 15" src="https://img.shields.io/badge/Next.js-15-000000?logo=nextdotjs&logoColor=white">
  <img alt="LangGraph" src="https://img.shields.io/badge/agent-LangGraph-1C3C3C">
  <img alt="DESNZ 2025 factors" src="https://img.shields.io/badge/emission%20factors-DESNZ%202025-db7a30">
  <img alt="Maps to SECR, UK SRS, CSRD, CDP, TCFD" src="https://img.shields.io/badge/maps%20to-SECR%20%C2%B7%20UK%20SRS%20%C2%B7%20CSRD%20%C2%B7%20CDP%20%C2%B7%20TCFD-464668">
</p>

<p align="center">
  <b>An open-source carbon accounting agent for UK organisations.</b><br>
  It reads the energy bills, fuel cards, purchase ledgers, HR exports, meter data and emails a company already has,<br>
  works out Scope 1, 2 and 3 emissions, builds a costed decarbonisation plan within budget, and drafts the disclosure<br>
  for sign-off, with every figure traceable to its source.
</p>

<p align="center">
  <a href="https://return-on-action.vercel.app"><b>Live demo</b></a> (password protected) ·
  <a href="#what-it-does">What it does</a> ·
  <a href="#see-it">See it</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#faq">FAQ</a>
</p>

<br>

<p align="center">
  <img src="docs/gifs/tour.gif" alt="A 20-second tour: the sample company's home page, then a report: £208k invested saves £29k a year and cuts emissions by 10%; Your data with monthly energy, emissions by site, suppliers and workforce; the best plan; and the board business case" width="92%">
  <br><sub>A 20-second tour of the sample company: its reports and what we know, then one report's data, best plan and board case.</sub>
</p>

## Why

Carbon reporting usually starts with weeks of spreadsheet work: supplier exports in different formats, missing months, estimated bills, a meter reading with an extra zero. The result is a number that's hard to check, and a list of "opportunities" with no prices on them.

Return on Action does that work in minutes and shows its working. It answers the three questions a board actually asks: **what should we do next, what will it cut, and what's the return?**

## What it does

<table>
<tr>
<td width="50%" valign="top">

**Cleans messy data**<br>
Bill exports from any supplier, sites lists, emails, PDFs, Excel and photos of bills. Duplicates, typos, mixed units (kWh, MWh, therms) and estimated bills are fixed, missing months are filled from emails, and every fix is listed.

</td>
<td width="50%" valign="top">

**Works out the footprint**<br>
Scope 1 and 2 emissions per site, location-based and market-based, using the UK government's 2025 conversion factors and the GHG Protocol's operational control boundary.

</td>
</tr>
<tr>
<td valign="top">

**Counts everything beyond energy**<br>
Fleet fuel, heating oil, LPG, refrigerant top-ups, water, waste and business travel, row by row with official factors. What can't be counted yet becomes a task with an owner and a drafted request.

</td>
<td valign="top">

**Builds the plan that pays back**<br>
LED lighting, heating controls, heat pumps, solar PV and more, costed per site. It picks the best set of actions within your budget by net present value, and re-plans as you change any assumption.

</td>
</tr>
<tr>
<td valign="top">

**Writes the reports**<br>
A one-page board business case, and an emissions disclosure draft with a checklist of what to confirm before publishing.

</td>
<td valign="top">

**Maps to the frameworks**<br>
Requirement by requirement for SECR, UK SRS (IFRS S2), CSRD (ESRS E1), CDP and TCFD. It reads board minutes and policies for governance and risk evidence, quoting the passage it found.

</td>
</tr>
<tr>
<td valign="top">

**Answers questions from the data**<br>
Ask anything about a report. Every sentence cites its source, any figure that isn't in the report is removed, and what to do comes back as steps, each with an owner.

</td>
<td valign="top">

**Learns from your team**<br>
Supplier quotes, corrected readings, typed answers and rejected actions are recorded with who, when and why, and used in every report after.

</td>
</tr>
<tr>
<td valign="top">

**Measures the value chain and the workforce**<br>
Purchase ledgers become Scope 3 purchased goods by supplier, with Defra's spend-based multipliers, until each supplier's own figure replaces the estimate. HR and incident exports give the workforce figures CSRD asks for.

</td>
<td valign="top">

**Stays live**<br>
Connect a CSV link (a Google Sheet or any export) or let meters and building systems push readings to a private address. Half-hourly data shows what runs out of hours, measured against the building's own quietest nights.

</td>
</tr>
<tr>
<td valign="top">

**Keeps one model of the company**<br>
Each company is its own space, switched or added from the header. Its reports, files and decisions join one picture of the business: sites over time, suppliers, who owns what, who decided and approved, and which methods each figure rests on. New reports start from it.

</td>
<td valign="top">

**Signs off with a trail**<br>
Draft, in review, approved: the approver must be someone other than the preparer, each approval locks the figures as a version, and any later change to the data shows exactly which figures moved.

</td>
</tr>
</table>

## See it

### Companies

Each company is its own space: its reports, its decisions and one picture of the business built from them. Switch or add one from the header (<kbd>⌘</kbd> <kbd>K</kbd>). It drops down the same way on a phone.

<p align="center">
  <img src="docs/gifs/companies.gif" alt="Opening the company switcher, creating Acme Foods Ltd, landing on its empty page, and switching back to the sample company" width="80%">
</p>

<p align="center">
  <img src="docs/screenshots/home.png" alt="The sample company's home page: its reports on the left and What we know beside them: 303 tCO2e a year, 3 sites, 10 suppliers, sites with their emissions by year, and the largest suppliers" width="92%">
  <br><sub><b>A company's home.</b> Its reports on the left. Beside them, what we know: emissions, sites over time, suppliers, who owns what, who decided and the methods used. New reports start from it.</sub>
</p>

<br>

### 1. Your data

<p align="center">
  <img src="docs/screenshots/data.png" alt="Energy by month for each site, emissions by site, and emissions beyond electricity and gas: water, refrigerants and fleet, counted with DESNZ 2025 factors" width="92%">
  <br><sub><b>Energy and emissions.</b> Monthly energy by site, emissions by site, and what's beyond electricity and gas. Every underlined number opens its calculation.</sub>
</p>

<p align="center">
  <img src="docs/screenshots/suppliers.png" alt="Suppliers: Scope 3 purchased goods and services, 76.4 tCO2e from £361k of spend, each supplier with its industry, spend, estimate and buttons to ask for or enter their own figure" width="80%">
  <br><sub><b>Suppliers.</b> A purchase ledger becomes Scope 3 by supplier with Defra's spend-based multipliers. The suppliers making up 80% of spend get a drafted request, and their own figure replaces the estimate.</sub>
</p>

<p align="center">
  <img src="docs/screenshots/people.png" alt="People and safety: 46 employees, 41 FTE, 37% women, 13% turnover, 2 lost-time injuries, 7.8 tCO2e per employee" width="80%">
  <br><sub><b>People and safety.</b> From an HR export and an incident log: the workforce figures CSRD ESRS S1 asks for, and emissions per employee.</sub>
</p>

<br>

### 2. Best plan

<p align="center">
  <img src="docs/gifs/plan.gif" alt="Dragging the budget slider: at £100k the plan drops to £88k invested and a 5% cut; at £420k it grows to £404k and 17%; back at £250k it returns to £208k and 10%" width="92%">
  <br><sub><b>Re-plans as you go.</b> Move the budget, or any assumption, and it picks the set of actions with the best net value that fits.</sub>
</p>

<p align="center">
  <img src="docs/screenshots/plan.png" alt="The best plan: budget, assumptions, and each action with its net value, cost, payback and tonnes of CO2e saved" width="80%">
  <br><sub><b>Every action, priced.</b> Cost, payback, net value and tonnes saved per site. Tick or untick any of them, or click one for the reasoning.</sub>
</p>

<br>

### 3. Reports

<p align="center">
  <img src="docs/gifs/signoff.gif" alt="Submitting the report for review as Priya Shah, approving it as Tom Okafor, then changing the plan: the report flags that the figures changed after approval and lists what moved" width="92%">
  <br><sub><b>Review and sign-off.</b> One person submits, someone else approves, and the figures are locked as a version. Change the data afterwards and it shows exactly which figures moved.</sub>
</p>

<p align="center">
  <img src="docs/screenshots/frameworks.png" alt="UK SRS requirements matched to the report: Scope 1 covered, Scope 2 and 3 partly covered, targets missing, actions and capital evidenced from board minutes" width="80%">
  <br><sub><b>Frameworks map.</b> What the report already answers for UK SRS, CSRD, SECR, CDP and TCFD, with evidence from the data and quotes from the company's own documents.</sub>
</p>

<br>

<table>
<tr>
<td width="64%" valign="top"><img src="docs/screenshots/ask.png" alt="Ask: what's still missing for UK SRS, answered with citations and a list of steps, each with an owner"><br><sub><b>Ask.</b> Answers only from the report, every sentence cited, with what to do as steps.</sub></td>
<td width="36%" valign="top"><img src="docs/screenshots/evidence.png" alt="Where this comes from: London HQ electricity emissions, 79.9 tCO2e, worked out as kWh times the emission factor"><br><sub><b>Every number is traceable.</b> Click a figure to see its formula, inputs and source rows.</sub></td>
</tr>
</table>

## How it works

A Python agent built with [LangGraph](https://github.com/langchain-ai/langgraph), behind a Next.js app. Each step writes every number it produces to an evidence store, so any figure can be traced back to a file, a row and a formula.

```mermaid
flowchart LR
    A[Bills, sites, emails,<br>PDFs, photos] --> B(ingest<br>clean and extract)
    B --> C(footprint<br>Scope 1, 2, 3)
    C --> D(recommend<br>actions per site)
    D --> E(simulate<br>NPV, best plan)
    E --> F(brief<br>board case)
    F --> G(disclose<br>disclosure draft)
    G --> H(uncover<br>also found,<br>frameworks map)
```

The AI steps (reading photos and messy text, writing the brief, answering questions) are optional. Without an API key the agent runs on rules and says so. With one, nothing the AI writes is trusted on its own: every number it uses must exist in the data, and every answer must cite the report.

## What it reads

| Source | Examples | Counted as |
|---|---|---|
| Energy bills | Supplier CSV or Excel exports, PDF bills, photos of bills | Electricity (Scope 2) and gas (Scope 1), by site and month |
| Sites list | Name, floor area, building type, heating | Intensity per m², and CIBSE TM46 benchmarks where bills are missing |
| Fuel and fleet | Fuel-card exports, heating oil and LPG deliveries, mileage | Scope 1, and energy use for SECR |
| Refrigerants | F-gas logs: R410A, R32, R134a, R404A, R407C and R22 top-ups | Scope 1 |
| Water, waste, travel | Water bills, waste registers by stream and route, flights, rail, taxis, hotels | Scope 3, reported beside the Scope 1 and 2 total |
| Purchase ledger | Accounting exports: supplier, category, net amount (Xero, Sage, QuickBooks or any CSV) | Scope 3 purchased goods and services, by supplier |
| People | HR exports (site, gender, contract, FTE, start and leave dates) and incident logs | CSRD ESRS S1 workforce and safety figures, and emissions per employee |
| Half-hourly electricity | Smart meter or AMR exports, or a live feed | Out-of-hours use and what looks avoidable |
| Documents | Board minutes, risk registers, policies, emails | Evidence for governance, risk, targets and transition plans |

## Sources and standards

- **Emission factors:** [UK government GHG conversion factors for company reporting 2025](https://www.gov.uk/government/collections/government-conversion-factors-for-company-reporting) (DESNZ, full set). Each factor in the code names the sheet and row it was read from.
- **Spend-based factors:** [Defra and University of Leeds spend-based emissions multipliers by SIC, 2023](https://www.gov.uk/government/statistics/uks-carbon-footprint/carbon-footprint-for-the-uk-and-england-to-2023) (kgCO2e per £, excluding VAT; Open Government Licence). Defra describes them as an initial assessment, so each estimate is labelled and replaced by the supplier's own figure when one is given.
- **Boundary:** GHG Protocol Corporate Standard, operational control.
- **Prices and costs:** DESNZ quarterly energy prices, DESNZ solar PV cost data and Feed-in Tariff load factors, each figure labelled with its source in the app.
- **Frameworks mapped:** SECR (Streamlined Energy and Carbon Reporting), UK Sustainability Reporting Standards S1 and S2, CSRD with ESRS E1, CDP climate change, and TCFD (now carried on in IFRS S2).

The frameworks view maps climate, supplier and workforce requirements to the report's data. It isn't a compliance check or legal advice.

## Quick start

Run it on your own computer in about five minutes. No coding needed: you copy four commands into a terminal.

**1. Install three free tools** (skip any you already have)

| Tool | What it's for | Get it |
|---|---|---|
| **Git** | Downloads this project | [git-scm.com/downloads](https://git-scm.com/downloads) |
| **Python 3.9 or newer** | Runs the part that reads your files and does the sums | [python.org/downloads](https://www.python.org/downloads/) |
| **Node.js 20 or newer** | Runs the screens you click around in | [nodejs.org](https://nodejs.org/) (pick "LTS") |

Works on Mac and Linux. On Windows, use [WSL](https://learn.microsoft.com/windows/wsl/install) (Microsoft's free Linux add-on) and run the commands there.

**2. Open a terminal** (on a Mac: press <kbd>⌘</kbd> + <kbd>Space</kbd>, type *Terminal*, press <kbd>Enter</kbd>) **and run:**

```bash
git clone https://github.com/wisdomcsharp/return-on-action.git
cd return-on-action
npm run setup
npm run dev
```

<details>
<summary><b>What each line does</b></summary>
<br>

- `git clone …` downloads the project into a new folder called `return-on-action`.
- `cd return-on-action` moves into that folder.
- `npm run setup` installs everything the app needs, one time only (a minute or two). The Python libraries that read your files and do the analysis go into a private `.venv` folder inside the project, so nothing is installed system-wide. Yellow `warn` lines are normal; only red `error` lines matter.
- `npm run dev` starts the app. Leave this window open while you use it.

</details>

**3. Open [http://localhost:3000](http://localhost:3000)** in your browser and click **Try with a sample company** to see a full report straight away. Each sample is made up, with a year of deliberately messy data.

To stop the app, click the terminal and press <kbd>Ctrl</kbd> + <kbd>C</kbd>. To start it again later, open a terminal, run `cd return-on-action`, then `npm run dev`.

**Optional: switch on the AI.** Everything works without it: the numbers, plan and reports come from rules and official factors. The AI adds reading photos and scanned PDFs, better wording, and answers to questions. To turn it on, copy `.env.example` to a new file called `.env.local`, paste your OpenAI key after `OPENAI_API_KEY=`, and restart the app.

<details>
<summary><b>If something goes wrong</b></summary>
<br>

| You see | Do this |
|---|---|
| `command not found: git`, `python3` or `npm` | That tool from step 1 isn't installed yet, or the terminal was open before you installed it. Install it, then open a new terminal. |
| `port 3000` or `8000` `already in use` | The app is already running in another terminal window. Use that one, or press <kbd>Ctrl</kbd> + <kbd>C</kbd> there first. |
| The page shows an error when you make a report | Look in the terminal for red text, press <kbd>Ctrl</kbd> + <kbd>C</kbd> and run `npm run dev` again. |
| Anything else | Delete the `.venv` and `node_modules` folders inside the project and run `npm run setup` again. |

</details>

<details>
<summary><b>Settings</b> (all optional, in <code>.env.local</code>)</summary>
<br>

| Variable | What it does |
|---|---|
| `OPENAI_API_KEY` | Switches on the AI steps |
| `OPENAI_MODEL` | The model to use (default `gpt-4.1-mini`) |
| `DATABASE_URL` | Postgres connection string; turns on shared team storage |
| `DEMO_PASSWORD` | Puts the app behind a sign-in page; everyone with the password shares one workspace |

</details>

<details>
<summary><b>Project layout</b></summary>
<br>

```
api/                    Python, served by FastAPI (on Vercel, api/index.py is the function)
  index.py              HTTP routes: analyse, simulate, ask, frameworks, extract, sample, store, model, feeds
  store.py              Team storage in Postgres, one space per password
  feeds.py              Live data: CSV links, readings pushed with a secret key, a sample meter
  agent/
    graph.py            The LangGraph pipeline: every node, and the evidence behind every figure
    clean.py            Reading messy CSVs: site names, dates, units, duplicates, typos
    extract.py          Reading PDFs, Excel and photos (the photos and scans need the AI)
    activity.py         Fuel, vehicles, refrigerants, water, waste and travel × DESNZ 2025 factors
    wider.py            Purchase ledgers × Defra spend factors, suppliers, workforce, half-hourly data
    model.py            The company model: every report and decision joined into one picture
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
data/factors/           Defra's spend-based multipliers, with their source and licence
docs/                   README banner and screenshots
```

</details>

## Tests

```bash
npm test          # 156 tests, rules only: fast, free, same answer every time
npm run test:ai   # the same tests with the AI steps on
npm run typecheck
```

They cover data cleaning, the footprint, plan quality, the disclosure, emissions beyond energy and their factors, document evidence and typed answers, the frameworks map, spend-based Scope 3 and supplier figures, workforce figures, out-of-hours electricity, the company model, live feeds and their safety checks, answers to questions, and that every number in a report comes from the data. They run on every push.

## FAQ

<details>
<summary><b>How do I calculate Scope 1 and Scope 2 emissions from energy bills?</b></summary>
<br>
Multiply each site's kWh by that year's conversion factor: natural gas burned on site is Scope 1, and purchased electricity is Scope 2. For 2025 the UK factors are 0.18296 kgCO2e per kWh for natural gas (gross calorific value) and 0.17700 for grid electricity. The hard part is the data: duplicate rows, estimated bills, missing months and typos. Return on Action cleans those first and shows each correction.
</details>

<details>
<summary><b>Does it calculate Scope 3?</b></summary>
<br>
Yes, for what's in your files: purchased goods and services from a purchase ledger (Defra's spend-based multipliers by industry, replaced by each supplier's own figure when they give one), water supply and treatment, waste by stream and route, and business travel (flights with radiative forcing, rail, taxis, mileage claims and hotel nights). Spend already counted from activity data, such as energy or fuel, is left out so nothing is counted twice. Categories with no data are listed as gaps with a drafted request, not guessed.
</details>

<details>
<summary><b>Is it a SECR or UK SRS compliance tool?</b></summary>
<br>
No. It produces a disclosure draft and shows, requirement by requirement, what the report already answers, what's missing and who can provide it. People still review and sign it off: the app records who submitted and who approved each version, and flags any change after approval.
</details>

<details>
<summary><b>Can it read PDF bills and photos?</b></summary>
<br>
Yes. Text PDFs and Excel files are read directly. Scanned PDFs and photos of bills need the AI step switched on, and every figure it reads is checked before it's used.
</details>

<details>
<summary><b>Does it need OpenAI?</b></summary>
<br>
No. Without an API key it runs entirely on rules: cleaning, the footprint, the plan, the reports and the frameworks map all work. The AI adds reading photos and free text, a written brief, and answers to open questions.
</details>

## Who it's for

- **Energy and sustainability managers** who need a defensible footprint and a plan the finance team will fund.
- **ESG and energy consultants** who want the data cleaning done before the analysis starts.
- **Finance teams** preparing SECR or UK SRS climate disclosures.
- **Developers** building carbon accounting or energy management software who want a traceable, tested reference.

---

<sub>Sample data is for fictional companies. Figures are estimates for planning: check quotes and factors before making investment or reporting decisions.</sub>
