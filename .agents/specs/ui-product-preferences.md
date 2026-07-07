# RESONANCE UI Product Preferences

This document is reference-only. It does not override engineering tasks.

---

## Visual Direction

Preferred direction:
- premium command-platform visual design;
- three-zone layout: left sidebar, center workspace, right telemetry panel;
- dark mode;
- cyberpunk/luxury palette;
- gold Orbitron/JetBrains Mono Codex v2 visual system;
- animated neural-grid background;
- ambient glow blobs;
- mobile bottom navigation;
- keyboard shortcuts;
- recent sessions popover;
- system health status bar;
- first-run onboarding.

---

## User Experience Preferences

User should be able to:
- select analysis type clearly;
- upload text files;
- upload images;
- compare Standard AI First-Pass vs Deep Analysis/Validated Analysis;
- see circular quality gauge;
- see real-time metrics;
- access proof modal showing runId, hashes, and validation results;
- reproduce execution where supported;
- complete mandatory structured review after completion/hardlock;
- provide bug reports, content/system feedback, and feature requests;
- see sanitized hardlock reasons;
- override auto-detected input content type to Factual or Interpretive.

---

## Public/Internal Separation

Non-admin users must not see:
- raw phase output during synthesis;
- protocol schemas;
- validators;
- phase descriptions;
- audit logs;
- retry logic;
- internal phase names;
- pipeline architecture.

During synthesis/finalizing:
- non-admin users see controlled synthesis placeholder;
- raw phase output is null for non-admin users.

Public certification documents use generic Step N labels.

InsightFeed uses generic progress descriptions without methodology details.

---

## Output Presentation

Baseline panel:
- labeled `Standard AI First-Pass`;
- includes `BASELINE` badge;
- explanatory subtitle.

Protocol panel:
- labeled `Deep Analysis` during runs;
- labeled `Validated Analysis` when complete.

Completed analysis:
- shows `Final analysis ready` banner;
- synthesized result is visually promoted as hero output.

Time estimates:
- shown during analysis;
- example: `~3–8 minutes`;
- stage labels such as Analyzing, Validating;
- long-wait reassurance after 3 minutes.

---

## Device and Admin Telemetry

Capture device information at session creation:
- browser;
- OS;
- screen size;
- device type.

Visible in admin session details.
