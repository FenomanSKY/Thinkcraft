// Test-only stand-in for an agent CLI (provider "mock", needs RAKIT_ASSISTANT_MOCK=1).
// It drives the real Rakit MCP server over stdio exactly like Claude Code / Codex would.
// argv[2] = JSON McpLaunch; stdin = the prompt. Prints the final reply on stdout.
// [Diubah oleh Codex - 2026-11-29] Balasan uji untuk Markdown dan Stop.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const mcp = JSON.parse(process.argv[2] ?? "{}") as { command: string; args: string[]; env: Record<string, string> };
let prompt = "";
for await (const chunk of process.stdin) prompt += chunk;
const request = prompt.split("User request:").at(-1)!.trim().toLowerCase();

if (request === "wait for stop") await new Promise((resolve) => setTimeout(resolve, 60_000));

const client = new Client({ name: "rakit-mock-agent", version: "0.0.1" });
await client.connect(new StdioClientTransport({ command: mcp.command, args: mcp.args, env: { ...process.env, ...mcp.env } as Record<string, string> }));
const textOf = (r: unknown) => ((r as { content: { text: string }[] }).content[0]?.text ?? "");

const ctx = JSON.parse(textOf(await client.callTool({ name: "get_project", arguments: {} }))) as { sketch?: string; parts?: { id: string }[] };
const said: string[] = [`I read ${ctx.parts?.length ?? 0} parts.`];
if (request === "summarize the project") {
  said[0] += "\n\n1. **Project context** is available.\n2. The sketch is `sketch.ino`.";
}

if (request.includes("led")) {
  const sketch = (ctx.sketch ?? "void setup() {}\nvoid loop() {}\n").replace(
    "void setup() {",
    "const uint8_t PIN_LED_AI = 13;\n\nvoid setup() {\n  pinMode(PIN_LED_AI, OUTPUT);",
  );
  const check = textOf(await client.callTool({ name: "check_sketch", arguments: { sketch } }));
  said.push(`Sketch check: ${check.split("\n")[0]}`);
  await client.callTool({ name: "propose_sketch", arguments: { summary: "Set up a status LED on D13", sketch } });
  await client.callTool({
    name: "propose_circuit",
    arguments: {
      summary: "Add a status LED on D13",
      ops: [
        { op: "addPart", kind: "led", id: "led_ai" },
        { op: "connect", part: "led_ai", pin: "anode", board: "D13" },
        { op: "connect", part: "led_ai", pin: "cathode", board: "GND" },
      ],
    },
  });
}
if (request.includes("arm")) {
  await client.callTool({
    name: "propose_world",
    arguments: {
      summary: "Make the diverter arm blue and smoother",
      ops: [
        { op: "updateObject", id: "diverter_arm", patch: { color: "#4a7bd0", physics: { friction: 0.1 } } },
        { op: "addBinding", partId: "stopper1", objectId: "diverter_arm", mapping: "energized:glow", params: { on: 1.2 } },
      ],
    },
  });
}
if (request.includes("invalid")) {
  const r = await client.callTool({ name: "propose_circuit", arguments: { summary: "bad", ops: [{ op: "connect", part: "x", pin: "y", board: "D99" }] } });
  said.push(`Invalid proposal answered: ${textOf(r).slice(0, 60)}`);
}
await client.close();
console.log(said.join(" "));
