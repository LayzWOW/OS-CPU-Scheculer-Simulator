/**
 * =========================================================================
 * SECTION 1: DETERMINISTIC PSEUDO-RANDOM NUMBER GENERATOR (LCG)
 * =========================================================================
 * Ensures all student groups can test identical, reproducible workloads
 * by simply entering their assigned Group ID as the seed.
 */
class LCG {
    constructor(seed = 42) {
        this.m = 0x80000000; // 2^31
        this.a = 1103515245;
        this.c = 12345;
        this.state = seed ? Math.abs(Math.floor(seed)) : 42;
        if (this.state === 0) this.state = 1;
    }
    nextFloat() {
        this.state = (this.a * this.state + this.c) % this.m;
        return this.state / (this.m - 1);
    }
    uniform(min, max, decimals = 2) {
        const val = min + (max - min) * this.nextFloat();
        return parseFloat(val.toFixed(decimals));
    }
}

/**
 * =========================================================================
 * SECTION 2: SYNTHETIC WORKLOAD GENERATOR
 * =========================================================================
 * Constraints: N processes, Arrival Time in [0, 100] ms, Burst in [5, 50] ms.
 */
function generateSyntheticProcesses(count = 100, seed = 42) {
    const rng = new LCG(seed);
    const procs = [];
    for (let i = 1; i <= count; i++) {
        const at = rng.uniform(0.0, 100.0, 2);
        const bt = rng.uniform(5.0, 50.0, 2);
        procs.push({
            pid: i,
            arrival_time: at,
            burst_time: bt,
            remaining_time: bt,
            start_time: null,
            finish_time: 0,
            response_time: 0,
            waiting_time: 0,
            turnaround_time: 0
        });
    }
    // Sort strictly by arrival time; tie-break deterministically by PID
    return procs.sort((a, b) => a.arrival_time - b.arrival_time || a.pid - b.pid);
}

/**
 * =========================================================================
 * SECTION 3: SCHEDULER ENGINES WITH CONTEXT SWITCH OVERHEAD
 *   - executeScheduler(...)  -> PREEMPTIVE ROUND ROBIN (RR) [student target]
 *   - executeFCFS(...)       -> Non-preemptive FCFS baseline (unchanged)
 * =========================================================================
 */
function executeFCFS(initialProcs, csOverhead = 1.0) {
    // Deep clone input to avoid side effects
    const procs = initialProcs.map(p => ({
        ...p,
        remaining_time: p.burst_time,
        start_time: null,
        finish_time: 0,
        response_time: 0,
        waiting_time: 0,
        turnaround_time: 0
    }));

    const completed = [];
    const ganttEvents = []; // Stores { type: 'burst'|'cs'|'idle', label, duration, start, end }

    let currentTime = 0.0;
    let totalContextSwitches = 0;
    let totalCSOverhead = 0.0;
    let lastPid = null;

    for (let i = 0; i < procs.length; i++) {
        const p = procs[i];

        // 1. Advance clock if CPU is idle (No CS charged during pure idle transition)
        if (currentTime < p.arrival_time) {
            const idleSpan = parseFloat((p.arrival_time - currentTime).toFixed(4));
            ganttEvents.push({
                type: 'idle',
                label: 'IDLE',
                duration: idleSpan,
                start: currentTime,
                end: p.arrival_time
            });
            currentTime = p.arrival_time;
        }

        // 2. Incur Context Switch overhead (1.0 ms) when switching from another process
        if (lastPid !== null && lastPid !== p.pid && csOverhead > 0) {
            const csStart = currentTime;
            currentTime = parseFloat((currentTime + csOverhead).toFixed(4));
            totalContextSwitches++;
            totalCSOverhead += csOverhead;
            ganttEvents.push({
                type: 'cs',
                label: 'CS',
                duration: csOverhead,
                start: csStart,
                end: currentTime
            });
        }

        // 3. Process executes to full completion (Non-preemptive FCFS)
        p.start_time = currentTime;
        p.response_time = parseFloat((p.start_time - p.arrival_time).toFixed(2));

        const burstDuration = p.burst_time;
        ganttEvents.push({
            type: 'burst',
            label: `P${p.pid}`,
            duration: burstDuration,
            start: currentTime,
            end: parseFloat((currentTime + burstDuration).toFixed(4))
        });
        currentTime = parseFloat((currentTime + burstDuration).toFixed(4));

        // 4. Record process completion metrics
        p.finish_time = currentTime;
        p.turnaround_time = parseFloat((p.finish_time - p.arrival_time).toFixed(2));
        p.waiting_time = parseFloat((p.turnaround_time - p.burst_time).toFixed(2));

        lastPid = p.pid;
        completed.push(p);
    }

    // Compute System-Wide Aggregate KPIs
    const n = completed.length;
    const totalBurst = completed.reduce((sum, p) => sum + p.burst_time, 0);
    const totalTAT = completed.reduce((sum, p) => sum + p.turnaround_time, 0);
    const totalWT = completed.reduce((sum, p) => sum + p.waiting_time, 0);
    const totalRT = completed.reduce((sum, p) => sum + p.response_time, 0);
    const cpuUtilization = (totalBurst / currentTime) * 100.0;
    const throughput = (n / currentTime) * 1000.0; // Processes completed per 1,000 ms

    return {
        completed,
        ganttEvents,
        metrics: {
            makespan: parseFloat(currentTime.toFixed(2)),
            contextSwitches: totalContextSwitches,
            totalCSTime: parseFloat(totalCSOverhead.toFixed(2)),
            cpuUtilization: parseFloat(cpuUtilization.toFixed(2)),
            avgTAT: parseFloat((totalTAT / n).toFixed(2)),
            avgWT: parseFloat((totalWT / n).toFixed(2)),
            avgRT: parseFloat((totalRT / n).toFixed(2)),
            throughput: parseFloat(throughput.toFixed(4)),
            totalBurst: parseFloat(totalBurst.toFixed(2))
        }
    };
}

/**
 * =========================================================================
 * ROUND ROBIN (RR) SCHEDULER ENGINE WITH CONTEXT SWITCH OVERHEAD
 * =========================================================================
 * Preemptive quantum time-slicing on a dynamic FIFO ready queue.
 *
 * Semantics (assignment + in-page blueprint):
 *   - slice = min(remaining_time, quantum); preempted process re-queued at TAIL
 *   - processes with arrival_time <= t are enqueued before re-queuing preempted
 *     process; arrivals during slice AND during CS are captured
 *   - FIXED context-switch overhead charged on EVERY slice end:
 *       * quantum-expiration preemption  AND  * process burst completion
 *     (including the final completion); NO CS charged during pure idle
 *   - no CS before the very first dispatch
 *   - start_time/response_time locked at first slice start
 *   - finish_time at slice end BEFORE trailing CS; TAT=FT-AT; WT=TAT-BT
 *   - Gantt events: {type:'burst'|'cs'|'idle', label, duration, start, end}
 *   - same KPI shape/rounding as executeFCFS
 *
 * @param {Array}  initialProcs  processes (arrival_time, burst_time, pid, ...)
 * @param {number} csOverhead    fixed context-switch overhead in ms (1.0)
 * @param {number} quantum       time quantum in ms (q1=3 / q2=10 / q3=25)
 */
function executeScheduler(initialProcs, csOverhead = 1.0, quantum = 10.0) {
    const q = (quantum && quantum > 0) ? quantum : 10.0;

    const round4 = (v) => parseFloat(v.toFixed(4));
    const round2 = (v) => parseFloat(v.toFixed(2));

    // Deep clone + reset per-process runtime fields; order by arrival then PID
    const procs = initialProcs.map(p => ({
        ...p,
        remaining_time: p.burst_time,
        start_time: null,
        finish_time: 0,
        response_time: 0,
        waiting_time: 0,
        turnaround_time: 0
    })).sort((a, b) => a.arrival_time - b.arrival_time || a.pid - b.pid);

    const n = procs.length;
    const completed = [];
    const ganttEvents = [];

    const readyQueue = [];
    let procIdx = 0;             // index of next not-yet-enqueued process
    let currentTime = 0.0;
    let totalContextSwitches = 0;
    let totalCSOverhead = 0.0;

    // Enqueue every process whose arrival_time <= timeLimit (FIFO order)
    const enqueueArrived = (timeLimit) => {
        while (procIdx < n && procs[procIdx].arrival_time <= timeLimit) {
            readyQueue.push(procs[procIdx]);
            procIdx++;
        }
    };

    while (completed.length < n) {
        // CPU idle: advance clock across gap (no CS charged during idle)
        if (readyQueue.length === 0) {
            if (procIdx < n) {
                const nextArrival = procs[procIdx].arrival_time;
                if (currentTime < nextArrival) {
                    ganttEvents.push({
                        type: 'idle',
                        label: 'IDLE',
                        duration: round4(nextArrival - currentTime),
                        start: currentTime,
                        end: nextArrival
                    });
                    currentTime = nextArrival;
                }
                enqueueArrived(currentTime);
            }
            if (readyQueue.length === 0) break; // safety; shouldn't happen
        }

        // Pop front process
        const curr = readyQueue.shift();

        // Lock response time on first dispatch
        if (curr.start_time === null) {
            curr.start_time = currentTime;
            curr.response_time = round2(curr.start_time - curr.arrival_time);
        }

        // Execute one quantum slice
        const sliceStart = currentTime;
        const slice = Math.min(curr.remaining_time, q);
        currentTime = round4(currentTime + slice);
        curr.remaining_time = round4(curr.remaining_time - slice);
        const sliceEnd = currentTime;

        ganttEvents.push({
            type: 'burst',
            label: `P${curr.pid}`,
            duration: round4(slice),
            start: sliceStart,
            end: sliceEnd
        });

        // Capture arrivals occurring during the active burst slice
        enqueueArrived(sliceEnd);

        // ---- FIXED CONTEXT-SWITCH OVERHEAD on every slice end ----
        if (csOverhead > 0) {
            const csStart = currentTime;
            currentTime = round4(currentTime + csOverhead);
            totalContextSwitches++;
            totalCSOverhead += csOverhead;
            ganttEvents.push({
                type: 'cs',
                label: 'CS',
                duration: csOverhead,
                start: csStart,
                end: currentTime
            });
        }

        // Capture arrivals occurring during the context switch
        enqueueArrived(currentTime);

        if (curr.remaining_time <= 1e-9) {
            // ---- Process burst completed ----
            curr.finish_time = sliceEnd;                 // before trailing CS
            curr.turnaround_time = round2(curr.finish_time - curr.arrival_time);
            curr.waiting_time = round2(curr.turnaround_time - curr.burst_time);
            completed.push(curr);
        } else {
            // ---- Quantum expired: preempt, re-queue at TAIL ----
            readyQueue.push(curr);
        }
    }

    // Compute System-Wide Aggregate KPIs
    const totalBurst = completed.reduce((sum, p) => sum + p.burst_time, 0);
    const totalTAT = completed.reduce((sum, p) => sum + p.turnaround_time, 0);
    const totalWT = completed.reduce((sum, p) => sum + p.waiting_time, 0);
    const totalRT = completed.reduce((sum, p) => sum + p.response_time, 0);
    const cpuUtilization = currentTime > 0 ? (totalBurst / currentTime) * 100.0 : 0.0;
    const throughput = currentTime > 0 ? (n / currentTime) * 1000.0 : 0.0;

    return {
        completed,
        ganttEvents,
        metrics: {
            makespan: round2(currentTime),
            contextSwitches: totalContextSwitches,
            totalCSTime: round2(totalCSOverhead),
            cpuUtilization: round2(cpuUtilization),
            avgTAT: round2(totalTAT / n),
            avgWT: round2(totalWT / n),
            avgRT: round2(totalRT / n),
            throughput: parseFloat(throughput.toFixed(4)),
            totalBurst: round2(totalBurst)
        }
    };
}

/**
 * =========================================================================
 * SECTION 4: APPLICATION STATE & UI RENDERING
 * =========================================================================
 */
let currentDataset = [];
let activeSimulationResult = null;
let currentPage = 1;
let pageSize = 15;
let ganttZoom = 1.0;

// Deterministic color generator for Gantt burst slices
const processColors = [
    'bg-blue-600', 'bg-indigo-600', 'bg-sky-600', 'bg-teal-600',
    'bg-cyan-600', 'bg-emerald-600', 'bg-violet-600', 'bg-purple-600'
];

function runSimulation() {
    const n = parseInt(document.getElementById('inputN').value, 10) || 100;
    const seed = parseInt(document.getElementById('inputSeed').value, 10) || 42;
    // CS overhead: allow explicit 0; non-numeric falls back to fixed 1.0 ms
    const csRaw = parseFloat(document.getElementById('inputCS').value);
    const cs = Number.isFinite(csRaw) ? csRaw : 1.0;
    // Algorithm mode + time quantum (q1=3 / q2=10 / q3=25 ms for RR)
    const algo = document.getElementById('selectAlgo').value; // 'FCFS' | 'RR'
    const qRaw = parseFloat(document.getElementById('selectQuantum').value);
    const quantum = Number.isFinite(qRaw) && qRaw > 0 ? qRaw : 10.0;

    // Update legend label
    document.getElementById('legendCS').textContent = cs.toFixed(1);
    const algoLabel = algo === 'RR' ? `RR q=${quantum}ms` : 'FCFS';
    document.getElementById('statusSummary').innerHTML = `Seed: <span class="text-amber-300 font-bold">${seed}</span> &bull; <strong>${n}</strong> Processes &bull; <strong>${algoLabel}</strong>`;

    currentDataset = generateSyntheticProcesses(n, seed);
    // Round Robin via executeScheduler; FCFS baseline via executeFCFS
    activeSimulationResult = (algo === 'RR')
        ? executeScheduler(currentDataset, cs, quantum)
        : executeFCFS(currentDataset, cs);

    renderKPIs(activeSimulationResult.metrics);
    renderGantt(activeSimulationResult.ganttEvents, activeSimulationResult.metrics.makespan);
    currentPage = 1;
    renderTable();
}

function renderKPIs(m) {
    document.getElementById('kpiMakespan').textContent = `${m.makespan.toLocaleString()} ms`;
    document.getElementById('kpiCSCount').textContent = m.contextSwitches.toLocaleString();
    document.getElementById('kpiCSTime').textContent = `${m.totalCSTime.toLocaleString()} ms`;
    document.getElementById('kpiUtil').textContent = `${m.cpuUtilization}%`;
    document.getElementById('kpiAvgTAT').textContent = `${m.avgTAT.toLocaleString()} ms`;
    document.getElementById('kpiAvgWT').textContent = `${m.avgWT.toLocaleString()} ms`;
    document.getElementById('kpiAvgRT').textContent = `${m.avgRT.toLocaleString()} ms`;
    document.getElementById('kpiThroughput').textContent = m.throughput.toFixed(3);
}

function renderGantt(events, totalTime) {
    const track = document.getElementById('ganttTrack');
    const ticks = document.getElementById('ganttTimeTicks');
    const badge = document.getElementById('ganttCountBadge');

    track.innerHTML = '';
    ticks.innerHTML = '';
    badge.textContent = `${events.length} timeline slices`;

    const pxPerMs = 1.8 * ganttZoom;

    events.forEach(evt => {
        const block = document.createElement('div');
        const width = Math.max(14, evt.duration * pxPerMs);
        block.style.width = `${width}px`;
        block.className = `h-12 flex-shrink-0 flex flex-col items-center justify-center text-[10px] font-mono border-r border-slate-900 cursor-pointer transition hover:opacity-85 relative`;

        if (evt.type === 'burst') {
            const pid = parseInt(evt.label.replace('P', ''), 10) || 1;
            const colorClass = processColors[pid % processColors.length];
            block.classList.add(colorClass, 'text-white', 'font-bold');
            block.innerHTML = `<span>${evt.label}</span><span class="text-[9px] opacity-75">${evt.duration.toFixed(1)}ms</span>`;
            block.title = `${evt.label} | Start: ${evt.start.toFixed(2)} ms | End: ${evt.end.toFixed(2)} ms | Duration: ${evt.duration.toFixed(2)} ms`;
            block.onmouseenter = () => updateTooltip(`${evt.label} Execution Burst (${evt.duration.toFixed(2)} ms) | Window: [${evt.start.toFixed(2)} ms &rarr; ${evt.end.toFixed(2)} ms]`);
        } else if (evt.type === 'cs') {
            block.classList.add('cs-hazard', 'text-amber-950', 'font-black');
            block.innerHTML = `<span class="text-[9px] bg-amber-400/90 px-1 rounded shadow">CS</span>`;
            block.title = `Context Switch Overhead | ${evt.duration.toFixed(2)} ms penalty | Range: [${evt.start.toFixed(2)} - ${evt.end.toFixed(2)} ms]`;
            block.onmouseenter = () => updateTooltip(`Context Switch Overhead: ${evt.duration.toFixed(2)} ms State-Save Penalty | Window: [${evt.start.toFixed(2)} ms &rarr; ${evt.end.toFixed(2)} ms]`);
        } else if (evt.type === 'idle') {
            block.classList.add('bg-slate-200', 'dark:bg-slate-800', 'text-slate-600', 'dark:text-slate-400');
            block.innerHTML = `<span>IDLE</span><span class="text-[9px]">${evt.duration.toFixed(1)}ms</span>`;
            block.title = `CPU Idle Gap | Duration: ${evt.duration.toFixed(2)} ms`;
            block.onmouseenter = () => updateTooltip(`CPU Idle Gap (${evt.duration.toFixed(2)} ms) | Waiting for arrivals: [${evt.start.toFixed(2)} ms &rarr; ${evt.end.toFixed(2)} ms]`);
        }

        track.appendChild(block);
    });

    // Render milestone ticks every 200 ms
    const interval = 200;
    const tickCount = Math.floor(totalTime / interval);
    for (let i = 0; i <= tickCount; i++) {
        const t = i * interval;
        const pos = t * pxPerMs;
        const tickEl = document.createElement('div');
        tickEl.className = 'absolute';
        tickEl.style.left = `${pos + 16}px`;
        tickEl.textContent = `${t}ms`;
        ticks.appendChild(tickEl);
    }
}

function updateTooltip(msg) {
    document.getElementById('ganttTooltipBar').textContent = msg;
}

function renderTable() {
    const tbody = document.getElementById('tableBodyProcesses');
    const tfoot = document.getElementById('tableSummaryFoot');
    const filter = document.getElementById('inputTableFilter').value.toLowerCase().trim();
    const list = activeSimulationResult ? activeSimulationResult.completed : [];

    const filtered = list.filter(p => {
        if (!filter) return true;
        return p.pid.toString().includes(filter) || `p${p.pid}`.toLowerCase().includes(filter);
    });

    document.getElementById('badgeTableCount').textContent = `${filtered.length} processes`;

    let effectivePageSize = pageSize === 'all' ? filtered.length : parseInt(pageSize, 10);
    const totalPages = Math.max(1, Math.ceil(filtered.length / effectivePageSize));
    if (currentPage > totalPages) currentPage = totalPages;

    const startIdx = (currentPage - 1) * effectivePageSize;
    const endIdx = Math.min(startIdx + effectivePageSize, filtered.length);
    const paged = filtered.slice(startIdx, endIdx);

    tbody.innerHTML = '';
    if (paged.length === 0) {
        tbody.innerHTML = `<tr><td colspan="8" class="text-center py-6 text-slate-500 italic">No matching processes found.</td></tr>`;
    } else {
        paged.forEach(p => {
            const tr = document.createElement('tr');
            tr.className = 'hover:bg-slate-100 dark:hover:bg-slate-800/40 transition';
            tr.innerHTML = `
            <td class="px-3.5 py-2 font-bold text-slate-200">P${p.pid}</td>
            <td class="px-3.5 py-2 text-slate-300">${p.arrival_time.toFixed(2)} ms</td>
            <td class="px-3.5 py-2 text-slate-300 font-semibold">${p.burst_time.toFixed(2)} ms</td>
            <td class="px-3.5 py-2 text-slate-400">${p.start_time !== null ? p.start_time.toFixed(2) + ' ms' : '--'}</td>
            <td class="px-3.5 py-2 text-slate-300">${p.finish_time.toFixed(2)} ms</td>
            <td class="px-3.5 py-2 text-sky-400 font-semibold">${p.turnaround_time.toFixed(2)} ms</td>
            <td class="px-3.5 py-2 text-indigo-400 font-semibold">${p.waiting_time.toFixed(2)} ms</td>
            <td class="px-3.5 py-2 text-purple-400 font-semibold">${p.response_time.toFixed(2)} ms</td>
          `;
            tbody.appendChild(tr);
        });
    }

    // Summary statistics footer
    if (activeSimulationResult) {
        const m = activeSimulationResult.metrics;
        tfoot.innerHTML = `
          <tr>
            <td class="px-3.5 py-2 text-amber-400 uppercase">Average</td>
            <td class="px-3.5 py-2 text-slate-400">--</td>
            <td class="px-3.5 py-2 text-slate-200">${(m.totalBurst / activeSimulationResult.completed.length).toFixed(2)} ms</td>
            <td class="px-3.5 py-2 text-slate-400">--</td>
            <td class="px-3.5 py-2 text-slate-200">${m.makespan.toFixed(2)} ms</td>
            <td class="px-3.5 py-2 text-sky-400">${m.avgTAT.toFixed(2)} ms</td>
            <td class="px-3.5 py-2 text-indigo-400">${m.avgWT.toFixed(2)} ms</td>
            <td class="px-3.5 py-2 text-purple-400">${m.avgRT.toFixed(2)} ms</td>
          </tr>
        `;
    }

    document.getElementById('labelPaginationText').textContent = `Showing ${filtered.length > 0 ? startIdx + 1 : 0} to ${endIdx} of ${filtered.length}`;
    document.getElementById('labelCurrentPage').textContent = `Page ${currentPage} of ${totalPages}`;
    document.getElementById('btnPagePrev').disabled = (currentPage <= 1);
    document.getElementById('btnPageNext').disabled = (currentPage >= totalPages);
}

function exportToCSV() {
    if (!activeSimulationResult || !activeSimulationResult.completed.length) return;
    const seed = document.getElementById('inputSeed').value;
    const algo = document.getElementById('selectAlgo').value; // 'FCFS' | 'RR'
    const q = document.getElementById('selectQuantum').value;
    const tag = (algo === 'RR') ? `RR_q${q}` : 'FCFS';
    let csv = "PID,Arrival_Time_ms,Burst_Time_ms,Start_Time_ms,Finish_Time_ms,Turnaround_Time_ms,Waiting_Time_ms,Response_Time_ms\n";
    activeSimulationResult.completed.forEach(p => {
        csv += `${p.pid},${p.arrival_time},${p.burst_time},${p.start_time},${p.finish_time},${p.turnaround_time},${p.waiting_time},${p.response_time}\n`;
    });
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `workload_seed_${seed}_${tag}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

/**
 * =========================================================================
 * SECTION 5: EVENT HANDLERS & MODAL CONTROLS
 * =========================================================================
 */
window.addEventListener('DOMContentLoaded', () => {
    runSimulation();

    document.getElementById('btnRunSim').addEventListener('click', runSimulation);

    // Algorithm mode: enable quantum selector for Round Robin; re-run on change
    const algoSel = document.getElementById('selectAlgo');
    const quantumSel = document.getElementById('selectQuantum');
    const syncQuantumEnabled = () => {
        const rr = algoSel.value === 'RR';
        quantumSel.disabled = !rr;
        quantumSel.classList.toggle('opacity-60', !rr);
        quantumSel.classList.toggle('cursor-not-allowed', !rr);
    };
    syncQuantumEnabled();
    algoSel.addEventListener('change', () => { syncQuantumEnabled(); runSimulation(); });
    quantumSel.addEventListener('change', runSimulation);

    // Randomize seed button
    document.getElementById('btnRandomSeed').addEventListener('click', () => {
        document.getElementById('inputSeed').value = Math.floor(Math.random() * 90000) + 1000;
        runSimulation();
    });

    // Export CSV
    document.getElementById('btnExportCSV').addEventListener('click', exportToCSV);

    // Zoom controls
    document.getElementById('btnZoomIn').addEventListener('click', () => {
        if (ganttZoom < 3.0) {
            ganttZoom = parseFloat((ganttZoom + 0.25).toFixed(2));
            document.getElementById('labelZoom').textContent = `${Math.round(ganttZoom * 100)}%`;
            renderGantt(activeSimulationResult.ganttEvents, activeSimulationResult.metrics.makespan);
        }
    });
    document.getElementById('btnZoomOut').addEventListener('click', () => {
        if (ganttZoom > 0.3) {
            ganttZoom = parseFloat((ganttZoom - 0.25).toFixed(2));
            document.getElementById('labelZoom').textContent = `${Math.round(ganttZoom * 100)}%`;
            renderGantt(activeSimulationResult.ganttEvents, activeSimulationResult.metrics.makespan);
        }
    });
    document.getElementById('btnZoomReset').addEventListener('click', () => {
        ganttZoom = 1.0;
        document.getElementById('labelZoom').textContent = '100%';
        renderGantt(activeSimulationResult.ganttEvents, activeSimulationResult.metrics.makespan);
    });

    // Table page size & search
    document.getElementById('selectPageSize').addEventListener('change', (e) => {
        pageSize = e.target.value;
        currentPage = 1;
        renderTable();
    });
    document.getElementById('inputTableFilter').addEventListener('input', () => {
        currentPage = 1;
        renderTable();
    });
    document.getElementById('btnPagePrev').addEventListener('click', () => {
        if (currentPage > 1) {
            currentPage--;
            renderTable();
        }
    });
    document.getElementById('btnPageNext').addEventListener('click', () => {
        currentPage++;
        renderTable();
    });

    // Collapsible instructions banner
    const drawer = document.getElementById('instructionsDrawer');
    document.getElementById('btnToggleInstructions').addEventListener('click', () => {
        drawer.classList.toggle('hidden');
    });

    // Theme toggle (dark / light)
    const btnThemeToggle = document.getElementById('btnThemeToggle');
    if (btnThemeToggle) {
        btnThemeToggle.addEventListener('click', () => {
            const isDark = document.documentElement.classList.toggle('dark');
            localStorage.setItem('theme', isDark ? 'dark' : 'light');
        });
    }

    // Student guide modal
    const modal = document.getElementById('modalGuide');
    document.getElementById('btnOpenGuide').addEventListener('click', () => modal.classList.remove('hidden'));
    document.getElementById('btnCloseGuideX').addEventListener('click', () => modal.classList.add('hidden'));
    document.getElementById('btnCloseGuideBottom').addEventListener('click', () => modal.classList.add('hidden'));
    modal.addEventListener('click', (e) => {
        if (e.target === modal) modal.classList.add('hidden');
    });
});
