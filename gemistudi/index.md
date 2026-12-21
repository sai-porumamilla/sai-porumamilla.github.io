---
layout: case-study
title: GemiStudi
description: A VS Code extension that turns selected Python code into a lesson and a quiz.
project: gemistudi
glance:
  - { k: Award, v: "Best Use of Gemini API at RevUC 2025" }
  - { k: Team, v: "Four people" }
  - { k: Built with, v: "TypeScript, the VS Code extension API and Gemini" }
---

We built a Python tutor that starts with the lines you highlight in VS Code.

## The project

You can point to a few lines of Python that confuse you even if you don't know what to look up. GemiStudi uses those lines to pick the topic of the lesson and find documentation you can read alongside your code.

## What I built

I wrote the command that reads the highlighted text, built the side panel as a VS Code webview and wrote the prompt that guides the lesson.

## How it works

Highlight a block of Python and choose **Learn with Python Environment**. The extension asks Gemini to identify the concepts in the selection and find references for them. It also asks what the code would print or return and what might need fixing.

The side panel shows the references and expected result next to the editor. During the quiz, Gemini asks one question at a time and waits for you to try it before giving you the answer.

## Outcome

Our team won Best Use of Gemini API at RevUC 2025.

## Links

[**Source code on GitHub**](https://github.com/MaxwellABlevins/GemiStudi)
