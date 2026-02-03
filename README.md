# SQLGlot Chrome Extension

**SQLGlot in the browser for people who work with SQL in the browser.**

Instantly convert SQL between 20+ dialects including Presto, Spark, Trino, MySQL, PostgreSQL, BigQuery, Snowflake, and more. Powered by [sqlglot](https://github.com/tobymao/sqlglot) via Python WebAssembly ([Pyodide](https://pyodide.org/)).

[![CI](https://github.com/edmondop/sqlglot-chrome-extension/workflows/CI/badge.svg)](https://github.com/edmondop/sqlglot-chrome-extension/actions)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

![SQLGlot Demo](public/demo.gif)

## How It Works

This extension runs **Python in your browser** using:

- **[Pyodide](https://pyodide.org/)** - Python + scientific stack compiled to WebAssembly
- **[sqlglot](https://github.com/tobymao/sqlglot)** - Industry-standard SQL parser & transpiler
- **Chrome Extension APIs** - Seamless integration with your workflow

All processing happens **client-side**. Your SQL never leaves your machine.

```
Browser
  ↓
Extension (Manifest V3)
  ├─ Offscreen Document
  │   └─ Pyodide (Python WASM)
  │       └─ sqlglot
  ├─ Service Worker (coordination)
  └─ Content Script (UI notifications)
```

**Performance:**
- First run: Pyodide loads (~8MB, cached by browser)
- Subsequent runs: Near-instant transpilation
- Low memory footprint

**Privacy:**
- ✅ All SQL processing happens client-side
- ✅ No SQL data sent to servers
- ✅ Works offline after initial setup
- ✅ Open source

## Features

- **In-Place Text Replacement**: Select SQL text on any webpage, right-click to convert and replace instantly
- **Keyboard Shortcuts**: `Alt+Shift+S` (Presto to Spark), `Alt+Shift+P` (Spark to Presto)
- **SQL Formatting**: Automatically pretty-prints converted SQL
- **CodeMirror Support**: Works with CodeMirror 5 and 6 editors (Querybook, Jupyter, etc.)
- **Offline**: Works offline after initial setup
- **Private**: All SQL processing happens in your browser
- **20+ SQL Dialects**: Presto, Spark, Trino, BigQuery, Snowflake, PostgreSQL, MySQL, and [more](https://github.com/tobymao/sqlglot#supported-dialects)

## Quick Start

### Install from Source

1. Clone & build:
   ```bash
   git clone https://github.com/edmondop/sqlglot-chrome-extension.git
   cd sqlglot-chrome-extension
   mise install && mise run install && mise run build
   ```

2. Load in Chrome:
   - Open `chrome://extensions/`
   - Enable "Developer mode" (toggle in top-right)
   - Click "Load unpacked"
   - Select the `./dist` folder

### Chrome Web Store

_Coming soon_

### First Use

**Out of the box**, the extension works on:
- Domain: `https://pastebin.com/*`
- Dialects: `presto` ↔ `spark`

**To customize**:

1. Right-click extension icon → Options
2. Add domains where you want it to work (one per line):
   ```
   https://your-sql-editor.com/*
   http://localhost:3000/*
   https://pastebin.com/*
   ```
3. Add dialects you use (one per line, minimum 2):
   ```
   presto
   spark
   trino
   bigquery
   ```
4. Save and reload extension

## Example

**Before (Presto):**
```sql
SELECT APPROX_DISTINCT(user_id) as unique_users
FROM events
WHERE date >= DATE '2024-01-01'
```

**After (Spark):**
```sql
SELECT APPROX_COUNT_DISTINCT(user_id) AS unique_users
FROM events
WHERE date >= CAST('2024-01-01' AS DATE)
```

**Supports 20+ dialects** - See [sqlglot documentation](https://github.com/tobymao/sqlglot#supported-dialects) for the complete list.

## Usage

### Context Menu

1. Select SQL text on any configured website
2. Right-click → SQLGlot → Convert → To [dialect] → From [dialect]
3. Selected text is replaced with converted SQL (formatted)
4. Toast notification confirms replacement

### Keyboard Shortcuts

- `Alt+Shift+S` - Convert to Spark SQL (from Presto)
- `Alt+Shift+P` - Convert to Presto SQL (from Spark)

Customize shortcuts in `chrome://extensions/shortcuts`

## Development

### Setup

```bash
# Install dependencies
mise install
mise run install

# Run tests
mise run test               # Unit tests
mise run test-integration   # Integration tests (Docker)

# Build extension
mise run build

# Watch mode (rebuild on changes)
mise run watch

# Type check
mise run lint
```

### Project Structure

```
sqlglot-chrome-extension/
├── src/
│   ├── background.ts      # Service worker
│   ├── offscreen.ts       # Pyodide + sqlglot
│   ├── content.ts         # Content script
│   ├── popup.ts/html      # Popup UI
│   ├── options.ts/html    # Options page
│   └── lib/
│       ├── config.ts      # Config management
│       └── *.test.ts      # Unit tests
├── tests/integration/     # Integration tests
├── public/
│   └── manifest.json      # Extension manifest
└── .github/workflows/     # CI/CD
```

### Contributing

Contributions are welcome! See [CONTRIBUTING.md](CONTRIBUTING.md) for:
- Development guidelines
- Testing requirements
- Pull request process
- Feature ideas (SQL formatting, validation, optimization, etc.)

## Troubleshooting

### Extension doesn't appear in context menu

- Check that the current page matches one of your configured domains
- Reload the extension in `chrome://extensions/`
- Check browser console for errors

### Transpilation is slow on first use

- First transpilation loads Pyodide (~8MB). This is a one-time download.
- Subsequent transpilations are instant.
- Check your network connection for initial load.

### "Unsupported dialect" error

- Verify the dialect name matches [sqlglot's supported dialects](https://github.com/tobymao/sqlglot#supported-dialects)
- Use exact dialect names (e.g., `postgres` not `postgresql`)

### Extension not working on certain sites

- Add the site's URL pattern to Options page
- Reload both the extension and the webpage
- Check that the site allows extensions to run

## Potential Future Features

The extension currently focuses on SQL transpilation, but sqlglot can do much more! Contributions welcome for:

- **Popup Conversion Interface**: Click extension icon for copy/paste workflow with any dialect combination
- **SQL Formatting**: Prettify and format queries
- **SQL Validation**: Check syntax errors before execution
- **Query Optimization**: Suggest performance improvements
- **SQL Parsing**: View AST representation
- **SQL Diff**: Compare queries across dialects

## License

MIT License - see [LICENSE](LICENSE) for details

## Acknowledgments

- [sqlglot](https://github.com/tobymao/sqlglot) - The amazing SQL transpiler by [@tobymao](https://github.com/tobymao)
- [Pyodide](https://pyodide.org/) - Python in the browser via WebAssembly
- [Bun](https://bun.sh/) - Fast JavaScript runtime and toolkit

## Support

- **Bug reports**: [Open an issue](https://github.com/edmondop/sqlglot-chrome-extension/issues)
- **Feature requests**: [Open an issue](https://github.com/edmondop/sqlglot-chrome-extension/issues)
- **Questions**: [Start a discussion](https://github.com/edmondop/sqlglot-chrome-extension/discussions)
