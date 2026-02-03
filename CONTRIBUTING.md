# Contributing to SQL Transpiler Extension

Thank you for your interest in contributing! This document provides guidelines for contributing to the project.

## Development Setup

### Prerequisites

- [Bun](https://bun.sh) 1.1.38 or compatible version
- [mise](https://mise.jdx.dev/) (optional, for automated tooling)
- [Docker](https://www.docker.com/) (required for integration tests)
- Chrome or Chromium-based browser for manual testing

### Setup (with mise)

```bash
# Clone the repository
git clone https://github.com/edmondop/sqlglot-chrome-extension.git
cd sqlglot-chrome-extension

# Install Bun via mise
mise install

# Install dependencies
mise run install

# Run unit tests
mise run test

# Run integration tests (Docker)
mise run test-integration

# Build the extension
mise run build

# Watch mode for development
mise run watch
```

### Setup (without mise)

If you don't use [mise](https://mise.jdx.dev/), you can use Bun directly:

```bash
# Clone the repository
git clone https://github.com/edmondop/sqlglot-chrome-extension.git
cd sqlglot-chrome-extension

# Install dependencies
bun install

# Download Pyodide (~223MB, required for build)
bun run setup-pyodide.ts

# Build the extension
bun run build

# Run unit tests
bun test src/

# Run integration tests (Docker)
docker build -f Dockerfile.test -t sqlglot-extension-test . && docker run --rm sqlglot-extension-test

# Type check
bun run lint
```

### Running Integration Tests

Integration tests run in Docker to avoid opening browser windows during development:

```bash
# Runs all 5 integration tests in Docker
mise run test-integration
```

Tests verify:
- Extension loads in Chromium with xvfx (virtual display)
- Pyodide initializes successfully
- SQL transpilation works end-to-end
- Configuration persists correctly
- UI components render properly

**First run**: Downloads Playwright Docker image (~730MB). Subsequent runs reuse cached image.

**Requirements**: Docker must be installed and running.

**For routine development**: Automated tests are sufficient. Manual testing is optional.

### Manual Testing (Optional)

**When needed:**
- Before Chrome Web Store submission
- After changing keyboard shortcuts, context menus, or text replacement logic
- Testing real-world websites (not localhost)

**Quick setup:**
1. Build extension: `mise run build`
2. Open `chrome://extensions/` in Chrome
3. Enable "Developer mode" (toggle in top-right)
4. Click "Load unpacked" → Select `./dist` folder

**Test checklist:**
- ✅ Keyboard shortcuts work (`Alt+Shift+S`, `Alt+Shift+P`)
- ✅ Context menu appears on configured domains
- ✅ Text replacement works in place (not just clipboard)
- ✅ Toast notifications display correctly
- ✅ Options page saves configuration

## Development Workflow

### Test-Driven Development

This project follows TDD principles:

1. Write a failing test first
2. Write minimal code to make it pass
3. Refactor if needed
4. All production code must have corresponding tests

```bash
# Run tests in watch mode
mise run test-watch

# Run specific test file
mise exec -- bun test src/lib/config.test.ts
```

### Type Checking

```bash
# Run TypeScript type checker
mise run lint
```

### Code Style

- Use TypeScript for all code
- Follow the existing code style
- Maximum 6 functions per module
- Maximum 6 methods per class
- Use type hints for all function parameters and returns
- Prefer keyword-only arguments for functions with 3+ parameters

## Making Changes

### Adding New SQL Dialects

The extension uses [sqlglot](https://github.com/tobymao/sqlglot) which supports many SQL dialects out of the box. Users can configure supported dialects in the extension options page.

### Adding New Features

The extension currently focuses on dialect transpilation, but sqlglot can do much more! We welcome contributions to add:

**High-priority features:**
- SQL formatting/prettification
- SQL syntax validation
- Query optimization suggestions
- AST visualization
- SQL diff between dialects

**Process:**
1. Create an issue describing the feature
2. Write tests for the new feature (TDD!)
3. Implement the feature
4. Update documentation (README.md)
5. Submit a pull request

**Example feature ideas:**
- Add "Format SQL" context menu option using `sqlglot.pretty()`
- Add "Validate SQL" that checks syntax errors
- Add "Optimize Query" that suggests improvements
- Add popup showing query complexity metrics

### Bug Fixes

1. Create a test that reproduces the bug
2. Fix the bug
3. Verify the test passes
4. Submit a pull request

## Pull Request Process

1. **Fork the repository** and create a branch from `main`

2. **Make your changes** following the guidelines above

3. **Run all checks** before submitting:
   ```bash
   mise run test      # All tests must pass
   mise run lint      # No type errors
   mise run build     # Build must succeed
   ```

4. **Write a clear PR description** including:
   - What changes were made
   - Why the changes were needed
   - Any breaking changes
   - Screenshots for UI changes

5. **Link related issues** using keywords like "Fixes #123" or "Closes #456"

6. **Wait for review** - maintainers will review your PR and may request changes

## Testing Guidelines

### Unit Tests

- Test files use `.test.ts` extension
- Place tests next to the code they test
- Use descriptive test names: `test_[component]_[behavior]_[expected_outcome]()`
- Prefer real objects over mocks when possible
- Only mock external dependencies (browsers APIs, network)

Example:

```typescript
test("config merges partial saved config with defaults", async () => {
  const config = await getConfig();

  expect(config.domains).toEqual(["https://custom.com/*"]);
  expect(config.dialects).toEqual(["presto", "spark"]);
});
```

### Integration Testing

Automated tests cover most scenarios and run in CI/CD automatically.

**For development**: Run `mise run test-integration` before submitting PRs.

**For manual testing**: See the "Manual Testing (Optional)" section above for when it's needed.

## Project Structure

```
sqlglot-chrome-extension/
├── src/
│   ├── background.ts      # Service worker (context menus, transpilation)
│   ├── content.ts         # Content script (UI notifications)
│   ├── options.ts         # Options page logic
│   ├── options.html       # Options page UI
│   └── lib/
│       ├── config.ts      # Configuration management
│       ├── transpiler.ts  # Pyodide + sqlglot wrapper
│       ├── *.test.ts      # Unit tests
├── public/
│   ├── manifest.json      # Chrome extension manifest
│   └── icons/             # Extension icons
├── .github/
│   └── workflows/
│       └── ci.yml         # GitHub Actions CI pipeline
├── build.ts               # Build script
└── package.json           # Dependencies and scripts
```

## Architecture

### Service Worker (background.ts)

- Creates and manages offscreen document for Pyodide
- Creates dynamic context menus based on configured dialects
- Coordinates transpilation between offscreen document and content script
- Handles keyboard shortcuts (Alt+Shift+S, Alt+Shift+P)
- Injects content script when needed

### Offscreen Document (offscreen.ts)

- Loads Pyodide (Python WASM runtime) from bundled files
- Installs sqlglot via micropip
- Executes SQL transpilation using sqlglot with `pretty=True`
- Runs in isolated context for WASM execution

### Content Script (content.ts)

- Runs on configured domain pages
- Shows toast notifications
- Replaces selected text with transpiled SQL:
  - Standard textareas: `execCommand('insertText')`
  - CodeMirror editors: sends `CODEMIRROR_REPLACE` to background, which injects MAIN world script
  - Supports both CodeMirror 5 (`.CodeMirror`) and CodeMirror 6 (`.cm-editor`)
- Receives selection text requests from service worker

### Options Page

- Allows users to configure target domains
- Allows users to configure supported SQL dialects
- Uses Chrome storage API for persistence

## Code Review Criteria

Pull requests are reviewed for:

- **Correctness**: Does it solve the problem?
- **Tests**: Are there tests? Do they pass?
- **Code quality**: Is it readable and maintainable?
- **Performance**: No unnecessary performance degradation
- **Security**: No security vulnerabilities
- **Documentation**: Is the README updated if needed?

## Questions?

Feel free to open an issue for:

- Questions about the codebase
- Feature requests
- Bug reports
- Improvement suggestions

Thank you for contributing!
