#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# nightly_runner.sh — Sequential Overnight AI Task Loop Coordinator
#
# Iterates sequentially through unchecked tasks in TASKS.md (or fallback TASK.md),
# enforces a strict pre-cutoff stop (default 07:00), clamps per-task timeouts so
# cleanup finishes before cutoff, gates dependent tasks, and emits HANDOVER.md.
# ==============================================================================

SCRIPT_NAME="$(basename "${BASH_SOURCE[0]}")"
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [[ -d "${HOME}/.local/node/bin" ]]; then
  export PATH="${HOME}/.local/node/bin:${PATH}"
fi

# ---- Configurable defaults (can be overridden via env vars or CLI flags) ----
TASKS_FILE="${TASKS_FILE:-}"
HANDOVER_FILE="${HANDOVER_FILE:-HANDOVER.md}"
LOG_DIR="${LOG_DIR:-.nightly_logs}"
CUTOFF_TIME="${CUTOFF_TIME:-07:00}"
RUNNER_TZ="${RUNNER_TZ:-}"
MIN_REMAINING_SECONDS="${MIN_REMAINING_SECONDS:-300}"
CLEANUP_BUFFER_SECONDS="${CLEANUP_BUFFER_SECONDS:-60}"
TASK_TIMEOUT_SECONDS="${TASK_TIMEOUT_SECONDS:-2700}"
MAX_TASKS="${MAX_TASKS:-0}"
MAX_CONSECUTIVE_FAILURES="${MAX_CONSECUTIVE_FAILURES:-3}"
AGENT_RUNNER="${AGENT_RUNNER:-auto}"
CUSTOM_AGENT_CMD="${CUSTOM_AGENT_CMD:-}"
AGENT_MODEL="${AGENT_MODEL:-}"
AGENT_EFFORT="${AGENT_EFFORT:-}"
START_FROM_TASK="${START_FROM_TASK:-}"
IGNORE_DEPS="${IGNORE_DEPS:-0}"
DRY_RUN="${DRY_RUN:-0}"
NOW_EPOCH_OVERRIDE="${NOW_EPOCH_OVERRIDE:-}"
CUTOFF_DATE="${CUTOFF_DATE:-}"

# ---- Runtime state ----
RUN_INITIALIZED=0
LOCK_ACQUIRED=0
ACTIVE_CHILD_PID=""
RUN_ID=""
RUN_DIR=""
TASKS_JSON=""
RESULTS_JSONL=""
STOP_REASON="IN_PROGRESS"
START_GIT_SHA=""
GIT_BRANCH=""
REAL_START_EPOCH=0
START_EPOCH=0
CUTOFF_EPOCH=0
CUTOFF_HUMAN=""
START_HUMAN=""
TASK_COUNT_TOTAL=0
INITIAL_DONE_COUNT=0
TASKS_RUN_COUNT=0
CONSECUTIVE_FAILURES=0

usage() {
  cat <<EOF
Usage: ${SCRIPT_NAME} [OPTIONS]

Sequentially runs unchecked tasks from TASKS.md (falling back to TASK.md if
TASKS.md does not exist), stops cleanly before the configured cutoff time
(default 07:00), and generates HANDOVER.md.

Options:
  --tasks-file PATH         Task backlog file (default: ./TASKS.md, fallback: ./TASK.md)
  --handover-file PATH      Handover output file (default: HANDOVER.md)
  --log-dir PATH            Logs and state directory (default: .nightly_logs)
  --cutoff HH:MM            Stop before this wall-clock time (default: 07:00)
  --cutoff-date YYYY-MM-DD  Force cutoff onto this date (in --timezone) instead of next occurrence
  --timezone TZ             IANA timezone name, e.g. UTC, Asia/Ho_Chi_Minh (default: local)
  --min-remaining-sec N     Minimum seconds before cutoff to start a new task (default: 300)
  --cleanup-buffer-sec N    Buffer reserved before cutoff for timeout/handover (default: 60)
  --task-timeout-sec N      Max seconds per task, clamped to cutoff buffer (default: 2700)
  --max-tasks N             Stop after attempting N tasks; 0 = unlimited (default: 0)
  --max-failures N          Circuit breaker after N consecutive failures; 0 = off (default: 3)
  --runner TYPE             auto | agy | codex | custom | dry-run (default: auto)
  --agent-cmd CMD           Shell command for --runner custom
  --model NAME              Optional model override for agy or codex
  --effort LEVEL            Optional reasoning effort override for agy
  --start-from ID           Start sequential iteration at task ID (e.g. T05)
  --ignore-deps             Do not skip tasks with unmet dependencies
  --dry-run                 Simulate execution without running an agent (sets --runner dry-run)
  --now-epoch SEC           Override initial wall-clock epoch for deterministic time testing
  -h, --help                Show this help message and exit

Environment overrides:
  TASKS_FILE, HANDOVER_FILE, LOG_DIR, CUTOFF_TIME, RUNNER_TZ,
  MIN_REMAINING_SECONDS, CLEANUP_BUFFER_SECONDS, TASK_TIMEOUT_SECONDS,
  MAX_TASKS, MAX_CONSECUTIVE_FAILURES, AGENT_RUNNER, CUSTOM_AGENT_CMD,
  AGENT_MODEL, AGENT_EFFORT, START_FROM_TASK, IGNORE_DEPS, DRY_RUN,
  NOW_EPOCH_OVERRIDE
EOF
}

log_msg() {
  local level="$1"
  shift
  local ts
  if [[ -n "$RUNNER_TZ" ]]; then
    ts="$(TZ="$RUNNER_TZ" date '+%Y-%m-%d %H:%M:%S %Z' 2>/dev/null || date '+%Y-%m-%d %H:%M:%S')"
  else
    ts="$(date '+%Y-%m-%d %H:%M:%S %Z')"
  fi
  printf '[%s] [%s] %s\n' "$ts" "$level" "$*" >&2
}

die() {
  log_msg "ERROR" "$*"
  exit "${EXIT_CODE_OVERRIDE:-1}"
}

require_nonneg_int() {
  local name="$1"
  local val="$2"
  if [[ ! "$val" =~ ^[0-9]+$ ]]; then
    EXIT_CODE_OVERRIDE=2 die "Option ${name} must be a non-negative integer, got: '${val}'"
  fi
}

resolve_path() {
  local p="$1"
  if [[ "$p" == /* ]]; then
    printf '%s\n' "$p"
  else
    printf '%s\n' "${REPO_ROOT}/${p}"
  fi
}

current_epoch() {
  local real_now
  real_now="$(date +%s)"
  if [[ -n "$NOW_EPOCH_OVERRIDE" ]]; then
    printf '%s\n' "$(( NOW_EPOCH_OVERRIDE + (real_now - REAL_START_EPOCH) ))"
  else
    printf '%s\n' "$real_now"
  fi
}

format_epoch() {
  local epoch="$1"
  python3 - "$epoch" "$RUNNER_TZ" <<'PY'
import sys
from datetime import datetime
from zoneinfo import ZoneInfo

epoch = int(sys.argv[1])
tz_name = sys.argv[2]
tz = ZoneInfo(tz_name) if tz_name else datetime.now().astimezone().tzinfo
dt = datetime.fromtimestamp(epoch, tz=tz)
print(dt.strftime("%Y-%m-%d %H:%M:%S %Z"))
PY
}

compute_cutoff_info() {
  local start_epoch="$1"
  local cutoff_hhmm="$2"
  local tz_name="$3"
  python3 - "$start_epoch" "$cutoff_hhmm" "$tz_name" "$CUTOFF_DATE" <<'PY'
import sys
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

start_epoch = int(sys.argv[1])
hh_str, mm_str = sys.argv[2].split(":")
hh, mm = int(hh_str), int(mm_str)
tz_name = sys.argv[3]

tz = ZoneInfo(tz_name) if tz_name else datetime.now().astimezone().tzinfo
start_dt = datetime.fromtimestamp(start_epoch, tz=tz)
today_cutoff = start_dt.replace(hour=hh, minute=mm, second=0, microsecond=0)
cutoff_date = sys.argv[4]
if cutoff_date:
    y, mo, d = (int(x) for x in cutoff_date.split("-"))
    cutoff_dt = today_cutoff.replace(year=y, month=mo, day=d)
elif start_dt < today_cutoff:
    cutoff_dt = today_cutoff
else:
    cutoff_dt = (start_dt + timedelta(days=1)).replace(hour=hh, minute=mm, second=0, microsecond=0)

print(int(cutoff_dt.timestamp()))
print(cutoff_dt.strftime("%Y-%m-%d %H:%M:%S %Z"))
print(start_dt.strftime("%Y-%m-%d %H:%M:%S %Z"))
PY
}

parse_tasks_file() {
  local tasks_path="$1"
  local out_json="$2"
  python3 - "$tasks_path" "$out_json" <<'PY'
import json
import re
import sys
from pathlib import Path

tasks_path = Path(sys.argv[1])
out_path = Path(sys.argv[2])
text = tasks_path.read_text(encoding="utf-8")
lines = text.splitlines()

# Extract optional ## Agent Execution Protocol section
protocol = ""
proto_match = re.search(
    r"(?ms)^##\s+Agent Execution Protocol\s*\n(.*?)(?=^---\s*$|^##\s+)",
    text,
)
if proto_match:
    protocol = proto_match.group(1).strip()

def parse_deps(raw: str):
    if not raw:
        return []
    cleaned = raw.replace("`", "").strip()
    if cleaned in ("", "—", "-", "–", "None", "none", "N/A", "n/a"):
        return []
    parts = [p.strip() for p in re.split(r"[,;/]+", cleaned) if p.strip()]
    return [p for p in parts if p not in ("—", "-", "–", "None", "none")]

tasks = []

# Strategy 1: Master Index table + detail sections (TASK.md format)
table_row_re = re.compile(
    r"^\|\s*\[( |x|X)\]\s*\|\s*`?([A-Za-z0-9_-]+)`?\s*\|\s*(.*?)\s*\|\s*(.*?)\s*\|\s*(.*?)\s*\|\s*(.*?)\s*\|\s*(.*?)\s*\|\s*$"
)
table_rows = []
for line in lines:
    m = table_row_re.match(line)
    if m:
        table_rows.append({
            "checked": m.group(1).lower() == "x",
            "id": m.group(2).strip(),
            "title": m.group(3).strip(),
            "workspace": m.group(4).replace("`", "").strip(),
            "priority": m.group(5).strip(),
            "depends_on": parse_deps(m.group(6)),
            "parallel_group": m.group(7).replace("`", "").strip(),
        })

# Collect detail sections matching ### [ ] ID ... or ## [ ] ID ...
detail_heading_re = re.compile(
    r"^(#{2,4})\s+\[( |x|X)\]\s+`?([A-Za-z0-9_-]+)`?(?:\s*[—:\-]\s*(.*))?$"
)
detail_blocks = {}
heading_indices = []
for idx, line in enumerate(lines):
    hm = detail_heading_re.match(line)
    if hm:
        heading_indices.append((idx, len(hm.group(1)), hm.group(2).lower() == "x", hm.group(3).strip(), (hm.group(4) or "").strip()))

for pos, (start_idx, level, checked, tid, title) in enumerate(heading_indices):
    end_idx = len(lines)
    for next_idx in range(start_idx + 1, len(lines)):
        if re.match(r"^---\s*$", lines[next_idx]) or re.match(r"^#{1," + str(level) + r"}\s+", lines[next_idx]):
            end_idx = next_idx
            break
    body = "\n".join(lines[start_idx:end_idx]).strip()
    detail_blocks[tid] = {
        "checked": checked,
        "title": title,
        "body": body,
    }

if table_rows:
    for row in table_rows:
        tid = row["id"]
        detail = detail_blocks.get(tid, {})
        checked = row["checked"] or bool(detail.get("checked", False))
        body = detail.get("body", "")
        if not body:
            body = f"Task {tid}: {row['title']}"
        tasks.append({
            "id": tid,
            "title": row["title"] or detail.get("title", tid),
            "checked": checked,
            "workspace": row["workspace"],
            "priority": row["priority"],
            "depends_on": row["depends_on"],
            "parallel_group": row["parallel_group"],
            "body": body,
        })
elif heading_indices:
    # Strategy 2: Heading checkboxes without a Master Index table
    for start_idx, level, checked, tid, title in heading_indices:
        detail = detail_blocks[tid]
        body = detail["body"]
        deps = []
        dep_match = re.search(r"(?im)^\s*[-*]?\s*\*?\*?Depends On\*?\*?:\s*(.+)$", body)
        if dep_match:
            deps = parse_deps(dep_match.group(1))
        tasks.append({
            "id": tid,
            "title": title or tid,
            "checked": checked,
            "workspace": "",
            "priority": "",
            "depends_on": deps,
            "parallel_group": "",
            "body": body,
        })
else:
    # Strategy 3: Generic Markdown checklist (- [ ] / * [ ])
    # Stop before Completed / Archive sections so archived items are not re-run.
    checklist_re = re.compile(r"^\s*[-*]\s+\[( |x|X)\]\s+(.+?)\s*$")
    archive_heading_re = re.compile(r"^#{1,3}\s+(Completed|Archive|Done)\b", re.IGNORECASE)
    seq = 1
    for line in lines:
        if archive_heading_re.match(line):
            break
        cm = checklist_re.match(line)
        if cm:
            checked = cm.group(1).lower() == "x"
            raw_text = cm.group(2).strip()
            id_match = re.match(r"^`?([A-Za-z]+[-_]?\d+)`?\s*[:\-—]\s*(.+)$", raw_text)
            if id_match:
                tid = id_match.group(1)
                title = id_match.group(2).strip()
            else:
                tid = f"TASK-{seq:02d}"
                title = raw_text
            seq += 1
            deps = []
            dep_inline = re.search(r"\(depends(?:\s+on)?:\s*([^)]+)\)", title, re.IGNORECASE)
            if dep_inline:
                deps = parse_deps(dep_inline.group(1))
            tasks.append({
                "id": tid,
                "title": title,
                "checked": checked,
                "workspace": "",
                "priority": "",
                "depends_on": deps,
                "parallel_group": "",
                "body": f"- [{'x' if checked else ' '}] {raw_text}",
            })

out_path.write_text(json.dumps({"protocol": protocol, "tasks": tasks}, indent=2), encoding="utf-8")
PY
}

refresh_task_statuses() {
  local tasks_path="$1"
  local status_json="$2"
  local tmp_parsed="${status_json}.tmp"
  parse_tasks_file "$tasks_path" "$tmp_parsed"
  python3 - "$tmp_parsed" "$status_json" <<'PY'
import json
import sys
from pathlib import Path

parsed = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
statuses = {t["id"]: bool(t["checked"]) for t in parsed.get("tasks", [])}
Path(sys.argv[2]).write_text(json.dumps(statuses, indent=2), encoding="utf-8")
PY
  rm -f "$tmp_parsed"
}

generate_handover() {
  local handover_path="$1"
  local end_epoch
  end_epoch="$(current_epoch)"
  local end_human
  end_human="$(format_epoch "$end_epoch")"
  local end_git_sha
  end_git_sha="$(git -C "$REPO_ROOT" rev-parse --short HEAD 2>/dev/null || printf 'unknown')"
  local tmp_handover="${handover_path}.tmp.$$"

  python3 - \
    "$tmp_handover" \
    "$handover_path" \
    "$TASKS_JSON" \
    "$RESULTS_JSONL" \
    "$TASKS_FILE" \
    "$RUN_ID" \
    "$REPO_ROOT" \
    "$GIT_BRANCH" \
    "$START_GIT_SHA" \
    "$end_git_sha" \
    "$AGENT_RUNNER" \
    "$RUNNER_TZ" \
    "$START_HUMAN" \
    "$end_human" \
    "$CUTOFF_HUMAN" \
    "$STOP_REASON" \
    "$INITIAL_DONE_COUNT" \
    "$LOG_DIR" \
    "$HANDOVER_FILE" \
    "$CUTOFF_TIME" <<'PY'
import json
import re
import subprocess
import sys
from pathlib import Path

(
    tmp_handover,
    handover_path,
    tasks_json_path,
    results_jsonl_path,
    tasks_file_path,
    run_id,
    repo_root,
    git_branch,
    start_sha,
    end_sha,
    runner,
    runner_tz,
    start_human,
    end_human,
    cutoff_human,
    stop_reason,
    initial_done_count,
    log_dir_cfg,
    handover_cfg,
    cutoff_time,
) = sys.argv[1:]

initial_done_count = int(initial_done_count)

parsed = {"tasks": []}
if Path(tasks_json_path).exists():
    parsed = json.loads(Path(tasks_json_path).read_text(encoding="utf-8"))
all_tasks = parsed.get("tasks", [])

# Re-parse live TASKS_FILE if available to reflect latest checkboxes
live_checked = {t["id"]: bool(t.get("checked")) for t in all_tasks}
if Path(tasks_file_path).exists():
    # Lightweight check: use current tasks_json status unless updated file exists
    pass

results = []
if Path(results_jsonl_path).exists():
    for raw_line in Path(results_jsonl_path).read_text(encoding="utf-8").splitlines():
        raw_line = raw_line.strip()
        if raw_line:
            results.append(json.loads(raw_line))

# Refresh live checkbox status using tasks_status.json if present
status_file = Path(results_jsonl_path).parent / "tasks_status.json"
if status_file.exists():
    live_checked.update(json.loads(status_file.read_text(encoding="utf-8")))

# ANSI & secret sanitizer for diagnostics
ansi_re = re.compile(r"\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])")
secret_patterns = [
    (re.compile(r"(DEEPSEEK_API_KEY\s*[:=]\s*)([^\s\"']+)", re.IGNORECASE), r"\1[REDACTED]"),
    (re.compile(r"(VNP_HASH_SECRET\s*[:=]\s*)([^\s\"']+)", re.IGNORECASE), r"\1[REDACTED]"),
    (re.compile(r"(Authorization\s*:\s*Bearer\s+)([^\s\"']+)", re.IGNORECASE), r"\1[REDACTED]"),
    (re.compile(r"\bBearer\s+[A-Za-z0-9._\-]{12,}", re.IGNORECASE), "Bearer [REDACTED]"),
    (re.compile(r"\bsk-[A-Za-z0-9_\-]{8,}"), "sk-[REDACTED]"),
]

def sanitize_log_tail(log_path_str: str, tail_lines: int = 25) -> str:
    if not log_path_str:
        return "(no log file)"
    p = Path(log_path_str)
    if not p.exists():
        return f"(log file missing: {log_path_str})"
    lines = p.read_text(encoding="utf-8", errors="replace").splitlines()
    snippet = "\n".join(lines[-tail_lines:])
    snippet = ansi_re.sub("", snippet)
    for pat, repl in secret_patterns:
        snippet = pat.sub(repl, snippet)
    return snippet.strip() or "(empty log)"

def fmt_duration(sec: int) -> str:
    if sec < 60:
        return f"{sec}s"
    m, s = divmod(sec, 60)
    h, m = divmod(m, 60)
    if h:
        return f"{h}h {m}m {s}s"
    return f"{m}m {s}s"

succeeded = sum(1 for r in results if r["status"] in ("completed", "completed_unmarked", "dry_run"))
completed_checked = sum(1 for r in results if r["status"] == "completed")
completed_unmarked = sum(1 for r in results if r["status"] == "completed_unmarked")
dry_run_count = sum(1 for r in results if r["status"] == "dry_run")
failed = sum(1 for r in results if r["status"] == "failed")
timed_out = sum(1 for r in results if r["status"] == "timed_out")
skipped_dep = sum(1 for r in results if r["status"] == "skipped_dependency")
attempted = sum(1 for r in results if r["status"] != "skipped_dependency")

# Pending tasks in live TASKS_FILE (for dry_run, tasks remain unchecked in file)
pending_tasks = [t for t in all_tasks if not live_checked.get(t["id"], t.get("checked", False))]
next_task = pending_tasks[0] if pending_tasks else None

# Git state
commits_output = ""
if start_sha and start_sha != "unknown" and end_sha and end_sha != "unknown" and start_sha != end_sha:
    cp = subprocess.run(
        ["git", "-C", repo_root, "log", "--oneline", f"{start_sha}..HEAD"],
        capture_output=True,
        text=True,
        check=False,
    )
    commits_output = cp.stdout.strip()

status_cp = subprocess.run(
    ["git", "-C", repo_root, "status", "--short"],
    capture_output=True,
    text=True,
    check=False,
)
raw_git_status = status_cp.stdout.splitlines() if status_cp.returncode == 0 else []
filtered_status = []
for line in raw_git_status:
    path_part = line[3:].strip() if len(line) > 3 else line.strip()
    if path_part in (Path(handover_cfg).name, log_dir_cfg, f"{log_dir_cfg}/"):
        continue
    if path_part.startswith(f"{log_dir_cfg}/"):
        continue
    filtered_status.append(line)

out = []
out.append("# Nightly Autonomous Run Handover (`HANDOVER.md`)")
out.append("")
out.append("## Run Metadata")
out.append("")
out.append("| Field | Value |")
out.append("| --- | --- |")
out.append(f"| **Run ID** | `{run_id}` |")
out.append(f"| **Repository** | `{repo_root}` |")
out.append(f"| **Git Branch** | `{git_branch}` |")
out.append(f"| **Git Commit (Start -> End)** | `{start_sha}` -> `{end_sha}` |")
out.append(f"| **Tasks File** | `{tasks_file_path}` |")
out.append(f"| **Agent Runner** | `{runner}` |")
out.append(f"| **Timezone** | `{runner_tz or 'system-local'}` |")
out.append(f"| **Started At** | {start_human} |")
out.append(f"| **Ended At** | {end_human} |")
out.append(f"| **Cutoff Target** | {cutoff_human} (`{cutoff_time}`) |")
out.append(f"| **Stop Reason** | `{stop_reason}` |")
out.append("")

out.append("## Summary Metrics")
out.append("")
out.append(f"- **Total Tasks Parsed**: {len(all_tasks)}")
out.append(f"- **Already Checked Before Run**: {initial_done_count}")
out.append(f"- **Attempted This Run**: {attempted}")
out.append(
    f"- **Succeeded**: {succeeded} "
    f"(checked `[x]`: {completed_checked}, unmarked exit 0: {completed_unmarked}, dry-run: {dry_run_count})"
)
out.append(f"- **Failed**: {failed}")
out.append(f"- **Timed Out**: {timed_out}")
out.append(f"- **Skipped (Unmet Dependencies)**: {skipped_dep}")
out.append(f"- **Remaining Unchecked Tasks**: {len(pending_tasks)}")
out.append("")

out.append("## Execution Log")
out.append("")
if results:
    out.append("| Task ID | Title | Status | Duration | Exit Code | Commit | Log |")
    out.append("| --- | --- | --- | :---: | :---: | --- | --- |")
    for r in results:
        title_clean = r["title"].replace("|", "\\|")
        commit_cell = f"`{r.get('git_after', '-')}`"
        log_cell = f"`{r.get('log_file', '-')}`" if r.get("log_file") else "—"
        out.append(
            f"| `{r['id']}` | {title_clean} | `{r['status']}` | {fmt_duration(int(r.get('duration_sec', 0)))} | `{r.get('exit_code', '-')}` | {commit_cell} | {log_cell} |"
        )
else:
    out.append("_No tasks were executed in this run._")
out.append("")

non_success = [r for r in results if r["status"] not in ("completed", "dry_run")]
if non_success:
    out.append("## Diagnostics (Failures, Timeouts, Unmarked & Blocked Tasks)")
    out.append("")
    for r in non_success:
        out.append(f"### `{r['id']}` — {r['title']} (`{r['status']}`)")
        if r.get("note"):
            out.append(f"- **Reason**: {r['note']}")
        if r.get("log_file"):
            out.append(f"- **Log File**: `{r['log_file']}`")
            out.append("")
            out.append("```text")
            out.append(sanitize_log_tail(r["log_file"], 25))
            out.append("```")
        out.append("")

out.append("## Remaining Backlog")
out.append("")
if pending_tasks:
    out.append(f"**Next Task To Run**: `{next_task['id']}` — {next_task['title']}")
    out.append("")
    for idx, t in enumerate(pending_tasks, start=1):
        deps = ", ".join(f"`{d}`" for d in t.get("depends_on", [])) or "None"
        prio = f" [{t['priority']}]" if t.get("priority") else ""
        out.append(f"{idx}. `[ ]` **`{t['id']}`**{prio} — {t['title']} *(depends on: {deps})*")
else:
    out.append("_All tasks in the backlog are marked `[x]` complete!_")
out.append("")

out.append("## Git Workspace State")
out.append("")
if commits_output:
    out.append("### Commits Created During Run")
    out.append("```text")
    out.append(commits_output)
    out.append("```")
else:
    out.append("- **New Commits**: None")
out.append("")
if filtered_status:
    out.append("### Uncommitted Changes")
    out.append("```text")
    out.append("\n".join(filtered_status))
    out.append("```")
else:
    out.append("- **Working Tree**: Clean (excluding handover/log artifacts)")
out.append("")

out.append("## Resume Command")
out.append("")
resume_start = f" --start-from {next_task['id']}" if next_task else ""
out.append("```bash")
out.append(f"./nightly_runner.sh --tasks-file \"{tasks_file_path}\" --cutoff {cutoff_time}{resume_start}")
out.append("```")
out.append("")

tmp_path = Path(tmp_handover)
tmp_path.parent.mkdir(parents=True, exist_ok=True)
tmp_path.write_text("\n".join(out), encoding="utf-8")
tmp_path.replace(Path(handover_path))
PY
}

on_signal() {
  local sig="$1"
  local code="$2"
  STOP_REASON="INTERRUPTED_SIGNAL"
  log_msg "WARN" "Received ${sig}; stopping loop cleanly and generating handover..."
  if [[ -n "$ACTIVE_CHILD_PID" ]] && kill -0 "$ACTIVE_CHILD_PID" 2>/dev/null; then
    kill -TERM "$ACTIVE_CHILD_PID" 2>/dev/null || true
    sleep 1
    kill -KILL "$ACTIVE_CHILD_PID" 2>/dev/null || true
  fi
  exit "$code"
}

on_exit() {
  local exit_status="$?"
  if [[ "$RUN_INITIALIZED" -eq 1 ]]; then
    if [[ "$STOP_REASON" == "IN_PROGRESS" ]]; then
      if [[ "$exit_status" -ne 0 ]]; then
        STOP_REASON="ABORTED_ERROR"
      else
        STOP_REASON="COMPLETED"
      fi
    fi
    generate_handover "$HANDOVER_FILE" || log_msg "ERROR" "Failed to write handover file: ${HANDOVER_FILE}"
    log_msg "INFO" "Handover written to ${HANDOVER_FILE} (stop_reason=${STOP_REASON})"
  fi
  if [[ "$LOCK_ACQUIRED" -eq 1 ]]; then
    flock -u 9 2>/dev/null || true
  fi
}

trap 'on_signal SIGINT 130' INT
trap 'on_signal SIGTERM 143' TERM
trap 'on_exit' EXIT

# ---- Parse CLI arguments ----
while [[ $# -gt 0 ]]; do
  case "$1" in
    --tasks-file)
      [[ $# -ge 2 ]] || EXIT_CODE_OVERRIDE=2 die "Missing value for --tasks-file"
      TASKS_FILE="$2"; shift 2 ;;
    --handover-file)
      [[ $# -ge 2 ]] || EXIT_CODE_OVERRIDE=2 die "Missing value for --handover-file"
      HANDOVER_FILE="$2"; shift 2 ;;
    --log-dir)
      [[ $# -ge 2 ]] || EXIT_CODE_OVERRIDE=2 die "Missing value for --log-dir"
      LOG_DIR="$2"; shift 2 ;;
    --cutoff)
      [[ $# -ge 2 ]] || EXIT_CODE_OVERRIDE=2 die "Missing value for --cutoff"
      CUTOFF_TIME="$2"; shift 2 ;;
    --cutoff-date)
      [[ $# -ge 2 ]] || EXIT_CODE_OVERRIDE=2 die "Missing value for --cutoff-date"
      CUTOFF_DATE="$2"; shift 2 ;;
    --timezone)
      [[ $# -ge 2 ]] || EXIT_CODE_OVERRIDE=2 die "Missing value for --timezone"
      RUNNER_TZ="$2"; shift 2 ;;
    --min-remaining-sec)
      [[ $# -ge 2 ]] || EXIT_CODE_OVERRIDE=2 die "Missing value for --min-remaining-sec"
      MIN_REMAINING_SECONDS="$2"; shift 2 ;;
    --cleanup-buffer-sec)
      [[ $# -ge 2 ]] || EXIT_CODE_OVERRIDE=2 die "Missing value for --cleanup-buffer-sec"
      CLEANUP_BUFFER_SECONDS="$2"; shift 2 ;;
    --task-timeout-sec)
      [[ $# -ge 2 ]] || EXIT_CODE_OVERRIDE=2 die "Missing value for --task-timeout-sec"
      TASK_TIMEOUT_SECONDS="$2"; shift 2 ;;
    --max-tasks)
      [[ $# -ge 2 ]] || EXIT_CODE_OVERRIDE=2 die "Missing value for --max-tasks"
      MAX_TASKS="$2"; shift 2 ;;
    --max-failures)
      [[ $# -ge 2 ]] || EXIT_CODE_OVERRIDE=2 die "Missing value for --max-failures"
      MAX_CONSECUTIVE_FAILURES="$2"; shift 2 ;;
    --runner)
      [[ $# -ge 2 ]] || EXIT_CODE_OVERRIDE=2 die "Missing value for --runner"
      AGENT_RUNNER="$2"; shift 2 ;;
    --agent-cmd)
      [[ $# -ge 2 ]] || EXIT_CODE_OVERRIDE=2 die "Missing value for --agent-cmd"
      CUSTOM_AGENT_CMD="$2"; shift 2 ;;
    --model)
      [[ $# -ge 2 ]] || EXIT_CODE_OVERRIDE=2 die "Missing value for --model"
      AGENT_MODEL="$2"; shift 2 ;;
    --effort)
      [[ $# -ge 2 ]] || EXIT_CODE_OVERRIDE=2 die "Missing value for --effort"
      AGENT_EFFORT="$2"; shift 2 ;;
    --start-from)
      [[ $# -ge 2 ]] || EXIT_CODE_OVERRIDE=2 die "Missing value for --start-from"
      START_FROM_TASK="$2"; shift 2 ;;
    --ignore-deps)
      IGNORE_DEPS=1; shift ;;
    --dry-run)
      DRY_RUN=1; AGENT_RUNNER="dry-run"; shift ;;
    --now-epoch)
      [[ $# -ge 2 ]] || EXIT_CODE_OVERRIDE=2 die "Missing value for --now-epoch"
      NOW_EPOCH_OVERRIDE="$2"; shift 2 ;;
    -h|--help)
      usage; exit 0 ;;
    *)
      EXIT_CODE_OVERRIDE=2 die "Unknown option: $1 (use --help for usage)" ;;
  esac
done

# ---- Validate prerequisites and arguments ----
command -v python3 >/dev/null 2>&1 || EXIT_CODE_OVERRIDE=2 die "python3 is required"
command -v flock >/dev/null 2>&1 || EXIT_CODE_OVERRIDE=2 die "flock is required"
command -v timeout >/dev/null 2>&1 || EXIT_CODE_OVERRIDE=2 die "timeout is required"

if [[ -n "$CUTOFF_DATE" && ! "$CUTOFF_DATE" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]]; then
  EXIT_CODE_OVERRIDE=2 die "Invalid --cutoff-date (expected YYYY-MM-DD)"
fi
if [[ ! "$CUTOFF_TIME" =~ ^([01][0-9]|2[0-3]):([0-5][0-9])$ ]]; then
  EXIT_CODE_OVERRIDE=2 die "Invalid --cutoff format '${CUTOFF_TIME}'. Expected HH:MM (00:00-23:59)."
fi

require_nonneg_int "--min-remaining-sec" "$MIN_REMAINING_SECONDS"
require_nonneg_int "--cleanup-buffer-sec" "$CLEANUP_BUFFER_SECONDS"
require_nonneg_int "--task-timeout-sec" "$TASK_TIMEOUT_SECONDS"
require_nonneg_int "--max-tasks" "$MAX_TASKS"
require_nonneg_int "--max-failures" "$MAX_CONSECUTIVE_FAILURES"
if [[ -n "$NOW_EPOCH_OVERRIDE" ]]; then
  require_nonneg_int "--now-epoch" "$NOW_EPOCH_OVERRIDE"
fi

if [[ -n "$RUNNER_TZ" ]]; then
  if ! python3 -c "from zoneinfo import ZoneInfo; ZoneInfo('$RUNNER_TZ')" 2>/dev/null; then
    EXIT_CODE_OVERRIDE=2 die "Invalid timezone: '${RUNNER_TZ}'"
  fi
fi

# Resolve tasks file (prefer TASKS.md, auto-fallback to TASK.md)
if [[ -n "$TASKS_FILE" ]]; then
  TASKS_FILE="$(resolve_path "$TASKS_FILE")"
  [[ -f "$TASKS_FILE" ]] || EXIT_CODE_OVERRIDE=2 die "Tasks file not found: ${TASKS_FILE}"
else
  if [[ -f "${REPO_ROOT}/TASKS.md" ]]; then
    TASKS_FILE="${REPO_ROOT}/TASKS.md"
  elif [[ -f "${REPO_ROOT}/TASK.md" ]]; then
    TASKS_FILE="${REPO_ROOT}/TASK.md"
    log_msg "INFO" "TASKS.md not found; automatically using ${TASKS_FILE}"
  else
    EXIT_CODE_OVERRIDE=2 die "Neither TASKS.md nor TASK.md found in ${REPO_ROOT}"
  fi
fi

HANDOVER_FILE="$(resolve_path "$HANDOVER_FILE")"
LOG_DIR_RAW="$LOG_DIR"
LOG_DIR="$(resolve_path "$LOG_DIR")"

# Resolve runner
if [[ "$DRY_RUN" == "1" ]]; then
  AGENT_RUNNER="dry-run"
fi

if [[ "$AGENT_RUNNER" == "auto" ]]; then
  if [[ -n "$CUSTOM_AGENT_CMD" ]]; then
    AGENT_RUNNER="custom"
  elif command -v agy >/dev/null 2>&1; then
    AGENT_RUNNER="agy"
  elif command -v codex >/dev/null 2>&1; then
    AGENT_RUNNER="codex"
  else
    EXIT_CODE_OVERRIDE=2 die "No supported agent CLI found (agy, codex) and --agent-cmd not provided."
  fi
fi

case "$AGENT_RUNNER" in
  agy)
    command -v agy >/dev/null 2>&1 || EXIT_CODE_OVERRIDE=2 die "Runner 'agy' selected, but 'agy' is not on PATH."
    ;;
  codex)
    command -v codex >/dev/null 2>&1 || EXIT_CODE_OVERRIDE=2 die "Runner 'codex' selected, but 'codex' is not on PATH."
    ;;
  custom)
    [[ -n "$CUSTOM_AGENT_CMD" ]] || EXIT_CODE_OVERRIDE=2 die "Runner 'custom' requires --agent-cmd or CUSTOM_AGENT_CMD."
    ;;
  dry-run)
    ;;
  *)
    EXIT_CODE_OVERRIDE=2 die "Invalid --runner '${AGENT_RUNNER}'. Expected: auto, agy, codex, custom, dry-run."
    ;;
esac

# ---- Acquire concurrency lock ----
mkdir -p "$LOG_DIR"
LOCK_FILE="${LOG_DIR}/nightly_runner.lock"
exec 9>"$LOCK_FILE"
if ! flock -n 9; then
  EXIT_CODE_OVERRIDE=3 die "Another nightly_runner.sh instance is already running (lock: ${LOCK_FILE})."
fi
LOCK_ACQUIRED=1

# ---- Initialize run directory, timing & git metadata ----
REAL_START_EPOCH="$(date +%s)"
START_EPOCH="$(current_epoch)"
RUN_ID="$(date -u -d "@${START_EPOCH}" '+%Y%m%dT%H%M%SZ' 2>/dev/null || python3 -c "from datetime import datetime, timezone; print(datetime.fromtimestamp(${START_EPOCH}, timezone.utc).strftime('%Y%m%dT%H%M%SZ'))")"
RUN_DIR="${LOG_DIR}/run-${RUN_ID}"
mkdir -p "$RUN_DIR"
TASKS_JSON="${RUN_DIR}/tasks.json"
TASKS_STATUS_JSON="${RUN_DIR}/tasks_status.json"
RESULTS_JSONL="${RUN_DIR}/results.jsonl"
: > "$RESULTS_JSONL"

mapfile -t cutoff_info < <(compute_cutoff_info "$START_EPOCH" "$CUTOFF_TIME" "$RUNNER_TZ")
CUTOFF_EPOCH="${cutoff_info[0]}"
CUTOFF_HUMAN="${cutoff_info[1]}"
START_HUMAN="${cutoff_info[2]}"

START_GIT_SHA="$(git -C "$REPO_ROOT" rev-parse --short HEAD 2>/dev/null || printf 'unknown')"
GIT_BRANCH="$(git -C "$REPO_ROOT" rev-parse --abbrev-ref HEAD 2>/dev/null || printf 'unknown')"

parse_tasks_file "$TASKS_FILE" "$TASKS_JSON"
refresh_task_statuses "$TASKS_FILE" "$TASKS_STATUS_JSON"

TASK_COUNT_TOTAL="$(python3 -c "import json; print(len(json.load(open('${TASKS_JSON}'))['tasks']))")"
INITIAL_DONE_COUNT="$(python3 -c "import json; print(sum(1 for t in json.load(open('${TASKS_JSON}'))['tasks'] if t['checked']))")"

if [[ -n "$START_FROM_TASK" ]]; then
  if ! python3 -c "import json, sys; tasks = json.load(open('${TASKS_JSON}'))['tasks']; sys.exit(0 if any(t['id'] == '${START_FROM_TASK}' for t in tasks) else 1)"; then
    EXIT_CODE_OVERRIDE=2 die "--start-from task ID '${START_FROM_TASK}' not found in ${TASKS_FILE}"
  fi
fi

RUN_INITIALIZED=1

log_msg "INFO" "Nightly run ${RUN_ID} initialized"
log_msg "INFO" "Tasks file: ${TASKS_FILE} (${TASK_COUNT_TOTAL} total, ${INITIAL_DONE_COUNT} already checked)"
log_msg "INFO" "Runner: ${AGENT_RUNNER} | Start: ${START_HUMAN} | Cutoff: ${CUTOFF_HUMAN}"

# Generate initial handover immediately so status is visible even if interrupted early
generate_handover "$HANDOVER_FILE"

# ---- Track in-run completed task IDs for dependency resolution ----
declare -A RUN_SUCCEEDED=()
START_FOUND=0
if [[ -z "$START_FROM_TASK" ]]; then
  START_FOUND=1
fi

# Extract ordered task IDs
mapfile -t ORDERED_TASK_IDS < <(python3 -c "import json; print('\n'.join(t['id'] for t in json.load(open('${TASKS_JSON}'))['tasks']))")

build_task_prompt() {
  local tid="$1"
  local prompt_path="$2"
  python3 - "$TASKS_JSON" "$TASKS_FILE" "$tid" "$prompt_path" <<'PY'
import json
import sys
from pathlib import Path

tasks_json_path, tasks_file_path, tid, prompt_path = sys.argv[1:5]
data = json.loads(Path(tasks_json_path).read_text(encoding="utf-8"))
task = next(t for t in data["tasks"] if t["id"] == tid)

parts = [
    f"# Autonomous Nightly Task Execution: {task['id']} — {task['title']}",
    "",
    f"You are executing **ONLY** task `{task['id']}` from `{tasks_file_path}`.",
    "Do not work on unrelated tasks. Complete this task end-to-end, verify it with all required checks, and stop.",
    "",
]

if data.get("protocol"):
    parts.extend([
        "## Agent Execution Protocol",
        "",
        data["protocol"],
        "",
    ])

parts.extend([
    "## Task Specification",
    "",
    task.get("body") or task["title"],
    "",
    "## Mandatory Completion & Safety Rules",
    "",
    "1. Never print, log, or commit raw secrets (`.env`, `DEEPSEEK_API_KEY`, `VNP_HASH_SECRET`, tokens, or hashes).",
    "2. Run the task-specific verification commands plus `npm run typecheck`, `npm run build`, and `npm test` (when applicable to the workspace) before marking the task done.",
    f"3. Only after all verification gates pass, update `{tasks_file_path}` to mark `{task['id']}` as `[x]` (both in the Master Index table and the task heading if present).",
    "4. Work on the current integration branch and commit each completed task cleanly on this branch (do not switch away to an unmerged branch or leave untracked worktrees) so subsequent dependent tasks inherit your changes.",
    "5. Never stage or commit `nightly_runner.sh`, `HANDOVER.md`, or `.nightly_logs/`; stage only files relevant to the current task and `TASK.md`.",
    "6. Summarize files changed, commands run, and observed results clearly.",
    "",
])

Path(prompt_path).write_text("\n".join(parts), encoding="utf-8")
PY
}

append_result_record() {
  local tid="$1"
  local title="$2"
  local status="$3"
  local duration_sec="$4"
  local exit_code="$5"
  local git_before="$6"
  local git_after="$7"
  local log_file="$8"
  local note="$9"
  python3 - "$RESULTS_JSONL" "$tid" "$title" "$status" "$duration_sec" "$exit_code" "$git_before" "$git_after" "$log_file" "$note" <<'PY'
import json
import sys
from pathlib import Path

(
    jsonl_path,
    tid,
    title,
    status,
    duration_sec,
    exit_code,
    git_before,
    git_after,
    log_file,
    note,
) = sys.argv[1:11]

record = {
    "id": tid,
    "title": title,
    "status": status,
    "duration_sec": int(duration_sec),
    "exit_code": int(exit_code) if exit_code.lstrip("-").isdigit() else exit_code,
    "git_before": git_before,
    "git_after": git_after,
    "log_file": log_file,
    "note": note,
}
with Path(jsonl_path).open("a", encoding="utf-8") as fh:
    fh.write(json.dumps(record) + "\n")
PY
}

# ---- Main Sequential Loop ----
LOOP_STOPPED_EARLY=0

for tid in "${ORDERED_TASK_IDS[@]}"; do
  if [[ "$START_FOUND" -eq 0 ]]; then
    if [[ "$tid" == "$START_FROM_TASK" ]]; then
      START_FOUND=1
    else
      continue
    fi
  fi

  # Check if already checked in TASKS_FILE
  is_checked="$(python3 -c "import json; print('1' if json.load(open('${TASKS_STATUS_JSON}')).get('${tid}', False) else '0')")"
  if [[ "$is_checked" == "1" ]]; then
    log_msg "INFO" "Skipping ${tid} (already marked [x])"
    continue
  fi

  # Check max-tasks budget before starting next task
  if [[ "$MAX_TASKS" -gt 0 && "$TASKS_RUN_COUNT" -ge "$MAX_TASKS" ]]; then
    STOP_REASON="MAX_TASKS_REACHED"
    LOOP_STOPPED_EARLY=1
    log_msg "INFO" "Reached --max-tasks limit (${MAX_TASKS}); stopping loop."
    break
  fi

  # Check cutoff before starting next task
  now_ep="$(current_epoch)"
  remaining=$(( CUTOFF_EPOCH - now_ep ))
  if [[ "$remaining" -le "$MIN_REMAINING_SECONDS" || "$remaining" -le "$CLEANUP_BUFFER_SECONDS" ]]; then
    STOP_REASON="CUTOFF_REACHED"
    LOOP_STOPPED_EARLY=1
    log_msg "WARN" "Cutoff approached (${remaining}s remaining <= min ${MIN_REMAINING_SECONDS}s / buffer ${CLEANUP_BUFFER_SECONDS}s); stopping before ${tid}."
    break
  fi

  task_title="$(python3 -c "import json; t=next(x for x in json.load(open('${TASKS_JSON}'))['tasks'] if x['id']=='${tid}'); print(t['title'])")"
  mapfile -t task_deps < <(python3 -c "import json; t=next(x for x in json.load(open('${TASKS_JSON}'))['tasks'] if x['id']=='${tid}'); print('\n'.join(t.get('depends_on', [])))")

  # Dependency gate
  if [[ "$IGNORE_DEPS" != "1" && "${#task_deps[@]}" -gt 0 ]]; then
    unmet_deps=()
    for dep in "${task_deps[@]}"; do
      [[ -n "$dep" ]] || continue
      dep_checked="$(python3 -c "import json; print('1' if json.load(open('${TASKS_STATUS_JSON}')).get('${dep}', False) else '0')")"
      if [[ "$dep_checked" != "1" && -z "${RUN_SUCCEEDED[$dep]:-}" ]]; then
        unmet_deps+=("$dep")
      fi
    done
    if [[ "${#unmet_deps[@]}" -gt 0 ]]; then
      unmet_str="$(IFS=', '; echo "${unmet_deps[*]}")"
      log_msg "WARN" "Skipping ${tid} (${task_title}) due to unmet dependencies: ${unmet_str}"
      append_result_record "$tid" "$task_title" "skipped_dependency" "0" "-" "-" "-" "" "Unmet dependencies: ${unmet_str}"
      generate_handover "$HANDOVER_FILE"
      continue
    fi
  fi

  # Compute clamped timeout so task + cleanup finishes strictly before cutoff
  max_allowed=$(( remaining - CLEANUP_BUFFER_SECONDS ))
  task_budget="$TASK_TIMEOUT_SECONDS"
  if [[ "$max_allowed" -lt "$task_budget" ]]; then
    task_budget="$max_allowed"
  fi
  if [[ "$task_budget" -le 0 ]]; then
    STOP_REASON="CUTOFF_REACHED"
    LOOP_STOPPED_EARLY=1
    log_msg "WARN" "Insufficient time budget (${task_budget}s) before cutoff; stopping."
    break
  fi

  prompt_file="${RUN_DIR}/${tid}.prompt.md"
  task_log="${RUN_DIR}/${tid}.log"
  build_task_prompt "$tid" "$prompt_file"

  git_before="$(git -C "$REPO_ROOT" rev-parse --short HEAD 2>/dev/null || printf 'unknown')"
  task_start_ep="$(current_epoch)"
  log_msg "INFO" "Starting ${tid}: ${task_title} (budget=${task_budget}s, remaining=${remaining}s, runner=${AGENT_RUNNER})"

  TASKS_RUN_COUNT=$(( TASKS_RUN_COUNT + 1 ))
  task_exit=0

  set +e
  case "$AGENT_RUNNER" in
    dry-run)
      {
        printf '[dry-run] Task: %s — %s\n' "$tid" "$task_title"
        printf '[dry-run] Prompt: %s\n' "$prompt_file"
        printf '[dry-run] Remaining before cutoff: %ss (task budget: %ss)\n' "$remaining" "$task_budget"
      } > "$task_log" 2>&1
      task_exit=0
      ;;
    agy)
      agy_args=(
        -p "$(cat "$prompt_file")"
        --mode auto
        --dangerously-skip-permissions
        --print-timeout "${task_budget}s"
        --output-format text
      )
      if [[ -n "$AGENT_MODEL" ]]; then
        agy_args+=(--model "$AGENT_MODEL")
      fi
      if [[ -n "$AGENT_EFFORT" ]]; then
        agy_args+=(--effort "$AGENT_EFFORT")
      fi
      (
        cd "$REPO_ROOT"
        exec timeout --signal=TERM --kill-after=30 "${task_budget}s" agy "${agy_args[@]}"
      ) > "$task_log" 2>&1 9>&- &
      ACTIVE_CHILD_PID=$!
      wait "$ACTIVE_CHILD_PID"
      task_exit=$?
      ACTIVE_CHILD_PID=""
      ;;
    codex)
      codex_args=(
        exec
        --cd "$REPO_ROOT"
        --sandbox workspace-write
        --approve-for-me
      )
      if [[ -n "$AGENT_MODEL" ]]; then
        codex_args+=(-m "$AGENT_MODEL")
      fi
      codex_args+=(-)
      (
        cd "$REPO_ROOT"
        exec timeout --signal=TERM --kill-after=30 "${task_budget}s" codex "${codex_args[@]}" < "$prompt_file"
      ) > "$task_log" 2>&1 9>&- &
      ACTIVE_CHILD_PID=$!
      wait "$ACTIVE_CHILD_PID"
      task_exit=$?
      ACTIVE_CHILD_PID=""
      ;;
    custom)
      (
        cd "$REPO_ROOT"
        export NIGHTLY_TASK_ID="$tid"
        export NIGHTLY_TASK_TITLE="$task_title"
        export NIGHTLY_TASK_PROMPT_FILE="$prompt_file"
        export NIGHTLY_TASK_LOG_FILE="$task_log"
        export NIGHTLY_TASKS_FILE="$TASKS_FILE"
        export NIGHTLY_REMAINING_SECONDS="$remaining"
        export NIGHTLY_TASK_BUDGET_SECONDS="$task_budget"
        export NIGHTLY_RUN_ID="$RUN_ID"
        export NIGHTLY_REPO_ROOT="$REPO_ROOT"
        exec timeout --signal=TERM --kill-after=30 "${task_budget}s" bash -c "$CUSTOM_AGENT_CMD"
      ) > "$task_log" 2>&1 9>&- &
      ACTIVE_CHILD_PID=$!
      wait "$ACTIVE_CHILD_PID"
      task_exit=$?
      ACTIVE_CHILD_PID=""
      ;;
  esac
  set -e

  task_end_ep="$(current_epoch)"
  duration_sec=$(( task_end_ep - task_start_ep ))
  if [[ "$duration_sec" -lt 0 ]]; then
    duration_sec=0
  fi
  git_after="$(git -C "$REPO_ROOT" rev-parse --short HEAD 2>/dev/null || printf 'unknown')"

  refresh_task_statuses "$TASKS_FILE" "$TASKS_STATUS_JSON"
  now_checked="$(python3 -c "import json; print('1' if json.load(open('${TASKS_STATUS_JSON}')).get('${tid}', False) else '0')")"

  task_status=""
  task_note=""
  if [[ "$AGENT_RUNNER" == "dry-run" ]]; then
    task_status="dry_run"
    RUN_SUCCEEDED["$tid"]=1
    CONSECUTIVE_FAILURES=0
  elif [[ "$task_exit" -eq 124 || "$task_exit" -eq 137 ]]; then
    task_status="timed_out"
    task_note="Task exceeded ${task_budget}s timeout (exit ${task_exit})"
    CONSECUTIVE_FAILURES=$(( CONSECUTIVE_FAILURES + 1 ))
  elif [[ "$task_exit" -ne 0 ]]; then
    task_status="failed"
    task_note="Agent exited with non-zero status ${task_exit}"
    CONSECUTIVE_FAILURES=$(( CONSECUTIVE_FAILURES + 1 ))
  elif [[ "$now_checked" == "1" ]]; then
    task_status="completed"
    RUN_SUCCEEDED["$tid"]=1
    CONSECUTIVE_FAILURES=0
  else
    task_status="completed_unmarked"
    task_note="Agent exited 0, but ${tid} is still [ ] in ${TASKS_FILE}"
    RUN_SUCCEEDED["$tid"]=1
    CONSECUTIVE_FAILURES=0
  fi

  log_msg "INFO" "Finished ${tid}: status=${task_status}, exit=${task_exit}, duration=${duration_sec}s"
  append_result_record "$tid" "$task_title" "$task_status" "$duration_sec" "$task_exit" "$git_before" "$git_after" "$task_log" "$task_note"
  generate_handover "$HANDOVER_FILE"

  # If task timed out right against cutoff window, stop cleanly
  post_remaining=$(( CUTOFF_EPOCH - $(current_epoch) ))
  if [[ "$task_status" == "timed_out" && ( "$post_remaining" -le "$MIN_REMAINING_SECONDS" || "$post_remaining" -le "$CLEANUP_BUFFER_SECONDS" ) ]]; then
    STOP_REASON="CUTOFF_REACHED"
    LOOP_STOPPED_EARLY=1
    log_msg "WARN" "Cutoff window reached after ${tid} timed out (${post_remaining}s remaining); stopping loop."
    break
  fi

  # Circuit breaker on consecutive failures
  if [[ "$MAX_CONSECUTIVE_FAILURES" -gt 0 && "$CONSECUTIVE_FAILURES" -ge "$MAX_CONSECUTIVE_FAILURES" ]]; then
    STOP_REASON="MAX_FAILURES_REACHED"
    LOOP_STOPPED_EARLY=1
    log_msg "ERROR" "Circuit breaker triggered after ${CONSECUTIVE_FAILURES} consecutive failures; stopping loop."
    break
  fi
done

if [[ "$LOOP_STOPPED_EARLY" -eq 0 ]]; then
  STOP_REASON="ALL_TASKS_COMPLETE"
fi

log_msg "INFO" "Loop finished with stop_reason=${STOP_REASON}"
exit 0
