"""Oracle host collector. One bounded sample, no order writes or local secrets."""
import concurrent.futures
import datetime as dt
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import time
import urllib.request

WORKER = "tpp-risk-worker"
SITE = "https://www.thepeopleprop.live/"
TERMINAL = "https://trade.thepeopleprop.live/api/health"
DB = "https://hwojukqnjripkvaiucex.supabase.co"
UTC = dt.timezone.utc


def run(*args):
    return subprocess.run(args, timeout=5, check=True, stdout=subprocess.PIPE,
                          stderr=subprocess.DEVNULL, text=True).stdout.strip()


def check(label, detail, state="ok", **fields):
    return dict(label=label, detail=detail, state=state, **fields)


def parse_date(raw):
    return dt.datetime.fromisoformat(raw.replace("Z", "+00:00"))


def cycle_reports(lines):
    rows = []
    for line in lines:
        try:
            stamp, payload = line.split(" ", 1)
            obj = json.loads(payload)
            if not all(k in obj for k in ("cycles", "errors", "fresh", "missing")):
                continue
            rows.append((parse_date(stamp[:19]+"Z"), obj))
        except (ValueError, TypeError):
            continue
    return rows


def worker_health(lines, now):
    rows = cycle_reports(lines)
    label = "Risk worker"
    if len(rows) < 2 or not 0 <= (now - rows[-1][0]).total_seconds() < 75:
        return check(label, "No recent pair of cycle reports", "critical")
    before, last = rows[-2][1], rows[-1][1]
    delta = last["cycles"] - before["cycles"]
    if last["errors"] > before["errors"]:
        return check(label, "New risk engine errors", "critical")
    if delta <= 0:
        # A pause is still visible. A stalled worker can affect crypto too.
        return check(label, "Cycles stopped · waiting for quotes" if last["missing"]
                     else "Cycles stopped", "critical")
    if last.get("missing"):
        return check(label, "Missing marks · " + ", ".join(last["missing"])[:100], "critical")
    return check(label, f'+{delta} cycles · {last["fresh"]} fresh symbols')


def standby_health(lines, now):
    rows = cycle_reports(lines)
    label = "Backup feed"
    if not rows or not 0 <= (now - rows[-1][0]).total_seconds() < 75:
        return check(label, "Waiting for worker report", "unknown")
    last = rows[-1][1]
    if last.get("backup"):
        return check(label, "On backup · " + ", ".join(last["backup"])[:100], "warning")
    if "standbyMissing" not in last:
        return check(label, "Standby status unavailable", "unknown")
    pending = last["standbyMissing"]
    if pending is None:
        return check(label, "Standby off · primary feeds only", "warning")
    if pending:
        return check(label, "Standby gap · " + ", ".join(pending)[:100], "warning")
    return check(label, "Configured open-market subscriptions ready")


def worker():
    if run("/usr/bin/docker", "inspect", "-f", "{{.State.Status}}", WORKER) != "running":
        return {"worker": check("Risk worker", "Container stopped", "critical"),
                "standby": check("Backup feed", "Worker stopped", "unknown")}
    lines = run("/usr/bin/docker", "logs", "--timestamps", "--since", "150s",
                "--tail", "120", WORKER).splitlines()
    now = dt.datetime.now(UTC)
    return {"worker": worker_health(lines, now), "standby": standby_health(lines, now)}


def cutoff():
    raw = run("/usr/bin/systemctl", "show", "tpp-risk-worker-cutoff.timer",
              "-p", "NextElapseUSecRealtime", "--value")
    if raw in ("", "n/a"):
        return check("Worker cutoff", "No scheduled stop detected")
    end = dt.datetime.strptime(raw, "%a %Y-%m-%d %H:%M:%S UTC").replace(tzinfo=UTC)
    remaining = (end - dt.datetime.now(UTC)).total_seconds()
    return check("Worker cutoff", end.astimezone(dt.timezone(dt.timedelta(minutes=330))).strftime(
        "%d %b %Y · %H:%M IST"), "warning" if remaining < 7 * 86400 else "ok")


def usage(label, percent, limit):
    return check(label, f"{percent:.1f}% used", "warning" if percent >= limit else "ok",
                 percent=round(percent, 1))


def cpu():
    def read():
        parts = list(map(int, Path("/proc/stat").read_text().splitlines()[0].split()[1:9]))
        return sum(parts), parts[3]
    current = read()
    state = Path("/run/tpp-health/cpu")
    if state.exists():
        previous = json.loads(state.read_text())
    else:
        previous = current
        time.sleep(1)
        current = read()
    if state.parent.exists():
        state.write_text(json.dumps(current))
    busy = 1 - (current[1]-previous[1]) / (current[0]-previous[0])
    return usage("CPU", 100 * busy, 90)


def memory():
    values = {row.split(":")[0]: int(row.split()[1])
              for row in Path("/proc/meminfo").read_text().splitlines()}
    return usage("Memory", 100*(1-values["MemAvailable"]/values["MemTotal"]), 90)


def disk():
    space = shutil.disk_usage("/")
    return usage("Disk", 100 * space.used / space.total, 85)


def fetch(url, html=False):
    start = time.monotonic()
    request = urllib.request.Request(url, headers={"User-Agent": "TPP-Health/1.0"})
    with urllib.request.urlopen(request, timeout=8) as response:
        data = response.read(8192 if html else 32768)
        if response.status != 200 or response.geturl() != url:
            raise ValueError()
    return (data if html else json.loads(data)), round(1000 * (time.monotonic()-start))


def site():
    data, latency = fetch(SITE, True)
    if b"<html" not in data.lower() or b"The People Prop" not in data:
        raise ValueError()
    return check("Website", f"{latency} ms", "warning" if latency > 3000 else "ok")


def terminal():
    data, latency = fetch(TERMINAL)
    if data.get("service") != "tpp-terminal" or data.get("ok") is not True:
        raise ValueError()
    if data.get("priceFeed") != "live":
        return check("Trading terminal", "Feed unavailable", "critical")
    return check("Trading terminal", f"{latency} ms", "warning" if latency > 3000 else "ok")


def services():
    data, _ = fetch(SITE+"api/status")
    age = (dt.datetime.now(UTC) - parse_date(data["checkedAt"])).total_seconds()
    if not -10 <= age <= 150:
        raise ValueError()
    results = {"status": check("Service checks", f"{round(age)}s old")}
    for key, label in [("auth", "Supabase Auth"), ("data", "Database API"),
                       ("payments", "NOWPayments")]:
        row = next((r for r in data["services"] if r["key"] == key), {})
        state = {"operational": "ok", "degraded": "warning"}.get(row.get("state"), "critical")
        ms = row.get("latency")
        results[key] = check(label, f"{ms} ms" if state != "critical" and isinstance(ms, int)
                             else "Unavailable", state)
    return results


def collect():
    tasks = [(site, "Website"), (terminal, "Trading terminal"), (worker, "Risk worker"),
             (cutoff, "Worker cutoff"), (cpu, "CPU"), (memory, "Memory"), (disk, "Disk"),
             (services, "Service checks")]
    checks = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool:
        jobs = [(fn, label, pool.submit(fn)) for fn, label in tasks]
        for fn, label, job in jobs:
            try:
                value = job.result()
                if fn in (services, worker):
                    checks.update(value)
                else:
                    checks[fn.__name__] = value
            except Exception:
                key = "status" if fn == services else fn.__name__
                checks[key] = check(label, "Could not complete check", "critical")
                if fn == worker:
                    checks["standby"] = check("Backup feed", "Worker unavailable", "unknown")
                if fn == services:
                    for k, name in [("auth", "Supabase Auth"), ("data", "Database API"),
                                    ("payments", "NOWPayments")]:
                        checks[k] = check(name, "Status unavailable", "unknown")
    return checks


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def publish(checks):
    # Reuse the existing root-only container configuration in memory, even if stopped.
    # Do not persist or send credentials to any URL supplied by a probe.
    env = json.loads(run("/usr/bin/docker", "inspect", "-f", "{{json .Config.Env}}", WORKER))
    key = next(v.split("=", 1)[1] for v in env if v.startswith("SUPABASE_SERVICE_ROLE_KEY="))
    body = {"id": 1, "sampled_at": dt.datetime.now(UTC).isoformat(), "checks": checks}
    request = urllib.request.Request(DB+"/rest/v1/infrastructure_probe",
                                     data=json.dumps(body).encode(), headers={
        "apikey": key, "Authorization": "Bearer "+key, "Content-Type": "application/json",
        "Prefer": "resolution=merge-duplicates,return=minimal"})
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
    with opener.open(request, timeout=8) as response:
        if response.status not in (200, 201, 204):
            raise ValueError()


if __name__ == "__main__":
    try:
        os.environ["TZ"] = "UTC"
        checks = collect()
        if sys.argv[1:] == ["--publish"]:
            publish(checks)
        else:
            print(json.dumps(checks, ensure_ascii=False))
    except Exception as exc:
        sys.exit("Collection failed (" + type(exc).__name__ + ")")
