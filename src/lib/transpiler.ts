export interface TranspileResult {
  success: boolean;
  result?: string;
  error?: string;
}

let pyodide: any = null;

export function resetPyodideForTesting(): void {
  pyodide = null;
}

export async function initPyodide(): Promise<void> {
  if (pyodide) return;

  console.log("⏳ Loading Pyodide...");

  if (typeof importScripts === 'function') {
    importScripts("https://cdn.jsdelivr.net/pyodide/v0.24.1/full/pyodide.js");
  }

  pyodide = await (self as any).loadPyodide();

  await pyodide.loadPackage("micropip");
  await pyodide.runPythonAsync(`
    import micropip
    await micropip.install('sqlglot==20.11.0')
  `);

  console.log("✅ Pyodide + sqlglot ready!");
}

export async function transpileSQL(
  sql: string,
  sourceDialect: string,
  targetDialect: string
): Promise<TranspileResult> {
  try {
    await initPyodide();

    const result = await pyodide.runPythonAsync(`
import sqlglot

sql = ${JSON.stringify(sql)}
source = ${JSON.stringify(sourceDialect)}
target = ${JSON.stringify(targetDialect)}

try:
    result = sqlglot.transpile(sql, read=source, write=target, pretty=True)
    output = result[0] if result else sql
except Exception as e:
    output = f"ERROR: {str(e)}"

output
    `);

    if (result.startsWith("ERROR:")) {
      return { success: false, error: result };
    }

    return { success: true, result };
  } catch (err) {
    return { success: false, error: String(err) };
  }
}
