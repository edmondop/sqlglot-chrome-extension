# Integration Tests

## Overview

Automated tests verify the extension works end-to-end using **Docker + xvfb** (virtual display). No browser windows open during testing.

**For routine development**: These automated tests are sufficient. Manual testing is optional and only needed for releases or specific changes (see "Manual Testing" section below).

## What's Tested

1. **Extension Loading** - Extension loads and gets a valid ID
2. **Offscreen Document** - Offscreen document initializes successfully
3. **SQL Transpilation** - Actual Presto → Spark conversion via Pyodide
4. **Configuration** - Options page saves domains and dialects
5. **UI Components** - Popup displays correct information

## Running Tests

### Local Development (macOS/Linux)

```bash
# Runs in Docker - no browser windows
mise run test-integration
```

**First run**: Downloads Playwright Docker image (~730MB). Subsequent runs reuse cached image.

### CI/CD

Same Docker setup runs automatically in GitHub Actions on every push/PR.

## How It Works

```
Docker Container
  ├─ Ubuntu + Chromium
  ├─ xvfb (virtual display)
  ├─ Playwright
  └─ Extension under test
      ├─ Downloads Pyodide (~8MB)
      ├─ Loads sqlglot
      └─ Runs transpilation
```

**Test Flow**:
1. Docker builds extension with Pyodide included
2. Chromium launches with extension loaded (uses xvfb, no GUI)
3. Service worker starts and initializes
4. Test triggers SQL transpilation via service worker API
5. Verifies toast notification appears with correct result
6. Checks configuration persistence and UI rendering

## Test Details

### Extension Load Test
Verifies extension gets a valid ID and service worker starts successfully.

### Offscreen Document Test
Confirms offscreen document creates and Pyodide initializes.

### SQL Transpilation Test
1. Serves `test.html` on localhost:8765 with Presto SQL
2. Configures extension to work on localhost
3. Triggers transpilation via service worker's `handleTranspile` function
4. Waits up to 5 minutes for Pyodide initialization (first run)
5. Verifies correct Spark SQL output with pretty formatting
6. Checks success toast notification appears after text replacement

**Note**: Keyboard shortcuts can't be tested in Playwright, so we call `handleTranspile()` directly.

### Configuration Test
Saves domains and dialects to Chrome storage, reloads page, verifies persistence.

### Popup Test
Opens popup, verifies UI elements render and show expected content.

## What Can't Be Automated

**Automated tests cover**:
- ✅ Extension loading and initialization
- ✅ Pyodide + sqlglot setup
- ✅ SQL transpilation (Presto → Spark)
- ✅ Configuration persistence
- ✅ Popup UI rendering

**Limitations** (Playwright restrictions):
- ❌ Keyboard shortcuts (`Alt+Shift+S`, `Alt+Shift+P`) - Tests call `handleTranspile()` directly
- ❌ Context menu UX - Tests bypass by calling functions directly
- ❌ Real-world website testing - Tests only use localhost

## Manual Testing (Optional)

**When needed:**
- Before Chrome Web Store submission
- After changing keyboard shortcuts, context menus, or text replacement logic
- Testing on real websites

**Quick test**:
```bash
mise run build
# Load ./dist in chrome://extensions/ (Developer mode)
# Configure extension for http://localhost:8765/*
python3 -m http.server 8765
# Visit http://localhost:8765/test.html

# Verify:
# ✅ Alt+Shift+S replaces text in place
# ✅ Context menu appears and replaces text
# ✅ Toast notifications work
```

## Debugging Failed Tests

If tests fail:

1. **Check Docker**:
   ```bash
   docker ps  # Should show no hanging containers
   docker images | grep playwright  # Should show cached image
   ```

2. **Run tests with output**:
   ```bash
   docker run --rm sqlglot-extension-test
   ```

3. **Check extension build**:
   ```bash
   mise run build
   ls -la dist/  # Should contain manifest.json, background.js, etc.
   ```

4. **Verify Pyodide downloaded**:
   ```bash
   ls -la public/pyodide/  # Should contain pyodide.js and packages
   ```

## Common Issues

### Tests timeout waiting for service worker

**Cause**: Service worker not starting in container.

**Fix**: Verify `Dockerfile.test` downloads Pyodide and builds extension correctly.

### "Extension did not load" error

**Cause**: Build failed or manifest.json missing.

**Fix**: Run `mise run build` locally and check for errors.

### Pyodide initialization timeout

**Cause**: Network issues downloading Pyodide in container.

**Fix**: Pyodide is bundled during Docker build, not downloaded at test time. Rebuild image.

## Architecture

Tests use Playwright Test Runner with:
- **Docker**: Isolated environment with Chromium
- **xvfb**: Virtual display (no GUI needed)
- **Playwright**: Browser automation
- **Custom Dockerfile**: Bundles extension + Pyodide

See `Dockerfile.test` for complete setup.
