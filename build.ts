import { watch, existsSync } from "fs";
import { cp, rm, copyFile, mkdir } from "fs/promises";
import { exec } from "child_process";
import { promisify } from "util";

const execAsync = promisify(exec);
const isWatch = process.argv.includes("--watch");

const PYODIDE_VERSION = "0.24.1";
const PYODIDE_URL = `https://github.com/pyodide/pyodide/releases/download/${PYODIDE_VERSION}/pyodide-${PYODIDE_VERSION}.tar.bz2`;

async function ensurePyodide(): Promise<void> {
  if (existsSync("./public/pyodide/pyodide.js")) {
    console.log("✅ Pyodide found");
    return;
  }

  console.error(`❌ Pyodide not found. Run: mise run setup-pyodide`);
  console.error(`   Or manually download from: ${PYODIDE_URL}`);
  process.exit(1);
}

async function build(): Promise<void> {
  await rm("./dist", { recursive: true, force: true });

  await Bun.build({
    entrypoints: ["./src/background.ts"],
    outdir: "./dist",
    target: "browser",
    format: "esm",
  });

  await Bun.build({
    entrypoints: ["./src/content.ts"],
    outdir: "./dist",
    target: "browser",
    format: "iife",
  });

  await Bun.build({
    entrypoints: ["./src/options.ts"],
    outdir: "./dist",
    target: "browser",
    format: "iife",
  });

  await Bun.build({
    entrypoints: ["./src/offscreen.ts"],
    outdir: "./dist",
    target: "browser",
    format: "iife",
  });

  await Bun.build({
    entrypoints: ["./src/popup.ts"],
    outdir: "./dist",
    target: "browser",
    format: "iife",
  });

  await cp("./public", "./dist", { recursive: true });
  await copyFile("./src/options.html", "./dist/options.html");
  await copyFile("./src/offscreen.html", "./dist/offscreen.html");
  await copyFile("./src/popup.html", "./dist/popup.html");

  console.log("✅ Build complete → ./dist");
}

await ensurePyodide();
await build();

if (isWatch) {
  console.log("👀 Watching for changes...");
  watch("./src", { recursive: true }, async () => {
    console.log("🔄 Rebuilding...");
    await build();
  });
}
