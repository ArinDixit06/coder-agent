# Plan: Scaling Coder for Large Codebases

This document outlines the architectural plan to scale the Coder CLI coding agent to work effectively on large codebases.

---

## 1. The Challenges of Large Codebases

Currently, the agent is restricted by:
1. **Limited Filesystem Visibility**: `list_directory` only shows one level at a time. The agent has to guess folder structures or make repetitive calls.
2. **Context Window Exhaustion**: `read_file` reads the entire file. Reading a few large files (e.g., 1000+ lines each) will exhaust the LLM's context window.
3. **No Code Search Capabilities**: The agent has no way to find where a variable, function, or class is defined/used without reading every single file.
4. **All-or-Nothing Writes**: `write_file` overwrites files completely. This is dangerous and slow for large files.

---

## 2. Proposed Architectural Enhancements

To solve these challenges, we need to introduce **three key components**:
1. **Codebase Exploration Tools** (Recursive search, file globbing)
2. **Search & Navigation Tools** (Ripgrep-based code search, symbol locator)
3. **Smarter Code Reading & Editing Tools** (Line-range reader, diff-patch editor)

```
  ┌──────────────────────────────────────────────────────────┐
  │                           Coder                          │
  └─────────────────────────────┬────────────────────────────┘
                                │
        ┌───────────────────────┼───────────────────────┐
        ▼                       ▼                       ▼
  ┌──────────────┐        ┌──────────────┐        ┌──────────────┐
  │ Exploration  │        │  Search &    │        │ Smart Read/  │
  │   Tools      │        │  Navigation  │        │  Write Tools │
  └──────┬───────┘        └──────┬───────┘        └──────┬───────┘
         │                       │                       │
         ├─ find_files           ├─ search_grep          ├─ read_file_lines
         └─ project_tree         └─ find_symbols         └─ patch_file
```

---

## 3. Tool Specifications

### A. Exploration Tools
* **`find_files(pattern: string)`**: Returns a flat list of files matching a search query or wildcard, automatically ignoring `node_modules`, `.git`, `dist`, etc.
* **`project_tree(max_depth: number)`**: Outputs a visual text-based directory tree up to a certain depth (default: 3 levels).

### B. Search & Navigation Tools
* **`search_grep(query: string, is_regex: boolean)`**: Scans the entire codebase for occurrences of a string or regular expression. Powered by a lightweight regex engine or running `ripgrep` / Node-native search.
* **`find_symbols(file_path: string)`**: Extracts an outline of classes, functions, interfaces, methods, and constants in a file (AST parsing).

### C. Smart Reading & Editing Tools
* **`read_file_lines(file_path: string, start_line: number, end_line: number)`**: Reads a specific segment of a file (e.g., lines 100 to 150). Prevents context bloating.
* **`patch_file(file_path: string, target_code: string, replacement_code: string)`**: Replaces a specific block of text in a file. Includes validation to ensure only the target segment is modified.

---

## 4. Implementation Phase & Roadmap

### Phase 1: Exploration and Reading (Completed)
- [x] Implement `find_files` using recursive filesystem traversal.
- [x] Implement `read_file_lines` to allow segmented file loading.
- [x] Update tool definitions in `src/tools.ts`.

### Phase 2: Code Search (Completed)
- [x] Implement `search_grep` in TypeScript with recursive parsing.
- [x] Support both literal text search and RegExp regex queries.
- [x] Establish zero-dependency, cross-platform functionality (working natively on Windows, macOS, and Linux).

### Phase 3: Patch-based Writes (Completed)
- [x] Replace full writes with `patch_file` targeting specific contiguous code blocks.
- [x] Built protection against multi-occurrence mismatch to avoid accidental edits.
- [x] Integrated seamlessly with project compilers for validation.
