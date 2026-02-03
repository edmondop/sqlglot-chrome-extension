import { describe, test, expect, beforeEach, mock } from "bun:test";
import { transpileSQL, resetPyodideForTesting, type TranspileResult } from "./transpiler";

describe("transpiler", () => {
  beforeEach(() => {
    resetPyodideForTesting();

    (globalThis as any).fetch = mock(async (url: string) => ({
      text: async () => "// Mock Pyodide script\nself.loadPyodide = function() { return Promise.resolve(); }",
    }));

    (globalThis as any).URL = {
      createObjectURL: mock(() => "blob:mock"),
      revokeObjectURL: mock(() => {}),
    };

    (globalThis as any).Blob = mock((content: any[], options: any) => ({}));

    (globalThis as any).self = {
      loadPyodide: mock(async () => ({
        loadPackage: mock(async () => {}),
        runPythonAsync: mock(async (code: string) => {
          if (code.includes('await micropip.install')) {
            return undefined;
          }

          if (code.includes('SELECT * FROM users')) {
            return 'SELECT\n  *\nFROM users';
          }

          if (code.includes('INVALID SQL')) {
            return 'ERROR: Failed to parse SQL';
          }

          return 'SELECT *';
        }),
      })),
    };
  });

  test("transpileSQL returns success with formatted SQL", async () => {
    const result: TranspileResult = await transpileSQL(
      "SELECT * FROM users",
      "presto",
      "spark"
    );

    expect(result.success).toBe(true);
    expect(result.result).toBe('SELECT\n  *\nFROM users');
    expect(result.error).toBeUndefined();
  });

  test("transpileSQL returns error when transpilation fails", async () => {
    const result: TranspileResult = await transpileSQL(
      "INVALID SQL",
      "presto",
      "spark"
    );

    expect(result.success).toBe(false);
    expect(result.error).toBe('ERROR: Failed to parse SQL');
    expect(result.result).toBeUndefined();
  });

  test("transpileSQL accepts any dialect strings", async () => {
    const result: TranspileResult = await transpileSQL(
      "SELECT * FROM users",
      "mysql",
      "postgres"
    );

    expect(result.success).toBe(true);
  });

  test("transpileSQL handles exceptions gracefully", async () => {
    (globalThis as any).self.loadPyodide = mock(async () => {
      throw new Error("Network error");
    });

    const result: TranspileResult = await transpileSQL(
      "SELECT * FROM users",
      "presto",
      "spark"
    );

    expect(result.success).toBe(false);
    expect(result.error).toContain("Network error");
  });
});
