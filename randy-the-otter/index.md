---
layout: case-study
title: Randy the Otter
description: A Chrome extension that reads job postings and helps you decide where to apply.
project: randy
glance:
  - { k: Award, v: "Best Design at SASEhack 2026 · Pitch finalist" }
  - { k: Team, v: "Three people" }
  - { k: Built with, v: "Chrome Manifest V3, JavaScript, Flask and Strands agents" }
---

We built a Chrome extension that puts a pixel otter at the edge of the job posting you're reading.

## The project

Randy peeks in from the right side of LinkedIn, Handshake and Greenhouse. He reads the posting and tells you how well it fits your experience. Sometimes he has a few things to say about the job description itself.

![Randy, a brown pixel-art otter, peeking in from the right edge of the screen and talking](images/randy-peek-talk.gif)

## What I built

I wrote the state machine that picks from 22 sprite animations based on Randy's pose, mood and whether he's speaking.

![Four of Randy's sprites: standing idle, talking with his mouth open, wearing his smug roast face, and peeking in from the edge mid-roast](images/randy-moods.png)

Poke him once and he glances over. Keep poking and he eventually turns his back on you.

![Randy's reaction to repeated pokes, left to right: a calm glance, a startled look, a frown, a red-faced glare with steam, and finally his back turned](images/randy-poke-sequence.png)

I also built his chat bubble. The text appears one character at a time. If the bubble grew with each letter, its tail would jump around as the lines wrapped. I gave the whole message space from the start and hid the letters Randy hadn't said yet. The bubble dissolves in steps, a few pixels at a time.

## How it works

Hover over Randy and click the arrow to open three actions.

- **Match** compares the posting with your experience and explains the score.
- **Track** saves the company, job title, date and status when you confirm an application.
- **Tailor** uses your profile and the posting to write a cover letter or résumé you can download as a PDF.

## Outcome

We made the final round of pitches and won Best Design at SASEhack 2026.

## Links

[**Get Randy**](https://randy-the-otter.vercel.app) · [Demo video](https://youtu.be/tauuwo5TG_A) · [Source code on GitHub](https://github.com/Rai1975/Randy-The-Otter)
