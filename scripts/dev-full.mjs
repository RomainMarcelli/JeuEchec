import { spawn } from "node:child_process";

const children = [];

function run(command, args) {
  const child = spawn(command, args, {
    stdio: "inherit",
    shell: true
  });
  children.push(child);
  return child;
}

const realtime = run("npm", ["run", "realtime:dev"]);
const app = run("npm", ["run", "dev"]);

function shutdown() {
  for (const child of children) {
    if (!child.killed) {
      child.kill();
    }
  }
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

app.on("exit", (code) => {
  shutdown();
  process.exit(code ?? 0);
});

realtime.on("exit", (code) => {
  if ((code ?? 0) !== 0) {
    console.error(`[Realtime] exited with code ${code}`);
  }
});
