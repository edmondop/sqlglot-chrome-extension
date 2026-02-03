import { existsSync } from "fs";
import { mkdir } from "fs/promises";
import { exec } from "child_process";
import { promisify } from "util";

const execAsync = promisify(exec);

const PYODIDE_VERSION = "0.24.1";
const PYODIDE_URL = `https://github.com/pyodide/pyodide/releases/download/${PYODIDE_VERSION}/pyodide-${PYODIDE_VERSION}.tar.bz2`;

async function setupPyodide(): Promise<void> {
  if (existsSync("./public/pyodide/pyodide.js")) {
    console.log("✅ Pyodide already exists");
    return;
  }

  console.log(`📦 Downloading Pyodide ${PYODIDE_VERSION}...`);
  console.log(`   This may take a few minutes (~223MB download)`);

  await mkdir("./public/pyodide", { recursive: true });

  try {
    await execAsync(
      `curl -L ${PYODIDE_URL} -o ./public/pyodide/pyodide.tar.bz2 && ` +
      `cd ./public/pyodide && tar -xjf pyodide.tar.bz2 && ` +
      `mv pyodide/* . && rmdir pyodide && rm pyodide.tar.bz2`,
      { maxBuffer: 1024 * 1024 * 10 }
    );

    console.log("✅ Pyodide downloaded and extracted");
  } catch (error) {
    console.error("❌ Failed to download Pyodide");
    console.error(`   Please download manually from: ${PYODIDE_URL}`);
    console.error(`   Extract to: ./public/pyodide/`);
    throw error;
  }
}

await setupPyodide();
