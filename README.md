# OS CPU Scheduler Simulator — User Manual

## 1. Running the Web Application

### Option A: Run the pre-built binary
From the project root:
- **Linux**:
  ```bash
  ./os_project
  ```
- **Windows** (PowerShell or Command Prompt):
  ```powershell
  .\os_project.exe
  ```
- **macOS (Apple Silicon / M1–M4)**:
  ```bash
  ./os_project-macos-apple-silicon
  ```
- **macOS (Intel)**:
  ```bash
  ./os_project-macos-intel
  ```

### Option B: Run or build from source (requires Go)
```bash
go run main.go
```
To rebuild the binary after editing files in `build/`:
```bash
go build -o os_project .
```

### What happens when you run it
- The server binds to `127.0.0.1` on an available ephemeral port and prints the URL (e.g., `http://127.0.0.1:<port>`).
- It automatically opens the simulator in a standalone browser window (Chrome, Brave, Chromium, or your default browser).
- Press `Ctrl+C` in the terminal to stop the server.

### Using the simulator UI
1. Set **RNG Seed** (e.g., `4`), process count **N** (e.g., `100`), and **Context Switch (CS)** overhead (e.g., `1` ms).
2. Select **FCFS** or **RR** (`q=3`, `q=10`, `q=25` ms).
3. Click **Run Simulation** to view KPIs and charts.
4. Click **Export Workload (CSV)** to download the CSV for the current run.

---

## 2. Regenerating CSVs & Reports via CLI (requires Node.js)

To generate all CSVs (`FCFS`, `RR q=3`, `RR q=10`, `RR q=25`), `comparison.json`, `comparison.md`, and `analytical_report.md` in `deliverables/`:

```bash
node scripts/generate_deliverables.js 4 100 1
```

Arguments: `<seed> <num_processes> <cs_overhead_ms>` (defaulting to `4 100 1` in the example above).
