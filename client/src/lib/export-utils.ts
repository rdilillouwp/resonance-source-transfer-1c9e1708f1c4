import { PHASE_INFO } from "@shared/constants";

const ASCII_REPLACE: Array<[RegExp, string]> = [
  [/\u2014|\u2013/g, "-"],
  [/\u2018|\u2019|\u0060/g, "'"],
  [/\u201C|\u201D/g, '"'],
  [/\u2022|\u2023|\u25E6|\u2043/g, "-"],
  [/[\u2500-\u257F]/g, "-"],
  [/[\u2550-\u256C]/g, "="],
  [/\u00A0/g, " "],
];

export function toAsciiSafe(text: string): string {
  let out = text;
  for (const [pattern, replacement] of ASCII_REPLACE) {
    out = out.replace(pattern, replacement);
  }
  out = out.replace(/[^\x00-\x7F]/g, (ch) => {
    const code = ch.codePointAt(0) ?? 0;
    if (code > 0xFFFF) return `[U+${code.toString(16).toUpperCase().padStart(6, "0")}]`;
    return `[U+${code.toString(16).toUpperCase().padStart(4, "0")}]`;
  });
  return out;
}

export function phaseStateToExportLabel(state: string, retries: number): string {
  if (state === "complete") return retries > 0 ? "PASS (retried)" : "PASS";
  if (state === "hardlock" || state === "failed" || state === "timed_out") return "FAIL";
  if (state === "skipped") return "SKIPPED";
  return "INCOMPLETE";
}

export function buildProtocolOutputSections(rawOutput: string): string[] {
  const lines: string[] = [];
  type LabelEntry = { pattern: RegExp; label: string; skip?: boolean };
  const PUBLIC_SECTION_LABELS: LabelEntry[] = [
    { pattern: /^decision\s*$/i, label: "ANSWER" },
    { pattern: /^why this is the right call\s*$/i, label: "WHY" },
    { pattern: /^main risk\s*$/i, label: "MAIN RISK" },
    { pattern: /^what would change the answer\s*$/i, label: "WHAT WOULD CHANGE THE ANSWER" },
    { pattern: /^what to do next\s*$/i, label: "WHAT TO DO NEXT" },
    { pattern: /^trust line\s*$/i, label: "CONFIDENCE" },
    { pattern: /^decision signal\s*$/i, label: "CONFIDENCE" },
    { pattern: /^status strip\s*$/i, label: "", skip: true },
  ];

  const blocks = rawOutput.split(/\n{2,}/);
  let hasLabeled = false;
  for (const block of blocks) {
    const trimmed = block.trim();
    if (!trimmed) continue;
    const blockLines = trimmed.split("\n");
    const heading = blockLines[0]?.trim() ?? "";
    const content = blockLines.slice(1).join("\n").trim();
    if (!content) {
      lines.push(toAsciiSafe(trimmed));
      continue;
    }
    let matched = false;
    for (const entry of PUBLIC_SECTION_LABELS) {
      if (entry.pattern.test(heading)) {
        if (!entry.skip) {
          lines.push(`[${entry.label}]`);
          lines.push(toAsciiSafe(content));
          lines.push("");
          hasLabeled = true;
        }
        matched = true;
        break;
      }
    }
    if (!matched) {
      if (heading && content) {
        lines.push(`[${toAsciiSafe(heading).toUpperCase()}]`);
        lines.push(toAsciiSafe(content));
        lines.push("");
        hasLabeled = true;
      } else {
        lines.push(toAsciiSafe(trimmed));
      }
    }
  }

  if (!hasLabeled && lines.length > 0) {
    return [
      "[OUTPUT]",
      toAsciiSafe(rawOutput),
      "",
    ];
  }
  return lines;
}

export function buildExportTraceLines(
  phaseTimeline: Array<{ phaseNumber: number | string; state: string; retries: number }>,
  status: string
): string[] {
  if (phaseTimeline.length > 0) {
    return phaseTimeline.map((p, idx) => {
      const stepNumber = idx + 1;
      const info = (PHASE_INFO as Record<string, { name: string; desc: string }>)[String(p.phaseNumber)];
      const phaseName = toAsciiSafe(info?.name || `Phase ${p.phaseNumber}`);
      const stateLabel = phaseStateToExportLabel(p.state, p.retries);
      return `  ${String(stepNumber).padStart(3, " ")}  ${phaseName.padEnd(30)}  ${stateLabel}`;
    });
  }
  const isComplete = status === "completed";
  const phaseKeys = Object.keys(PHASE_INFO);
  if (phaseKeys.length > 0) {
    return phaseKeys.map((key) => {
      const info = (PHASE_INFO as Record<string, { name: string; desc: string }>)[key];
      const phaseName = toAsciiSafe(info?.name || `Phase ${key}`);
      const stateLabel = isComplete ? "PASS" : "INCOMPLETE";
      return `  ${key.padStart(3, " ")}  ${phaseName.padEnd(30)}  ${stateLabel}`;
    });
  }
  return [`  [Phase timeline not available for this session]`];
}

export function triggerTextDownload(content: string, filename: string): void {
  const blob = new Blob([content], { type: "application/octet-stream" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
