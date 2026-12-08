#!/usr/bin/env node
/**
 * Generate assignment deliverables (FCFS baseline + Round Robin q1/q2/q3):
 *   - 4 CSV logs per process (same schema as the web app's "Export Workload")
 *   - KPI comparison table (JSON + Markdown)
 *   - draft analytical report (Markdown)
 *
 * Usage:
 *   node scripts/generate_deliverables.js [SEED] [N] [CS] [OUTDIR]
 *   SEED = your Group Number (RNG seed). Default 42 (app default; placeholder).
 *
 * Writes into OUTDIR (default: <project>/deliverables).
 */
'use strict';
const fs = require('fs');
const path = require('path');

// ---- Load the simulator engine from app.js without a browser ----
global.window = { addEventListener: () => {} };
global.document = {};
const appJs = fs.readFileSync(path.join(__dirname, '..', 'build', 'app.js'), 'utf8');
// eval in own scope; explicitly export what we need (works under 'use strict')
// eslint-disable-next-line no-eval
eval(appJs + '\n;globalThis.__sched = { generateSyntheticProcesses, executeScheduler, executeFCFS };');
const { generateSyntheticProcesses, executeScheduler, executeFCFS } = globalThis.__sched;

const seed = parseInt(process.argv[2], 10) || 42;     // group number
const N = parseInt(process.argv[3], 10) || 100;       // process count
const cs = Number.isFinite(parseFloat(process.argv[4])) ? parseFloat(process.argv[4]) : 1.0;
const outDir = process.argv[5] || path.join(__dirname, '..', 'deliverables');

const QUANTUMS = [3, 10, 25];                          // q1, q2, q3
const QNAMES = { 3: 'q=3 ms', 10: 'q=10 ms', 25: 'q=25 ms' };

fs.mkdirSync(outDir, { recursive: true });

const CSV_HEADER = 'PID,Arrival_Time_ms,Burst_Time_ms,Start_Time_ms,Finish_Time_ms,Turnaround_Time_ms,Waiting_Time_ms,Response_Time_ms';

function toCSV(result) {
    // match app.js export ordering (completion order) & numeric formatting
    let csv = CSV_HEADER + '\n';
    result.completed.forEach(p => {
        csv += `${p.pid},${p.arrival_time},${p.burst_time},${p.start_time},${p.finish_time},${p.turnaround_time},${p.waiting_time},${p.response_time}\n`;
    });
    return csv;
}

// Deterministic workload; reset per run (engine clones anyway)
function workload() { return generateSyntheticProcesses(N, seed); }

const runs = [];

// --- FCFS baseline ---
{
    const r = executeFCFS(workload(), cs);
    const file = `workload_seed_${seed}_FCFS.csv`;
    fs.writeFileSync(path.join(outDir, file), toCSV(r));
    runs.push({ algorithm: 'FCFS', quantum: null, file, ...r.metrics });
}

// --- Round Robin trials ---
for (const q of QUANTUMS) {
    const r = executeScheduler(workload(), cs, q);   // RR engine
    const file = `workload_seed_${seed}_RR_q${q}.csv`;
    fs.writeFileSync(path.join(outDir, file), toCSV(r));
    runs.push({ algorithm: `RR (${QNAMES[q]})`, quantum: q, file, ...r.metrics });
}

// --- Comparison artifacts ---
const KPIS = [
    ['makespan', 'Total Makespan (ms)'],
    ['contextSwitches', 'Context Switches (N_cs)'],
    ['totalCSTime', 'Lost CS Overhead (ms)'],
    ['cpuUtilization', 'CPU Utilization (%)'],
    ['avgTAT', 'Avg Turnaround (ms)'],
    ['avgWT', 'Avg Waiting (ms)'],
    ['avgRT', 'Avg Response (ms)'],
    ['throughput', 'Throughput (procs / 1000 ms)'],
    ['totalBurst', 'Total Burst (ms)']
];

fs.writeFileSync(path.join(outDir, 'comparison.json'), JSON.stringify({ seed, N, cs, runs }, null, 2));

function fmt(v) { return typeof v === 'number' ? (Number.isInteger(v) ? v : v.toFixed(2)) : v; }

// Markdown comparison table
const cols = ['FCFS', 'RR q=3 ms', 'RR q=10 ms', 'RR q=25 ms'];
let md = `| KPI | ${cols.join(' | ')} |\n|---|${cols.map(() => '---').join('|')}|\n`;
for (const [key, label] of KPIS) {
    md += `| ${label} | ${runs.map(r => fmt(r[key])).join(' | ')} |\n`;
}
fs.writeFileSync(path.join(outDir, 'comparison.md'), md);

// Draft analytical report
const fcfs = runs[0];
const q1 = runs[1], q2 = runs[2], q3 = runs[3];
const bestTAT = runs.reduce((a, b) => (a.avgTAT <= b.avgTAT ? a : b));           // across ALL schedulers
const bestRR_TAT = runs.slice(1).reduce((a, b) => (a.avgTAT <= b.avgTAT ? a : b)); // best RR only
function delta(a, b, key) { const d = b[key] - a[key]; return (d >= 0 ? '+' : '') + d.toFixed(2); }

const report = `# Analytical Report: FCFS vs. Preemptive Round Robin (RR)

**Course:** TMF2234 Operating Systems Lab
**Workload:** ${N} synthetic processes, deterministic **LCG seed = ${seed}** (group number)
Arrival ~ Uniform[0, 100] ms, Burst ~ Uniform[5, 50] ms, sorted by arrival then PID
**Context switch (CS) overhead:** fixed **${cs} ms** per switch
**Schedulers:** Non-preemptive **FCFS** baseline vs. **preemptive RR** with quantums **q1=3 ms**, **q2=10 ms**, **q3=25 ms**

> NOTE: seed **${seed}** ${seed === 42 ? 'is a PLACEHOLDER (app default). Re-run `node scripts/generate_deliverables.js <YOUR_GROUP_NUMBER>` to produce deliverables for your assigned seed.' : '= your group number.'}

## Round Robin modeling assumptions
- Slice = \`min(remaining_time, quantum)\`; preempted process re-queued at **tail** (FIFO).
- Arrivals with \`arrival_time <= t\` are enqueued before re-queuing the preempted process; arrivals during a slice **and** during CS are captured.
- **CS charged on every slice end** — quantum-expiration preemption **and** burst completion (incl. final); **no CS during idle**; no CS before first dispatch.
- Response time locked at first slice start; \`TAT = FT - AT\`; \`WT = TAT - BT\` (CS time attributed inside turnaround); finish time before trailing CS.
- Total CS time = N_cs x ${cs} ms; CPU utilization = total burst / makespan; throughput = N / makespan x 1000.

## Results (seed ${seed}, N=${N}, CS=${cs} ms)

${md}

## CSV artifacts
- \`${fcfs.file}\` (FCFS baseline)
- \`${q1.file}\`, \`${q2.file}\`, \`${q3.file}\`
Same schema as the web app export; rows in completion order; \`comparison.json\` has raw KPIs.

## Observed trends (this run)
- **CS overhead grows sharply as quantum shrinks.** q1=3 ms produces ${q1.contextSwitches} switches (${q1.totalCSTime} ms lost, vs FCFS ${fcfs.totalCSTime} ms / ${fcfs.contextSwitches}); q3=25 ms produces ${q3.contextSwitches} (${q3.totalCSTime} ms).
- **CPU utilization** FCFS ${fcfs.cpuUtilization}% -> q1 ${q1.cpuUtilization}% -> q2 ${q2.cpuUtilization}% -> q3 ${q3.cpuUtilization}% (wasted cycles track lost CS time).
- **Makespan** FCFS ${fcfs.makespan} ms -> q1 ${q1.makespan} -> q2 ${q2.makespan} -> q3 ${q3.makespan} ms; throughput inversely tracks it.
- **Fairness / response.** FCFS has no preemption, so late arrivals behind long bursts wait: avg response ${fcfs.avgRT} ms. RR keeps avg response low (q1 ${q1.avgRT}, q2 ${q2.avgRT}, q3 ${q3.avgRT} ms) at the price of higher avg turnaround/waiting.
- **Avg turnaround** FCFS ${fcfs.avgTAT} ms -> q1 ${q1.avgTAT} -> q2 ${q2.avgTAT} -> q3 ${q3.avgTAT} ms; **avg waiting** ${fcfs.avgWT} -> ${q1.avgWT} -> ${q2.avgWT} -> ${q3.avgWT} ms.
- Lowest avg turnaround in this run: **${bestTAT.algorithm}** (${bestTAT.avgTAT} ms); best **RR** quantum by avg turnaround: **${bestRR_TAT.algorithm}** (${bestRR_TAT.avgTAT} ms).
- **q3=25 ms approaches FCFS** (few preemptions) but still differs: RR can preempt a long process to start shorter arrivals, and RR adds a trailing CS on final completion which FCFS does not.
- **Trade-off / optimum.** Small q -> great responsiveness, worst CS loss. Large q -> FCFS-like, little CS but worse response for short jobs. **q2=10 ms** is a balanced middle point; the best quantum depends on workload and on the ${cs} ms CS cost. (Delta vs FCFS, q2: makespan ${delta(fcfs, q2, 'makespan')} ms, avgTAT ${delta(fcfs, q2, 'avgTAT')} ms, avgRT ${delta(fcfs, q2, 'avgRT')} ms.)

## Discussion questions (suggested)
1. Why does total CS time = N_cs x ${cs} ms, and how does N_cs scale with quantum?
2. At what quantum does RR stop improving response time but keep adding CS waste?
3. FCFS has fewer CS yet worse avg response here — why (non-preemption vs. preemption)?
4. How sensitive are conclusions to CS=${cs} ms (e.g. CS=0 vs 1.0 vs 5.0)?
5. Why is q3=25 "approaches FCFS" but not identical?

## Reproduce
\`\`\`
node scripts/generate_deliverables.js ${seed} ${N} ${cs}
# or use the web app: set RNG seed, pick FCFS / RR q1-q3, click "Run Simulation", "Export Workload (CSV)"
\`\`\`

## Deliverable checklist (assignment)
- [x] Revised code: \`executeScheduler\` = preemptive RR (q configurable), \`executeFCFS\` baseline kept; synced to \`build/\`; Go binary rebuilt.
- [x] Exported CSV logs: FCFS + q1/q2/q3 (see artifacts).
- [x] Analytical report comparing FCFS vs three RR quantums (this file + \`comparison.md\`).
- [ ] **10-minute presentation video link** — record & add your link here (cannot be produced programmatically).
`;
fs.writeFileSync(path.join(outDir, 'analytical_report.md'), report);

console.log(`Wrote ${runs.length} CSVs + comparison.{json,md} + analytical_report.md to ${outDir}`);
for (const r of runs) console.log(`  ${r.algorithm.padEnd(14)} makespan=${fmt(r.makespan)} CS=${r.contextSwitches} totalCS=${fmt(r.totalCSTime)} util=${fmt(r.cpuUtilization)}% avgTAT=${fmt(r.avgTAT)} avgWT=${fmt(r.avgWT)} avgRT=${fmt(r.avgRT)} thru=${fmt(r.throughput)} -> ${r.file}`);
