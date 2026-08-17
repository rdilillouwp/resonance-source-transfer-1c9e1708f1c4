#!/usr/bin/env node
import { spawn } from "child_process";
import { mkdir, writeFile } from "fs/promises";
import path from "path";

const outDir = path.resolve(process.cwd(), ".local", "release-gates");
await mkdir(outDir, { recursive: true });
const gates = [
  ["typecheck", ["run", "check"]],
  ["build", ["run", "build"]],
  ["unit", ["run", "test:unit"]],
  ["contracts", ["run", "test:contracts"]],
  ["integration", ["run", "test:integration"]],
];
const ledger = [];
for (const [name, args] of gates) {
  const startedAt = new Date().toISOString();
  const chunks = [];
  const code = await new Promise(resolve => {
    const child = spawn("npm", args, { stdio: ["ignore", "pipe", "pipe"], env: process.env });
    child.stdout.on("data", chunk => { process.stdout.write(chunk); chunks.push(Buffer.from(chunk)); });
    child.stderr.on("data", chunk => { process.stderr.write(chunk); chunks.push(Buffer.from(chunk)); });
    child.on("exit", value => resolve(value ?? 1));
  });
  const output = Buffer.concat(chunks).toString("utf8");
  await writeFile(path.join(outDir, `${name}.log`), output, "utf8");
  ledger.push({ gate: name, status: code === 0 ? "CURRENTLY_PASSING" : "CURRENTLY_FAILING", exitCode: code, startedAt, finishedAt: new Date().toISOString(), log: `${name}.log` });
}
await writeFile(path.join(outDir, "failure-ledger.json"), `${JSON.stringify(ledger, null, 2)}\n`, "utf8");
await writeFile(path.join(outDir, "failure-ledger.csv"), `gate,status,exitCode,startedAt,finishedAt,log\n${ledger.map(r => [r.gate,r.status,r.exitCode,r.startedAt,r.finishedAt,r.log].map(v => JSON.stringify(v)).join(",")).join("\n")}\n`, "utf8");
process.exit(ledger.some(row => row.exitCode !== 0) ? 1 : 0);
