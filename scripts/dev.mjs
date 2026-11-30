// Starts the local server (127.0.0.1:5174) and the web app (127.0.0.1:5173) together.
// `npm run dev --workspaces` runs workspaces one after another, so the never-ending server would block the web app.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const jobs = [
  ["server", "@rakit/server"],
  ["web", "@rakit/web"],
].map(([name, ws]) => {
  const child = spawn(`npm run dev -w ${ws}`, { cwd: root, shell: true, stdio: ["ignore", "pipe", "pipe"] });
  const tag = (chunk) => String(chunk).split(/\r?\n/).filter(Boolean).map((l) => `[${name}] ${l}`).join("\n") + "\n";
  child.stdout.on("data", (c) => process.stdout.write(tag(c)));
  child.stderr.on("data", (c) => process.stderr.write(tag(c)));
  child.on("exit", (code) => {
    console.log(`[${name}] stopped (${code ?? "signal"})`);
    stopAll();
  });
  return child;
});

let stopping = false;
function stopAll() {
  if (stopping) return;
  stopping = true;
  for (const c of jobs) {
    if (c.exitCode !== null || !c.pid) continue;
    // npm runs through a shell on Windows: kill the whole process tree.
    if (process.platform === "win32") spawn("taskkill", ["/PID", String(c.pid), "/T", "/F"], { stdio: "ignore" });
    else c.kill("SIGTERM");
  }
  setTimeout(() => process.exit(0), 500);
}
process.on("SIGINT", stopAll);
process.on("SIGTERM", stopAll);
