---
layout: case-study
title: Low-Vision Pre-Assessment
description: An assistive-technology pre-assessment people with low vision can complete by voice at home.
project: lowvision
notes: compact
glance:
  - { k: Context, v: "JPMorgan Chase Code for Good · November 2026" }
  - { k: Team, v: "Four people · 24 hours" }
  - { k: Built with, v: "React, FastAPI and the Web Speech API" }
---

We built a voice-first check-up for Lions Services that people with low vision can complete at home.

## The project

The pre-assessment helps a specialist start with text, colors and a pointer that work for the person using them.

## What I built

I built the magnification and color-contrast tests. They follow ZoomText's magnification levels from 1× to 60× and its color schemes. I also built the voice and button controls we used across all four tests.

The hackathon's code is private, so this drawing shows the idea behind the two tests. It isn't a screenshot.

![A drawing of the two tests. The top row shows the same words at 1×, 2× and 4× size. The bottom row shows the words "Next appointment" in black on white, white on black and yellow on black.](images/two-tests.svg){: width="1260" height="540"}

## How it works

You can speak or use buttons to make a choice. The text size, color scheme and pointer change as you go, so you can try each setting on the screen.

## Outcome

Our team built the four tests in 24 hours. Specialists would start each appointment with the person's settings already chosen.

Code for Good is a closed hackathon, so there is no public demo or code, and we did not get feedback from Lions Services.
