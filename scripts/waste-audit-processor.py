#!/usr/bin/env python3
"""
RESONANCE Waste Audit Processor
Streams each JSONL transcript, extracts waste signals, outputs waste-raw.json.

Turn structure:
  Each JSONL line = one turn. The script maintains a two-turn window:
    prev_turn  = last fully-seen agent turn (text + tool calls)
    curr_turn  = the record being processed (user message + agent response)
  This gives true per-turn sequential pairing: user message in turn N is
  paired with the agent action from turn N-1 for PHANTOM_VERIFICATION checks.
"""

import json
import os
import re
import sys
from pathlib import Path

TRANSCRIPT_DIR = Path(".local/state/replit/agent/transcript")
OUTPUT_FILE = Path(".local/downloads/waste-raw.json")

# ---------------------------------------------------------------------------
# Signal patterns
# ---------------------------------------------------------------------------

FRUSTRATION_PATTERNS = [
    r"\bagain\b",
    r"\bI told you\b",
    r"\bI said\b",
    r"\bhow many times\b",
    r"\bI already told you\b",
    r"\bthat'?s wrong\b",
    r"\bthat'?s not right\b",
    r"\bnot what I asked\b",
    r"\bredo\b",
    r"\byou were supposed to\b",
    r"\byou should have\b",
    r"\bI expected\b",
    r"[A-Z]{3,}",
    r"\bwhat the fuck\b",
    r"\bwtf\b",
    r"\bjesus\b",
    r"\bffs\b",
    r"\bstop\b.{0,30}\b(doing|adding|changing|breaking)\b",
    r"\bno,?\s+(?:don'?t|stop|you)\b",
    r"\bwhy (?:did you|would you|are you)\b",
]

REGRESSION_PATTERNS = [
    r"\bI thought we (?:built|made|added|created|did|had|fixed)\b",
    r"\bdidn'?t we already\b",
    r"\bwe already (?:did|built|have|added|made|created|fixed)\b",
    r"\bwe already have\b",
    r"\bwhat happened to\b",
    r"\bwhere did\b.{0,30}\bgo\b",
    r"\bwhat happened\b",
    r"\bwhy did you change\b",
    r"\bwhy is this different\b",
    r"\bthis was working before\b",
    r"\bI'?m confused\b",
    r"\bso confused\b",
    r"\bwhat'?s going on\b",
    r"\byou broke\b",
    r"\bnow it'?s broken\b",
    r"\bnow it doesn'?t\b",
    r"\bI thought this was done\b",
    r"\bwasn'?t this finished\b",
    r"\bI thought this was finished\b",
    r"\bdisappeared\b",
    r"\bregression\b",
]

SELF_CORRECTION_PATTERNS = [
    r"\bmy bad\b",
    r"\bI was wrong\b",
    r"\bI misspoke\b",
    r"\bI made a mistake\b",
    r"\bactually I\b",
    r"\bI changed my mind\b",
    r"\bforget what I said\b",
    r"\bscratch that\b",
    r"\bnever mind\b",
    r"\bI realize now\b",
    r"\blet'?s change direction\b",
    r"\bwrong chat\b",
    r"\bbad,? wrong\b",
]

COST_PATTERNS = [
    r"\bwaste\b",
    r"\bcost\b",
    r"\bmoney\b",
    r"\bwasted\b",
    r"\bpaying\b",
    r"\bcredit\b",
    r"\bexpensive\b",
    r"\binefficient\b",
    r"\bredundant\b",
    r"\bunnecessary\b",
    r"\bmonths\b",
    r"\bhours\b",
    r"\btime\b",
    r"\bagain\b",
    r"\bI thought we\b",
    r"\bdidn'?t we\b",
    r"\bwe already\b",
]

# Intent-to-read phrases the agent uses before a read call
# Pattern captures the file name / path mentioned after the intent verb
PHANTOM_READ_INTENT_RE = re.compile(
    r"(?:"
    r"(?:I will|I'?ll|let me|I need to|I should|I am going to|I'?m going to|going to)\s+read"
    r"|read(?:ing)?\s+(?:through|over|the file|that file|this file|it|them)?"
    r"|check(?:ing)?\s+(?:the file|that file|this file)?"
    r")\s*[`'\"]?\s*([^\s`'\",.;:)\]]+\.(?:ts|tsx|js|py|md|json|sql|sh))",
    re.IGNORECASE,
)

def compile_patterns(patterns):
    return [re.compile(p, re.IGNORECASE) for p in patterns]

FRUSTRATION_RE = compile_patterns(FRUSTRATION_PATTERNS)
REGRESSION_RE = compile_patterns(REGRESSION_PATTERNS)
SELF_CORRECTION_RE = compile_patterns(SELF_CORRECTION_PATTERNS)
COST_RE = compile_patterns(COST_PATTERNS)

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def extract_text(content):
    """Extract plain text from message content (string or block list)."""
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        parts = []
        for block in content:
            if isinstance(block, dict) and block.get("type") == "text":
                parts.append(block.get("text", ""))
        return " ".join(parts)
    return ""

def match_any(text, pattern_list):
    for p in pattern_list:
        if p.search(text):
            return True
    return False

def parse_args(raw):
    if isinstance(raw, dict):
        return raw
    if isinstance(raw, str):
        try:
            return json.loads(raw)
        except Exception:
            return {}
    return {}

SOURCE_EXTS = {'.ts', '.tsx', '.js', '.jsx', '.py', '.md', '.json', '.sql', '.sh'}

def get_tool_calls(messages):
    """Collect all tool_call objects from a list of messages (any role)."""
    calls = []
    for msg in messages:
        if not isinstance(msg, dict):
            continue
        for call in msg.get("tool_calls", []):
            if isinstance(call, dict):
                calls.append(call)
    return calls

def check_partial_reads(tool_calls):
    """Return list of read calls that use both offset and limit on source files."""
    partial_reads = []
    for call in tool_calls:
        if call.get("name") != "read":
            continue
        args = parse_args(call.get("arguments", {}))
        fp = args.get("file_path", "")
        has_offset = args.get("offset") is not None
        has_limit  = args.get("limit")  is not None
        if has_offset and has_limit and Path(fp).suffix.lower() in SOURCE_EXTS:
            partial_reads.append({
                "file":   fp,
                "offset": args.get("offset"),
                "limit":  args.get("limit"),
            })
    return partial_reads

def detect_phantom_verifications(prev_agent_text, prev_agent_tool_calls):
    """
    Check whether the preceding agent turn expressed intent to read specific
    files but did NOT include a read tool call for those files.

    Returns list of file names that were mentioned but not read.
    """
    mentioned_files = set()
    for match in PHANTOM_READ_INTENT_RE.finditer(prev_agent_text):
        raw = match.group(1).strip("'`\"")
        if raw:
            mentioned_files.add(Path(raw).name.lower())

    if not mentioned_files:
        return []

    actually_read = set()
    for call in prev_agent_tool_calls:
        if call.get("name") == "read":
            args = parse_args(call.get("arguments", {}))
            fp = args.get("file_path", "")
            if fp:
                actually_read.add(Path(fp).name.lower())

    return [f for f in mentioned_files if f not in actually_read]

# ---------------------------------------------------------------------------
# Per-session processor
# ---------------------------------------------------------------------------

def process_session(session_id, jsonl_path):
    """
    Stream a JSONL transcript and extract waste signals with true per-turn pairing.

    Turn window:
      - prev_agent_text      : assistant text from the PREVIOUS record
      - prev_agent_tool_calls: tool calls from the PREVIOUS record
    Each user message in the current record is paired with that preceding
    agent turn for phantom-verification and context.
    """
    entries = []
    line_num = 0

    prev_agent_text       = ""
    prev_agent_tool_calls = []

    try:
        with open(jsonl_path, 'r', encoding='utf-8', errors='replace') as f:
            for line in f:
                line_num += 1
                line = line.strip()
                if not line:
                    continue
                try:
                    record = json.loads(line)
                except json.JSONDecodeError:
                    continue

                messages = record.get("messages", [])
                if not messages:
                    continue

                # Split this record's messages into user vs assistant
                curr_user_msgs  = []
                curr_agent_msgs = []
                curr_tool_calls = get_tool_calls(messages)

                for msg in messages:
                    if not isinstance(msg, dict):
                        continue
                    role = msg.get("role", "")
                    text = extract_text(msg.get("content", ""))
                    if role == "user":
                        curr_user_msgs.append(text)
                    elif role == "assistant":
                        curr_agent_msgs.append(text)

                # ---- Evaluate each user message against the PREVIOUS agent turn ----
                for user_text in curr_user_msgs:
                    if not user_text.strip():
                        continue

                    signal_types = []

                    # FRUSTRATION
                    if match_any(user_text, FRUSTRATION_RE):
                        signal_types.append("FRUSTRATION")

                    # REGRESSION_CONFUSION
                    if match_any(user_text, REGRESSION_RE):
                        signal_types.append("REGRESSION_CONFUSION")

                    # USER_SELF_CORRECTION
                    if match_any(user_text, SELF_CORRECTION_RE):
                        signal_types.append("USER_SELF_CORRECTION")

                    # COST_WASTE
                    if match_any(user_text, COST_RE):
                        signal_types.append("COST_WASTE")

                    # PARTIAL_READ — agent side signals in THIS record's tool calls
                    partial_reads = check_partial_reads(curr_tool_calls)
                    if partial_reads:
                        signal_types.append("PARTIAL_READ")

                    # PHANTOM_VERIFICATION — agent SAID it would read X in prev turn
                    # but prev turn's tool calls did not include a read for X
                    phantom_files = detect_phantom_verifications(
                        prev_agent_text, prev_agent_tool_calls
                    )
                    if phantom_files:
                        signal_types.append("PHANTOM_VERIFICATION")

                    if signal_types or partial_reads or phantom_files:
                        entries.append({
                            "session_id":             session_id,
                            "approx_line":            line_num,
                            "signal_type":            signal_types[0] if signal_types else "PARTIAL_READ",
                            "signal_types":           signal_types,
                            "user_text":              user_text[:500],
                            "preceding_agent_text":   prev_agent_text[:400],
                            "partial_reads":          partial_reads,
                            "phantom_files":          phantom_files,
                        })

                # ---- Agent-only partial reads (no user message in this record) ----
                if not curr_user_msgs:
                    partial_reads = check_partial_reads(curr_tool_calls)
                    if partial_reads:
                        entries.append({
                            "session_id":             session_id,
                            "approx_line":            line_num,
                            "signal_type":            "PARTIAL_READ",
                            "signal_types":           ["PARTIAL_READ"],
                            "user_text":              "",
                            "preceding_agent_text":   prev_agent_text[:400],
                            "partial_reads":          partial_reads,
                            "phantom_files":          [],
                        })

                # ---- Advance the window: update prev_agent_* for next record ----
                if curr_agent_msgs or curr_tool_calls:
                    prev_agent_text       = " ".join(curr_agent_msgs)[:500]
                    prev_agent_tool_calls = curr_tool_calls

    except Exception as e:
        entries.append({
            "session_id":           session_id,
            "approx_line":          line_num,
            "signal_type":          "PROCESSING_ERROR",
            "signal_types":         ["PROCESSING_ERROR"],
            "user_text":            str(e),
            "preceding_agent_text": "",
            "partial_reads":        [],
            "phantom_files":        [],
        })

    return entries

# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

SESSIONS = [
    "038814e5-f1f7-4b10-b55c-b306d0c03fb1",
    "08d45943-555d-4b0c-a9ca-a287684a4182",
    "09f37ec5-d20c-4024-a3b7-21da7e6303bc",
    "1fda4841-796a-45bc-84b6-d4f97dd8a77f",
    "2a957917-359e-407a-b459-ff4736b08625",
    "2d363c48-421c-49e9-b052-29495eb946ff",
    "3cfca5fb-9e66-40ef-abd2-b6110bd55efd",
    "4afcd2af-c9b9-44d5-b04c-1100f89898ab",
    "6434c0d5-edf4-4bcb-be9e-f511ac7e0873",
    "7a6494f5-1f42-48d0-babe-657d996b7881",
    "a3432390-bb72-43da-aaa8-2e213ab5ea48",
    "b7d8ccec-a6a7-47bf-9f62-15cd42e14f9f",
    "eb5002c4-c984-4cf8-9b7b-0e4aa17f2337",
]

def main():
    all_entries = []

    for session_id in SESSIONS:
        path = TRANSCRIPT_DIR / session_id / "transcript.jsonl"
        if not path.exists():
            print(f"[SKIP] {session_id} — file not found", file=sys.stderr)
            continue
        size_mb = path.stat().st_size / 1024 / 1024
        print(f"[PROCESS] {session_id} ({size_mb:.1f}MB)...", file=sys.stderr)
        entries = process_session(session_id, path)
        all_entries.extend(entries)
        print(f"  -> {len(entries)} signals found", file=sys.stderr)

    OUTPUT_FILE.parent.mkdir(parents=True, exist_ok=True)
    with open(OUTPUT_FILE, 'w') as f:
        json.dump(all_entries, f, indent=2)

    print(f"\n[DONE] {len(all_entries)} total signal entries written to {OUTPUT_FILE}",
          file=sys.stderr)

    by_session = {}
    by_signal  = {}
    for e in all_entries:
        sid = e["session_id"]
        by_session.setdefault(sid, 0)
        by_session[sid] += 1
        for st in e["signal_types"]:
            by_signal.setdefault(st, 0)
            by_signal[st] += 1

    print("\n=== BY SESSION ===", file=sys.stderr)
    for sid, count in sorted(by_session.items(), key=lambda x: x[1], reverse=True):
        print(f"  {sid[:8]}: {count}", file=sys.stderr)

    print("\n=== BY SIGNAL TYPE ===", file=sys.stderr)
    for st, count in sorted(by_signal.items(), key=lambda x: x[1], reverse=True):
        print(f"  {st}: {count}", file=sys.stderr)

if __name__ == "__main__":
    main()
