# Analytical Report: FCFS vs. Preemptive Round Robin (RR)

**Course:** TMF2234 Operating Systems Lab
**Workload:** 100 synthetic processes, deterministic **LCG seed = 4** (group number)
Arrival ~ Uniform[0, 100] ms, Burst ~ Uniform[5, 50] ms, sorted by arrival then PID
**Context switch (CS) overhead:** fixed **1 ms** per switch
**Schedulers:** Non-preemptive **FCFS** baseline vs. **preemptive RR** with quantums **q1=3 ms**, **q2=10 ms**, **q3=25 ms**

> NOTE: seed **4** = your group number.

## Round Robin modeling assumptions
- Slice = `min(remaining_time, quantum)`; preempted process re-queued at **tail** (FIFO).
- Arrivals with `arrival_time <= t` are enqueued before re-queuing the preempted process; arrivals during a slice **and** during CS are captured.
- **CS charged on every slice end** — quantum-expiration preemption **and** burst completion (incl. final); **no CS during idle**; no CS before first dispatch.
- Response time locked at first slice start; `TAT = FT - AT`; `WT = TAT - BT` (CS time attributed inside turnaround); finish time before trailing CS.
- Total CS time = N_cs x 1 ms; CPU utilization = total burst / makespan; throughput = N / makespan x 1000.

## Results (seed 4, N=100, CS=1 ms)

| KPI | FCFS | RR q=3 ms | RR q=10 ms | RR q=25 ms |
|---|---|---|---|---|
| Total Makespan (ms) | 2706.57 | 3531.57 | 2910.57 | 2759.57 |
| Context Switches (N_cs) | 99 | 924 | 303 | 152 |
| Lost CS Overhead (ms) | 99 | 924 | 303 | 152 |
| CPU Utilization (%) | 96.28 | 73.79 | 89.54 | 94.44 |
| Avg Turnaround (ms) | 1285.45 | 2463.20 | 1926.71 | 1678.42 |
| Avg Waiting (ms) | 1259.39 | 2437.14 | 1900.65 | 1652.36 |
| Avg Response (ms) | 1259.39 | 195.99 | 512.63 | 996.67 |
| Throughput (procs / 1000 ms) | 36.95 | 28.32 | 34.36 | 36.24 |
| Total Burst (ms) | 2606 | 2606 | 2606 | 2606 |


## CSV artifacts
- `workload_seed_4_FCFS.csv` (FCFS baseline)
- `workload_seed_4_RR_q3.csv`, `workload_seed_4_RR_q10.csv`, `workload_seed_4_RR_q25.csv`
Same schema as the web app export; rows in completion order; `comparison.json` has raw KPIs.

## Observed trends (this run)
- **CS overhead grows sharply as quantum shrinks.** q1=3 ms produces 924 switches (924 ms lost, vs FCFS 99 ms / 99); q3=25 ms produces 152 (152 ms).
- **CPU utilization** FCFS 96.28% -> q1 73.79% -> q2 89.54% -> q3 94.44% (wasted cycles track lost CS time).
- **Makespan** FCFS 2706.57 ms -> q1 3531.57 -> q2 2910.57 -> q3 2759.57 ms; throughput inversely tracks it.
- **Fairness / response.** FCFS has no preemption, so late arrivals behind long bursts wait: avg response 1259.39 ms. RR keeps avg response low (q1 195.99, q2 512.63, q3 996.67 ms) at the price of higher avg turnaround/waiting.
- **Avg turnaround** FCFS 1285.45 ms -> q1 2463.2 -> q2 1926.71 -> q3 1678.42 ms; **avg waiting** 1259.39 -> 2437.14 -> 1900.65 -> 1652.36 ms.
- Lowest avg turnaround in this run: **FCFS** (1285.45 ms); best **RR** quantum by avg turnaround: **RR (q=25 ms)** (1678.42 ms).
- **q3=25 ms approaches FCFS** (few preemptions) but still differs: RR can preempt a long process to start shorter arrivals, and RR adds a trailing CS on final completion which FCFS does not.
- **Trade-off / optimum.** Small q -> great responsiveness, worst CS loss. Large q -> FCFS-like, little CS but worse response for short jobs. **q2=10 ms** is a balanced middle point; the best quantum depends on workload and on the 1 ms CS cost. (Delta vs FCFS, q2: makespan +204.00 ms, avgTAT +641.26 ms, avgRT -746.76 ms.)

## Discussion questions (suggested)
1. Why does total CS time = N_cs x 1 ms, and how does N_cs scale with quantum?
2. At what quantum does RR stop improving response time but keep adding CS waste?
3. FCFS has fewer CS yet worse avg response here — why (non-preemption vs. preemption)?
4. How sensitive are conclusions to CS=1 ms (e.g. CS=0 vs 1.0 vs 5.0)?
5. Why is q3=25 "approaches FCFS" but not identical?

## Reproduce
```
node scripts/generate_deliverables.js 4 100 1
# or use the web app: set RNG seed, pick FCFS / RR q1-q3, click "Run Simulation", "Export Workload (CSV)"
```

## Deliverable checklist (assignment)
- [x] Revised code: `executeScheduler` = preemptive RR (q configurable), `executeFCFS` baseline kept; synced to `build/`; Go binary rebuilt.
- [x] Exported CSV logs: FCFS + q1/q2/q3 (see artifacts).
- [x] Analytical report comparing FCFS vs three RR quantums (this file + `comparison.md`).
- [ ] **10-minute presentation video link** — record & add your link here (cannot be produced programmatically).
