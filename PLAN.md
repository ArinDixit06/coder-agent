# Packaging Coder (PLAN)

This document outlines the plan to transform the existing TypeScript CLI coding agent codebase into a robust, installable npm package (`coder-agent`) that works on any terminal as `coder`, powered exclusively by Google Gemini.

---

## 1. Objectives

1. **Global CLI Execution**: Installable via `npm install -g coder-agent` or run via `npx coder-agent` as `coder`.
2. **Seamless API Key Management**:
   - Priority 1: Environment variable `GEMINI_API_KEY`.
   - Priority 2: Persistent local config file (`~/.coder-config.json`).
   - Priority 3: Interactive CLI prompt if no key is found, with an option to save it.
3. **Cross-Platform Compatibility**: Ensure it works on Windows (cmd, PowerShell), macOS, and Linux.
4. **Enhanced CLI Configuration & Apple Aesthetics**:
   - Model selection (e.g., `gemini-2.5-flash`, `gemini-2.5-pro`).
   - Minimalist, monochrome, classy Coder styling.
   - Command-line arguments for immediate prompts: `coder "write a hello world script in Node.js"`.
5. **NPM Distribution Readiness**: Optimize `package.json` for binary packaging (using a compiled build, metadata, and shebang execution).

---

## 2. Architecture & Design Changes

### A. Configuration & State Management (`src/config.ts`)
We created a configuration module to handle storing and reading local configuration settings:
- **Storage Location**: `~/.coder-config.json` (user home directory) to persist the Gemini API key and preferred default model.
- **Backward Compatibility**: Automatically detects and migrates settings from `~/.gemini-agent-config.json` and `~/.groq-agent-config.json` if the new configuration does not exist.
- **Priority**:
  1. Process Environment (`process.env.GEMINI_API_KEY`)
  2. Local config file
  3. Interactive console prompt

### B. Core Execution Entry (`src/index.ts`)
- Use `readline` to prompt for API key if missing.
- Parse command-line parameters before starting the REPL.
- Display a sleek start-up banner showing the selected model and API key status.

### C. Build & NPM Packaging (`package.json`)
- **Compiled Target**: Target modern JS (ESM) in `dist/`.
- **Bin configuration**: Update `bin` to point to `./dist/index.js` for `coder`, `gemini-agent`, and `groq-agent` (for backward compatibility).
- **Files list**: Include only `dist` and necessary files to minimize package size.
- **Shebang**: Ensure `#!/usr/bin/env node` is preserved in the compiled JS output.

---

## 3. Implementation Workflow

1. **Step 1: Configuration Module (`src/config.ts`)**
   - Implement JSON-based reading/writing for the Gemini key and model.
   - Migrates old keys automatically.

2. **Step 2: API Key Bootstrapping (`src/index.ts`)**
   - If no key is found, block and prompt the user. Save the key if they want it persisted.

3. **Step 3: Command-line Argument Parsing**
   - Parse CLI arguments (e.g. `coder "my prompt"`, `--model`, `--set-key <key>`, `--help`, `-h`).

4. **Step 4: TSConfig / Package Build Configuration**
   - Standardize TypeScript compiler options so transpiled JS exports run natively under Node.js ESM.

5. **Step 5: Local Testing & Validation**
   - Build, run `npm link`, and execute `coder` globally from another folder to verify everything works flawlessly.
