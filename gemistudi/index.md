---
layout: case-study
title: GemiStudi
description: A VS Code extension that turns selected Python code into a lesson and a quiz.
project: gemistudi
notes: compact
glance:
  - { k: Team, v: "Four people" }
  - { k: Built with, v: "TypeScript, the VS Code extension API and Gemini" }
---

We built a Python tutor that starts with the lines you highlight in VS Code.

## The project

You can point to a few lines of Python that confuse you even if you don't know what to look up. GemiStudi sends those lines to Gemini to list documentation links, estimate the output and suggest fixes alongside your code. Maxwell Blevins, Reagan Eschbach, Sai Vivek Kambam and I built it for RevUC 2025.

## What I built

I registered `GemiStudi.openPythonLearning` and `GemiStudi.learnWithSelection` and added the editor context menu entry when text is selected. I built the initial `PythonLearningProvider` webview panel, replaced the simulated runner with `spawnSync`, wired the `ready`, `updateEditor` and `geminiResponse` messages, and resolved merge conflicts in `package.json` and `src/extension.ts`.

My teammates built the Gemini integration and prompts. Reagan Eschbach added `@google/generative-ai` and `src/useGemini.ts`. Maxwell Blevins wrote `gemPromptDocu` and `gemPromptExpec`, added the `python3` and `py` fallbacks and the unused `pylint` helper, and swapped the question box for Code Review. Sai Vivek Kambam wrote `src/AI_gemini_guidelines.txt`, which outlines a one-question-at-a-time quiz.

## How it works

Highlight Python code, right-click and choose **Learn with Python Environment** (`GemiStudi.learnWithSelection`). `src/extension.ts` calls `gemini-2.0-flash` twice: with `gemPromptDocu` for Stack Overflow, GeeksforGeeks or official doc links, and with `gemPromptExpec` for expected output or suggested changes. It then calls `pythonLearningProvider.open(selectedText, documentation, expectedResult)`.

In the webview, **Run Code** posts `runCode` to the extension host, which runs the textarea contents with `spawnSync` (`python`, `python3` or `py` with `-c`) and sends `stdout` or `stderr` back to `#output`. **Review Code** displays the stored `expectedResult` from the initial command run.

![GemiStudi's webview panel HTML and CSS rendered outside VS Code with dark theme variables and sample text](images/webview-panel.png){: width="680" height="1210"}

*The webview HTML and CSS from `src/webview/pythonLearningProvider.ts`, rendered outside VS Code with dark theme variables and sample text.*

## Two problems I handled

### Updating a newly created webview

At first, `open()` only created a panel with static HTML. After adding `learnWithSelection`, it had to handle both an already-open panel and a brand-new one. To make sure the webview's message listeners were set up before sending `updateEditor`, I seeded `<textarea id="editor">` with `this._selectedText` on first render, had the inline script post `ready` on load, and listened for `ready` in the extension host to call `_updateContent()`. Maxwell later kept the HTML seeding and replaced `_updateContent()` with direct `postMessage` calls when a panel already exists, leaving the `ready` listener empty.

### Running real Python instead of placeholder text

My first webview commit returned `Simulated output: Hello, Python!` from `_runCode`. In the next commit, I replaced that with `spawnSync('python', ['-c', code], { encoding: 'utf8' })` and sent `stdout` and `stderr` back through `executionResult`.

```ts
let pythonProcess = spawnSync(
  'python', ['-c', code],
  { encoding: 'utf8' }
);
if (pythonProcess.error) {
  pythonProcess = spawnSync(
    'python3', ['-c', code],
    { encoding: 'utf8' }
  );
}
if (pythonProcess.error) {
  pythonProcess = spawnSync(
    'py', ['-c', code],
    { encoding: 'utf8' }
  );
}
```

Maxwell later added the `python3` and `py` fallbacks for machines without `python`.

## What the prototype does not do

- It does not load `src/AI_gemini_guidelines.txt`. Only `gemPromptDocu` and `gemPromptExpec` are sent, there is no quiz loop or follow-up input in the final webview, and `askGemini` is an empty stub.
- **Review Code** does not re-run Gemini or `pylint` on edits. It returns the saved `_expected` text. `_reviewCode` and `_getGeminiFeedback` are never called, and `_getGeminiFeedback` returns a placeholder note.
- `learnWithSelection` instantiates a new `PythonLearningProvider` on each call instead of reusing the top-level instance, so rerunning it opens another panel.
- `src/useGemini.ts` hardcodes an API key literal instead of reading `process.env.GEMINI_API_KEY`.
- `spawnSync` runs code directly on the host with no sandbox or timeout, and `initialDocumentation` and `initialCode` are interpolated into HTML without escaping or a Content Security Policy.
- The panel opens in `vscode.ViewColumn.One` instead of beside the editor, `package.json` still uses `"Practice"`, and the only test is the scaffolded sample assertion.

## Outcome

Our team won Best Use of Gemini API at RevUC 2025.
