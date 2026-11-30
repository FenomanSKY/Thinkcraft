// [Diubah oleh Claude - 2026-11-30] Proves the packaged app makes no internet connections (claim in SECURITY.md).
// Starts Thinkcraft/Thinkcraft.exe with a fresh profile, compiles and runs an example, opens the Assistant tab, and
// records every TCP connection owned by the app's processes (Thinkcraft.exe, arduino-cli, avr-gcc, ...).
// Fails if any remote address is not loopback. Windows only. Usage: node apps/desktop/test/network.e2e.mjs [exe]
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { _electron as electron } from "playwright-core";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const exe = path.resolve(process.argv[2] ?? path.join(root, "Thinkcraft", "Thinkcraft.exe"));
const exeDir = path.dirname(exe);
await mkdir(path.join(root, "tmp", "orca"), { recursive: true });
const scratch = await mkdtemp(path.join(root, "tmp", "orca", "network-e2e-"));
const profile = path.join(scratch, "profile");
const sampler = path.join(scratch, "sample.ps1");
// Processes started from the app folder or with the test profile on their command line (arduino-cli, compiler).
await writeFile(sampler, `
$exeDir = '${exeDir.replace(/'/g, "''")}\\*'
$mark = '*${path.basename(scratch)}*'
$procs = @(Get-CimInstance Win32_Process | Where-Object { ($_.ExecutablePath -like $exeDir -or $_.ExecutablePath -like $mark -or $_.CommandLine -like $mark) -and $_.CommandLine -notlike '*sample.ps1*' })
$ids = @($procs | ForEach-Object { $_.ProcessId })
Get-NetTCPConnection -ErrorAction SilentlyContinue | Where-Object { $ids -contains $_.OwningProcess } | ForEach-Object {
  $name = ($procs | Where-Object ProcessId -eq $_.OwningProcess | Select-Object -First 1).Name
  "CONN|$name|$($_.State)|$($_.LocalAddress)|$($_.RemoteAddress)|$($_.RemotePort)"
}
$procs | ForEach-Object { "PROC|" + $_.Name }
`);

const connections = new Set();
const processes = new Set();
const sample = () => new Promise((resolve) => {
  execFile("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", sampler], { encoding: "utf8", windowsHide: true }, (_err, stdout) => {
    for (const line of (stdout ?? "").split(/\r?\n/)) {
      if (line.startsWith("CONN|")) connections.add(line.slice(5));
      else if (line.startsWith("PROC|")) processes.add(line.slice(5));
    }
    resolve();
  });
});

const app = await electron.launch({
  executablePath: exe,
  args: ["--api-port=5298"],
  env: { ...process.env, RAKIT_DESKTOP_USER_DATA: profile, RAKIT_DESKTOP_NO_DIALOG: "1" },
});
let sampling = true;
const sampling$ = (async () => {
  while (sampling) {
    await sample();
    await new Promise((r) => setTimeout(r, 1000));
  }
})();
try {
  const page = await app.firstWindow();
  await page.waitForURL((u) => u.protocol === "http:", { timeout: 180_000 });
  await page.getByRole("button", { name: /Sortir Tomat/ }).first().click({ timeout: 60_000 });
  await page.getByRole("tab", { name: "World", exact: true }).click();
  await page.getByRole("button", { name: /^Run/ }).first().click();
  // The first launch compiles the Arduino core (a few minutes on a slow disk).
  await page.waitForFunction(() => /Running/.test(document.querySelector("header")?.textContent ?? ""), null, { timeout: 300_000 });
  await page.waitForTimeout(20_000);
  await page.getByRole("tab", { name: /Assistant/i }).first().click().catch(() => undefined);
  await page.waitForTimeout(5_000);
} finally {
  sampling = false;
  await sampling$;
  await sample();
  await app.close();
}

const isLoopbackOrUnset = (addr) => /^(127\.|::1$|0\.0\.0\.0$|::$)/.test(addr);
const external = [...connections].filter((c) => !isLoopbackOrUnset(c.split("|")[3]));
console.log("processes seen:", [...processes].sort().join(", "));
console.log("TCP connections seen:", connections.size);
if (!processes.has("arduino-cli.exe")) {
  console.error("network.e2e FAILED: arduino-cli was never seen, so the compile step was not measured");
  process.exitCode = 1;
} else if (external.length) {
  console.error("network.e2e FAILED: connections to non-loopback addresses:\n" + external.join("\n"));
  process.exitCode = 1;
} else {
  console.log("network.e2e passed: every connection was to 127.0.0.1");
}
