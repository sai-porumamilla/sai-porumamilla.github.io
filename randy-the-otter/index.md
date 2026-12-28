---
layout: case-study
title: Randy the Otter
description: A Chrome extension that reads job postings and helps you decide where to apply.
project: randy
glance:
  - { k: Team, v: "Three people" }
  - { k: Built with, v: "Chrome Manifest V3, JavaScript, Flask and Strands agents" }
---

We built a Chrome extension that puts a pixel otter at the edge of the job posting you're reading.

## The project

Randy peeks in from the right side of LinkedIn, Handshake and Greenhouse. He reads the posting and tells you how well it fits your experience. Sometimes he has a few things to say about the job description itself.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="images/randy-peek-talk-still.png">
  <img class="pixel" src="images/randy-peek-talk.gif" alt="Randy, a brown pixel-art otter, peeking in from the right edge of the screen and talking" width="192" height="192">
</picture>

## What I built

I worked on Randy himself. I built his animations and typing effect and reworked the menu beside him. My teammates built the parts that read job postings, the server that scores and writes, and most of the other screens.

I wrote the state machine that picks from 19 sprites based on Randy's pose, mood and whether he's speaking. Three more are for his log.

![Four of Randy's sprites: standing idle, talking with his mouth open, wearing his smug roast face, and peeking in from the edge mid-roast](images/randy-moods.png){: .pixel width="576" height="144"}

Poke him once and he glances over. Keep poking and he eventually turns his back on you. Leave him alone for four seconds and he turns around again.

![Randy's reaction to repeated pokes, left to right: a calm glance, a startled look, a frown, a red-faced glare with steam, and finally his back turned](images/randy-poke-sequence.png){: .pixel width="720" height="144"}

I also wrote a script that shrinks the artwork to the size Randy appears on the page. His feet sat at different heights in different drawings. Moving the pixels to line them up would have cut off his ears at the top of a jump, so the script reports the difference and the page shifts each pose instead.

## How it works

Hover over Randy and click the arrow to open three actions.

- **Match** compares the posting with your experience and explains the score.
- **Track** saves the company, job title, date and status when you confirm an application.
- **Tailor** uses your profile and the posting to write a cover letter or résumé you can download as a PDF.

![Randy on his mossy log beside the open Match, Track and Tailor menu and a sample speech bubble](images/randy-ui.png){: .pixel width="316" height="306"}

*Randy, his menu and his speech bubble, rendered from the extension's own code outside a job page, with a sample line.*

## Three problems I fixed

### The speech bubble wouldn't sit still

Randy's text appears one character at a time. If the bubble grew with each letter, its tail would jump around as the lines wrapped. I gave the whole message space from the start and hid the letters Randy hadn't said yet.

### New lines disappeared

I added an effect that dissolves the bubble a few pixels at a time when Randy stops talking. If he started a new line during the dissolve, the bubble still counted as visible, so nothing cancelled the timer that was about to hide it. The new line could vanish with the old one. Now every new line cancels that timer and shows the bubble again.

### The menu lost track of itself

The menu has two levels, and the code tracked them separately. They could disagree. You could see both levels at once, or an arrow that pointed the wrong way with nothing open.

I replaced that with one number: 0 for closed, 1 for the main menu and 2 for the Tailor options. The arrow and both levels follow that number, so they can't disagree. I also made the arrow easier to click and covered the gap between Randy and the menu, so it stays open while you move the mouse across.

## What it doesn't do

- **The version in our repository is set up for demos.** Randy comments on every posting and roasts more often than we planned for everyday use.
- **Reloading the extension disconnects open tabs.** Randy stops responding there until you refresh the page.
- **The interface has no automated tests.** The only tests in the repository cover part of the cover letter feature.

## Outcome

We made the final round of pitches and won Best Design at SASEhack 2026.
