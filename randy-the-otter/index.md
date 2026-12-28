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

I built the content script's UI layer: the sprite state machine, the poke reaction, the log animation, the speech bubble's typewriter reveal and exit dissolve, and the two-level action menu. I also wrote `normalize_sprites.py` to downsample 144 px pose GIFs to 48 px and log their floor offsets (leaving pixels unshifted so jump frames keep their ears, with `translateY` nudges in `content.css`), and `make_dissolve_mask.py` to bake cumulative pixel-dissolve masks as base64 PNG data URIs because extension CSS cannot safely use `url()` assets in orphaned tabs.

The assets folder holds 22 GIF animations: 19 in `RANDY_SPRITES` and 3 in `RANDY_LOG_SPRITES`. `syncRandySprite()` picks a frame in priority order: jump transitions override poke reactions, pokes override the sulk, and otherwise pose, mood and speaking or waiting state choose the sprite.

![Four of Randy's sprites: standing idle, talking with his mouth open, wearing his smug roast face, and peeking in from the edge mid-roast](images/randy-moods.png){: .pixel width="576" height="144"}

Poke him once and he glances over. Keep poking and he turns his back on you after five timed GIFs, holding `poke-turned` until 4 seconds of quiet trigger `poke-return`.

![Randy's reaction to repeated pokes, left to right: a calm glance, a startled look, a frown, a red-faced glare with steam, and finally his back turned](images/randy-poke-sequence.png){: .pixel width="720" height="144"}

My teammates built the background service worker, the LinkedIn and Handshake scrapers, Greenhouse autofill, the Flask backend with Strands agents and Gemini, the match-score box, the Tectonic LaTeX service, and the settings, tracker and download pages.

## How it works

Hover over Randy and click the arrow to open three actions.

- **Match** compares the posting with your experience and explains the score.
- **Track** saves the company, job title, date and status when you confirm an application.
- **Tailor** opens **Cover Letter** and **Resume** to generate a PDF from your profile and the posting.

![Randy on his mossy log beside the open Match, Track and Tailor menu and a sample speech bubble](images/randy-ui.png){: .pixel width="316" height="306"}

*Randy's chat bubble, chevron, action menu, log and idle sprite rendered from the extension's own CSS, font and assets outside a browser tab, with sample text.*

## Two problems I fixed

### Keeping the two-level menu in sync and clickable

Earlier, the main menu and Tailor submenu used separate close timers (`randyMenuCloseTimer` and `randyTailorCloseTimer`). They could disagree, showing both levels or flipping the arrow with nothing open. Applying `clip-path` directly to `#randy-menu-arrow` also clipped hit-testing to the chevron's pixels, and crossing the gap to the menu fired `mouseleave`.

I replaced the separate timers with one integer, `randyMenuDepth` (`0` closed, `1` actions, `2` Tailor children). `setMenuDepth()` shows one level, hides the other, flips the arrow, updates `aria-expanded` and sets `data-depth` on `#randy`. Moving the chevron's `clip-path` onto `::before` inside a 36 by 36 px box widened its click target, and an invisible `#randy::before` pseudo-element bridges the hover gap as `data-depth` grows.

### Preventing typewriter jitter and mid-dissolve overwrites

If the bubble appended characters one at a time, it would reflow as lines wrapped and make the tail jump. `randyRevealText()` renders the full line from the first frame, putting the untyped suffix in a `span` with `visibility: hidden` so the box holds its final size. It caps the step using `RANDY_MS_PER_CHAR` from `content.js` to finish inside the mouth animation.

```js
bubble.appendChild(
  document.createTextNode(
    full.slice(0, n)
  )
);
const rest =
  document.createElement("span");
rest.style.visibility = "hidden";
rest.textContent = full.slice(n);
bubble.appendChild(rest);
```

With the 200 ms exit dissolve, checking only `display === "none"` missed a bubble mid-dissolve, letting the hide timer wipe out new text. Calling `setBubbleVisible(true)` unconditionally in `setBubbleText()` cancels `randyBubbleHideTimer` and strips `data-state="closing"`.

## What the prototype does not do

- `backend/jobs_controller.py` pins `JOB_COMMENT_PROBABILITY` to `1.0` (`0.60` everyday) and `ROAST_PROBABILITY` to `0.70` (`0.20` everyday) for demos.
- The Handshake GraphQL cache resets on refresh or pagination; Tailor merges cached fields with the DOM scrape, while the general `job` event helper in `content.js` stays commented out.
- Greenhouse autofill only populates fields from `chrome.storage.local` and never submits.
- Reloading the extension orphans content scripts in open tabs until users refresh them.
- `backend/tests/` has one file (`test_cover_letter_session_handoff.py`); the extension UI, state machine and scrapers have no automated tests.

## Outcome

We made the final round of pitches and won Best Design at SASEhack 2026.
