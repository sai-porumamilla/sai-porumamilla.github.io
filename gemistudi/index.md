---
layout: case-study
title: GemiStudi
description: A VS Code extension that finds documentation for the Python you highlight and tells you what the code should do.
project: gemistudi
glance:
  - { k: Team, v: "Four people" }
  - { k: Built with, v: "TypeScript, the VS Code extension API and Gemini" }
---

We built a Python helper that starts with the lines you highlight in VS Code.

## The project

You can point to a few lines of Python that confuse you even if you don't know what to look up. GemiStudi sends those lines to Gemini and opens a panel with documentation to read, a review of the code and a place to run it.

Maxwell Blevins, Reagan Eschbach, Sai Vivek Kambam and I built it in a weekend at RevUC 2025.

## What I built

I built the first version of the panel, the command that sends your highlighted code to it, and the part that runs that code. I also merged our branches when they conflicted.

Reagan connected the extension to Gemini. Maxwell wrote the two prompts it sends and finished the documentation and review sections. Sai Vivek wrote a guide for a one-question-at-a-time quiz.

## How it works

Highlight some Python, right-click and choose **Learn with Python Environment**. The extension asks Gemini two things: where to read about the topics in the code, and what the code should print or how to fix it.

The panel shows the links and puts your code in an editor. **Run Code** runs it with the Python on your computer and shows the output or the error. **Review Code** shows what Gemini said about the lines you highlighted.

![The GemiStudi panel. From top to bottom it has Resources and Documentation, Code Review, an editor with a three-line Python loop, Run Code and Review Code buttons, and an output box.](images/webview-panel.png){: .sized width="680" height="1210"}

*The panel's own HTML and CSS, rendered outside VS Code with sample text.*

## Two problems I worked on

### The panel wasn't ready for the code

A VS Code panel is a small web page. The first time you open it, its script hasn't loaded yet, so a message sent right away can arrive before anything is listening.

I put your highlighted code into the page before it opens, so a new panel never has to wait for it. I also had the page tell the extension when its script was ready, and an open panel got new code as a message. The final version kept the first part. It opens a new panel each time instead of reusing one.

### The Run button was pretending

My first version printed "Simulated output: Hello, Python!" whatever you typed. I replaced that with a real Python process and passed its output and errors back to the panel. Maxwell later made it work on computers where Python goes by a different command name.

## What it doesn't do

- **There's no quiz.** Sai Vivek's guide was written, but we never connected it to the extension.
- **The review doesn't update.** If you edit the code in the panel, **Review Code** still shows the first answer.
- **Your code runs without limits.** It has no sandbox or timeout, so an endless loop would hang.

## Outcome

Our team won Best Use of Gemini API at RevUC 2025.
