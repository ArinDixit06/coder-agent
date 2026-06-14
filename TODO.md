# TODO List: Packaging Coder

This file tracks the status of the tasks required to package the `coder-agent` into an npm package.

- [x] **1. Configuration Manager**
  - [x] Create `src/config.ts` to manage local config settings (`~/.coder-config.json`).
  - [x] Implement reading/writing for the Gemini API Key and default model choice.
  - [x] Export helper methods `getStoredApiKey()`, `saveApiKey()`, `getStoredModel()`, and `saveModel()`.
  - [x] Add backward compatibility for reading old `gemini-agent-config.json` and `groq-agent-config.json`.

- [x] **2. CLI Argument Parsing & Help Screen**
  - [x] Implement command line flag parser in `src/index.ts` (manually parsing `process.argv`).
  - [x] Support flags: `--help` / `-h`, `--model <model-name>`, `--set-key <key>`, `--version` / `-v`.
  - [x] Support direct executing of query, e.g. `coder "write a binary search algorithm in python"`.

- [x] **3. API Key Bootstrapping & Interactive Setup**
  - [x] Update key loading logic: check `process.env.GEMINI_API_KEY` first, then local config.
  - [x] If no key found, run interactive terminal input using `readline` to ask for the Gemini API key.
  - [x] Ask the user if they want to save this key globally (in config file).

- [x] **4. Model Customization & Slash Commands**
  - [x] Update `src/agent.ts` to accept the model dynamically.
  - [x] List all valid Gemini models to the user in help output/slash commands.
  - [x] Add `/model` slash command in REPL to view or dynamically switch models.

- [x] **5. Build & Packaging Options**
  - [x] Update `tsconfig.json` compiler options if necessary.
  - [x] Modify `package.json` to configure `"main": "dist/index.js"` and `"bin"`.
  - [x] Add `"files": ["dist"]` inside `package.json` to limit packaged files.
  - [x] Add a `prepublishOnly` or `build` prep step to ensure typescript builds before publishing.

- [x] **6. Global Link & E2E Testing**
  - [x] Run `npm run build`.
  - [x] Run `npm link` locally to install the binary globally on current machine.
  - [x] Test the agent in another folder by typing `coder`.
  - [x] Validate configuration files, model-switching, and shell execution.
