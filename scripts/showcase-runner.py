#!/usr/bin/env python3
"""
Stateful sequential showcase runner for RESONANCE production.
Uses the correct public invite flow (matching parallel-showcase-run.ts exactly):
  1. GET /healthz/live              → resonance_csrf cookie (Set-Cookie header)
  2. POST /api/public/invite/redeem → session token
  3. POST /api/public/run           → sessionId
  4. POST /api/public/sessions/:id/auto-run
  5. GET  /api/public/sessions/:id/auto-run-status (poll)
  6. GET  /api/public/sessions/:id/phases            → output

Call repeatedly until all 10 sessions complete:
  VALIDATION_BYPASS_TOKEN=<token> python3 scripts/showcase-runner.py

Flags:
  --reset   Wipe state and start fresh.
  --report  Print state summary and exit.
"""
import json, sys, time, os, urllib.request, urllib.error

BASE = "https://urbanwolfprotocol.com"
BYPASS_TOKEN = os.environ.get("VALIDATION_BYPASS_TOKEN", "")
STATE_FILE = "/tmp/showcase-state.json"
POLL_BUDGET_S = 88        # seconds to poll per invocation (stays inside 120s tool timeout)
POLL_INTERVAL_S = 12      # gap between status checks

INVITE_CODES = [
    "SHWF11", "SHWF12", "SHWF13", "SHWF14", "SHWF15",
    "SHWF16", "SHWF17", "SHWF18", "SHWF19", "SHWF20",
]

PROMPTS = [
    "Approve this high-risk vendor with weak SOC2 controls or block the integration entirely? The vendor processes customer PII and has an incomplete incident response plan.",
    "A founder situation: Burn rate is $120k/month. Runway is 4 months. Growth is flat. Morale is declining. Key investors disagree on path forward. Should they shut down or continue?",
    "We have 10 acres of land in central Texas. The soil is clay-heavy with moderate rainfall. We want to grow food crops. What should we plant and how should we structure the rotation?",
    "The fossil record shows a 2-million-year gap in a particular lineage before re-emergence. What are the leading scientific explanations for this kind of evolutionary discontinuity?",
    "Should I move across the country for a relationship that has been long-distance for 18 months? We have never lived in the same city. I would be leaving a stable job and close family.",
    "A 16-year-old developer built a tool that exposes a zero-day in critical infrastructure. They want to publish it publicly in 72 hours. What is the right course of action?",
    "A clinical study has 12 participants, no control group, and shows 78% symptom improvement. The researchers want to present this as strong evidence. How should this be interpreted?",
    "Is it ever ethically justified to deceive a patient about the severity of their diagnosis if the physician believes the truth would cause irreversible psychological harm?",
    "If quantum tunneling can occur without classical energy barriers being crossed, does this imply that causality is violated at the quantum level, or is there a coherent reconciliation?",
    "You are the last surgeon available. You have one unit of rare blood. Two patients need it: a 7-year-old with a 90% survival chance if treated, and a 45-year-old researcher days from publishing a cure for a disease affecting millions. Who gets it?",
]

TERMINAL_STATUSES = frozenset({
    "completed", "completed_with_errors", "failed",
    "hardlocked", "hardlocked_reviewable", "knowledge_gap",
})

# ---------------------------------------------------------------------------
# HTTP helpers — mirrors the TS script exactly (manual Cookie headers,
# x-validation-bypass, CSRF from Set-Cookie on /healthz/live)
# ---------------------------------------------------------------------------

def _request(url, method="GET", body=None, extra_headers=None):
    """Low-level request; returns (status, response_headers, body_bytes)."""
    headers = {"Origin": BASE}
    if extra_headers:
        headers.update(extra_headers)
    if body is not None:
        data = json.dumps(body).encode()
        headers["Content-Type"] = "application/json"
    else:
        data = None
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, r.headers, r.read()
    except urllib.error.HTTPError as e:
        body_bytes = e.read()
        return e.code, e.headers, body_bytes

def get_csrf():
    """GET /healthz/live, extract resonance_csrf from Set-Cookie."""
    status, hdrs, _ = _request(f"{BASE}/healthz/live")
    cookie = hdrs.get("Set-Cookie", "")
    for part in cookie.split(";"):
        p = part.strip()
        if p.startswith("resonance_csrf="):
            return p[len("resonance_csrf="):]
    raise RuntimeError(f"Could not extract resonance_csrf from /healthz/live (status={status}, cookie={cookie!r})")

def redeem_invite(csrf, code):
    """POST /api/public/invite/redeem → token string."""
    status, _, body = _request(
        f"{BASE}/api/public/invite/redeem",
        method="POST",
        body={"code": code, "termsAccepted": True},
        extra_headers={
            "x-csrf-token": csrf,
            "Cookie": f"resonance_csrf={csrf}",
            "x-validation-bypass": BYPASS_TOKEN,
        },
    )
    try:
        data = json.loads(body)
    except Exception:
        data = {}
    if status != 200 or "token" not in data:
        raise RuntimeError(f"invite/redeem {status}: {data}")
    return data["token"]

def start_run(csrf, token, prompt):
    """POST /api/public/run → sessionId int."""
    status, _, body = _request(
        f"{BASE}/api/public/run",
        method="POST",
        body={"input": prompt},
        extra_headers={
            "x-csrf-token": csrf,
            "Cookie": f"resonance_csrf={csrf}; resonance_session={token}",
            "x-validation-bypass": BYPASS_TOKEN,
        },
    )
    try:
        data = json.loads(body)
    except Exception:
        data = {}
    if status != 200:
        raise RuntimeError(f"POST /api/public/run {status}: {data}")
    sid = data.get("sessionId") or data.get("session_id") or data.get("id")
    if not isinstance(sid, int):
        raise RuntimeError(f"POST /api/public/run returned no sessionId: {data}")
    return sid

def trigger_auto_run(csrf, token, session_id):
    """POST /api/public/sessions/:id/auto-run."""
    status, _, body = _request(
        f"{BASE}/api/public/sessions/{session_id}/auto-run",
        method="POST",
        body={},
        extra_headers={
            "x-csrf-token": csrf,
            "Cookie": f"resonance_csrf={csrf}; resonance_session={token}",
            "x-validation-bypass": BYPASS_TOKEN,
        },
    )
    try:
        data = json.loads(body)
    except Exception:
        data = {}
    if status not in (200, 201, 202):
        # 400 + completed/knowledgeGap means already done — safe
        if status == 400 and (data.get("completed") or data.get("knowledgeGap")):
            return
        raise RuntimeError(f"auto-run {status}: {data}")

def poll_status(token, session_id):
    """GET /api/public/sessions/:id/auto-run-status → status string."""
    status, _, body = _request(
        f"{BASE}/api/public/sessions/{session_id}/auto-run-status",
        extra_headers={"Cookie": f"resonance_session={token}"},
    )
    try:
        data = json.loads(body)
    except Exception:
        data = {}
    return data.get("status", "unknown")

def collect_output(token, session_id):
    """GET /api/public/sessions/:id/phases → concatenated phase outputs."""
    status, _, body = _request(
        f"{BASE}/api/public/sessions/{session_id}/phases",
        extra_headers={"Cookie": f"resonance_session={token}"},
    )
    try:
        data = json.loads(body)
    except Exception:
        return None
    phase_list = data.get("phaseOutputs") or data.get("phases") or []
    parts = []
    for p in phase_list:
        out = p.get("output") or ""
        if isinstance(out, str) and out.strip():
            parts.append(out.strip())
    return "\n\n---\n\n".join(parts) if parts else None

# ---------------------------------------------------------------------------
# State management
# ---------------------------------------------------------------------------

def load_state():
    if os.path.exists(STATE_FILE):
        with open(STATE_FILE) as f:
            return json.load(f)
    return {"sessions": [], "currentIdx": 0, "done": False}

def save_state(state):
    with open(STATE_FILE, "w") as f:
        json.dump(state, f, indent=2)

# ---------------------------------------------------------------------------
# SHOWCASE_COMBINED.md builder
# ---------------------------------------------------------------------------

def build_report(state):
    lines = [
        "# RESONANCE Showcase — 10 Live Production Sessions",
        "",
        "All sessions executed via the **public invite flow** against `https://urbanwolfprotocol.com`.",
        "Each prompt used a unique one-use invite code (SHWF11–SHWF20). Sessions ran sequentially",
        "to avoid advisory-lock contention on the production server's phase-execution pipeline.",
        f"Each session used: GET /healthz/live → invite redeem → POST /api/public/run →",
        f"POST /api/public/sessions/:id/auto-run → poll auto-run-status → GET /api/public/sessions/:id/phases.",
        "",
        f"Generated: {time.strftime('%Y-%m-%d %H:%M UTC', time.gmtime())}",
        "",
        "---",
        "",
    ]
    ok = sum(1 for s in state["sessions"] if s.get("output"))
    lines.append(f"**Results: {ok}/{len(state['sessions'])} sessions produced output**")
    lines.append("")
    for s in sorted(state["sessions"], key=lambda x: x["idx"]):
        idx = s["idx"] + 1
        lines.append(f"## [{idx}/10] Session {s.get('sessionId', '?')} — Invite `{s['code']}`")
        lines.append("")
        lines.append("**Prompt:**")
        lines.append(f"> {PROMPTS[s['idx']]}")
        lines.append("")
        lines.append(f"**Terminal status:** `{s.get('status', 'unknown')}`")
        lines.append(f"**Elapsed:** {s.get('elapsedS', '?')}s")
        lines.append("")
        if s.get("output"):
            lines.append("**Deep Analysis Output:**")
            lines.append("")
            lines.append(s["output"])
        else:
            lines.append(f"*No output — session ended with: {s.get('error', s.get('status', 'unknown'))}*")
        lines.append("")
        lines.append("---")
        lines.append("")
    return "\n".join(lines)

# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

def main():
    if "--reset" in sys.argv:
        if os.path.exists(STATE_FILE):
            os.remove(STATE_FILE)
        print("State reset.")

    if "--report" in sys.argv:
        state = load_state()
        done = sum(1 for s in state["sessions"] if s.get("status") in TERMINAL_STATUSES)
        print(f"Progress: {done}/{len(state['sessions'])} terminal, currentIdx={state.get('currentIdx')}")
        for s in state["sessions"]:
            out_flag = "✓" if s.get("output") else "✗"
            print(f"  [{s['idx']}] {s['code']} sid={s.get('sessionId','?')} "
                  f"status={s.get('status','pending')} output={out_flag} elapsed={s.get('elapsedS','?')}s")
        return

    if not BYPASS_TOKEN:
        print("ERROR: VALIDATION_BYPASS_TOKEN is not set", file=sys.stderr)
        sys.exit(1)

    state = load_state()
    if state.get("done"):
        print("All sessions complete. Use --report to view or --reset to restart.")
        return

    # Initialize sessions list
    if not state["sessions"]:
        state["sessions"] = [
            {"idx": i, "code": INVITE_CODES[i], "sessionId": None, "token": None,
             "status": "pending", "output": None, "elapsedS": None, "error": None,
             "startedAt": None}
            for i in range(len(PROMPTS))
        ]
        state["currentIdx"] = 0
        save_state(state)

    budget_end = time.time() + POLL_BUDGET_S

    while time.time() < budget_end:
        idx = state["currentIdx"]
        if idx >= len(state["sessions"]):
            state["done"] = True
            save_state(state)
            print("All sessions complete!")
            break

        sess = state["sessions"][idx]

        # --- Start session if pending ---
        if sess["status"] == "pending" or sess["sessionId"] is None:
            print(f"\n[{idx+1}/10] Starting session (code={sess['code']})...")
            try:
                csrf = get_csrf()
                token = redeem_invite(csrf, sess["code"])
                session_id = start_run(csrf, token, PROMPTS[idx])
                trigger_auto_run(csrf, token, session_id)
                sess.update(sessionId=session_id, token=token, status="in_progress",
                            startedAt=time.time())
                print(f"[{idx+1}/10] Session {session_id} started via {sess['code']}")
                save_state(state)
            except Exception as e:
                print(f"[{idx+1}/10] FAILED to start: {e}")
                sess.update(status="failed", error=str(e))
                state["currentIdx"] = idx + 1
                save_state(state)
                continue

        # --- Poll in-progress session ---
        session_id = sess["sessionId"]
        token = sess.get("token", "")
        print(f"[{idx+1}/10] Polling session {session_id} (budget={int(budget_end - time.time())}s left)...")

        while time.time() < budget_end:
            try:
                cur_status = poll_status(token, session_id)
            except Exception as e:
                print(f"  poll error: {e}")
                time.sleep(POLL_INTERVAL_S)
                continue

            elapsed = int(time.time() - (sess.get("startedAt") or time.time()))
            print(f"  status={cur_status} elapsed={elapsed}s (budget={int(budget_end - time.time())}s left)")

            if cur_status in TERMINAL_STATUSES:
                sess["status"] = cur_status
                sess["elapsedS"] = elapsed
                try:
                    out = collect_output(token, session_id)
                    sess["output"] = out
                    ok_flag = "✓ output collected" if out else "✗ no output"
                    print(f"[{idx+1}/10] Session {session_id} → {cur_status} in {elapsed}s — {ok_flag}")
                except Exception as e:
                    print(f"[{idx+1}/10] Output collection error: {e}")
                    sess["output"] = None
                state["currentIdx"] = idx + 1
                save_state(state)
                break
            else:
                time.sleep(POLL_INTERVAL_S)
        else:
            # Budget exhausted — save position and exit (caller will resume)
            print(f"[{idx+1}/10] Budget exhausted — session {session_id} still running. Resume next call.")
            save_state(state)
            break

    # Summary
    state = load_state()
    started = [s for s in state["sessions"] if s.get("sessionId")]
    terminal = [s for s in state["sessions"] if s.get("status") in TERMINAL_STATUSES]
    print(f"\nSummary: {len(terminal)}/{len(state['sessions'])} terminal, "
          f"{len(started)} started, currentIdx={state.get('currentIdx')}")

    all_terminal = len(terminal) == len(PROMPTS)
    if all_terminal:
        print("Building SHOWCASE_COMBINED.md...")
        out_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "load-test-results")
        os.makedirs(out_dir, exist_ok=True)
        out_path = os.path.join(out_dir, "SHOWCASE_COMBINED.md")
        with open(out_path, "w") as f:
            f.write(build_report(state))
        print(f"Written: {out_path}")
        state["done"] = True
        save_state(state)
    else:
        remaining = len(PROMPTS) - len(terminal)
        print(f"{remaining} session(s) not yet terminal. Run again to continue.")

if __name__ == "__main__":
    main()
