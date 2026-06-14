# 🤖 Coder

A powerful, zero-dependency, cross-platform CLI coding agent powered by **Google Gemini** (gemini-2.5-flash / gemini-2.5-pro) with native tool execution and a clean, minimal Apple-inspired design.

## Features

- **Apple-Inspired Design**: A clean, high-contrast, minimalist terminal UI styled in elegant monochrome greys and whites.
- **Global CLI Execution**: Install once and run anywhere via `coder-agent` (or the `coder` / `gemini-agent` / `groq-agent` compatibility aliases).
- **System Automation Tools**:
  - `read_file` / `write_file` / `patch_file` — Segmented reading and patch-based editing.
  - `list_directory` / `find_files` — Recursive structure traversal.
  - `run_shell` — Direct command execution in Windows, macOS, or Linux terminals.
  - `web_search` — DuckDuckGo instant answers for documentation retrieval.
- **Context Persistence**: Local JSON-based persistent configuration stored in `~/.coder-config.json` for key management and default model settings.
- **Interactive REPL & Single-Shot Modes**:
  - Start the interactive shell with `coder-agent`.
  - Execute a direct command: `coder-agent "build a quicksort function in python"` (exits upon completion).

---

## Installation

Install globally via npm:

```bash
npm install -g coder-agent
```

Or execute directly without installation:

```bash
npx coder-agent
```

---

## Setup & Configuration

The agent requires a **Gemini API Key**.

### 1. Interactive Bootstrapping
Simply run `coder-agent`. If no key is configured, the CLI will interactively prompt you for the key and offer to save it globally.

### 2. Command Line Flags
You can save your key globally at any time using flags:

```bash
coder-agent --set-key YOUR_GEMINI_API_KEY
```

### 3. Environment Variables
Alternatively, you can export it as an environment variable:

```bash
export GEMINI_API_KEY=AIzaSy...
```

---

## Usage & Arguments

### REPL Mode
Start an interactive pair programming session:
```bash
coder-agent
```

### Single-Shot Prompt Mode
Run a prompt directly from the shell:
```bash
coder-agent "write a binary search script in Python"
```

### CLI Command Options
- `-h, --help` — Show the help screen.
- `-v, --version` — Show version information.
- `--model <name>` — Set the default Gemini model globally.
- `--set-key <key>` — Persist your Gemini API Key globally.
- `--memory <scope>` — Define memory scope (`project`, `user`, or `local`).

---

## Built-in REPL Commands

Type these commands directly inside the interactive session:

| Command | Description |
|---------|-------------|
| `/model [name]` | View active model or switch active model dynamically (e.g. `/model gemini-2.5-pro`) |
| `/clear` | Wipe conversation memory |
| `/status` | Show active model and memory usage details |
| `/help` | Show command summary |
| `/exit` | Quit Coder |

---

## Popular Models Supported
- `gemini-2.5-flash` (Default, highly capable, extremely fast, massive 1M+ token context)
- `gemini-2.5-pro` (Reasoning model, superb for complex coding tasks)
- `gemini-2.0-flash` (Ultra-fast, lightweight)
- `gemini-2.0-pro-exp` (Experimental reasoning model)

---

## macOS & Linux Troubleshooting

If you encounter permission errors on macOS or Linux (such as `EACCES: permission denied` or `zsh: permission denied`):

### 1. Run Directly using Node
If global linking fails or is blocked by system directory permissions, you can skip `npm link` and run the build file directly using Node.js:
```bash
npm run build
node dist/index.js
```

### 2. Fix Executable Permissions
If you get a "permission denied" when executing the bin file directly, ensure it has executable rights:
```bash
chmod +x dist/index.js
```
*(Note: The `npm run build` task now automatically applies the correct Unix execution permission (`755`) on macOS/Linux environments).*

### 3. Avoid npm link EACCES failures
If `npm link` fails because your standard global folder belongs to `root`:
- **Use nvm (Recommended)**: Installing Node.js via [nvm](https://github.com/nvm-sh/nvm) places Node and npm in your home directory where you have full ownership.
- **Adjust npm global prefix**: Change npm's default path to your home folder:
  ```bash
  mkdir ~/.npm-global
  npm config set prefix '~/.npm-global'
  ```
  Then add `export PATH=~/.npm-global/bin:$PATH` to your shell profile (`~/.zshrc` or `~/.bashrc`).

---

## License
MIT
