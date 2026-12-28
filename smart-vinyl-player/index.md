---
layout: case-study
project: vinyl
byline: Sai Porumamilla · User Interface I, Project 1
title: Smart Vinyl Player
description: "A record player with a front touchscreen and a companion phone app, so you can pause or skip without touching the needle."
glance:
  - { k: Problem, v: "Stopping or skipping can mean moving the needle by hand, which can scratch the record." }
  - { k: Process, v: "3 interviews, sketches, a written spec, then a working mock-up" }
  - { k: Built with, v: "Svelte 5 and Vite, with Claude Code writing the code from my spec" }
---

<script>
  // Old deep links (/smart-vinyl-player/#implementation and friends) point into what is now the full write-up.
  addEventListener('DOMContentLoaded', function () {
    var id = location.hash.slice(1);
    if (id && id !== 'top' && !document.getElementById(id)) location.replace('full/' + location.hash);
  });
</script>

[Live demo](https://sai-porumamilla.github.io/UI-Project_1/) · [Source code](https://github.com/sai-porumamilla/UI-Project_1) · [Demo video](https://youtu.be/1EIqHLhcfME) · [Full write-up](full/)

On some record players, stopping or skipping a song means moving the needle by hand. If you lift it mid-song, you can scratch the record.

## The project

I designed a record player with a touchscreen on the front and a companion phone app. You can pause, skip and scrub from either screen, and the player moves the tonearm for you.

You can try it as a mock-up in the browser. A testing panel stands in for the physical parts, so you can turn the knobs, reach for the tonearm or jump to the end of a side.

**Claude Code wrote the code from my spec.** It also drafted parts of the write-up. The interviews and design decisions are mine. I wrote the spec for both screens before any code, tested what came back against it and asked for changes until it worked the way I intended.

![The mock-up. The player's touchscreen shows Now Playing with album art, a scrub bar and playback buttons. A testing panel on the right has the volume knob, the mode knob, "Reach for tonearm", "Skip to end of side" and four owner profiles.](images/overview.webp){: width="1800" height="1617"}

## Who I interviewed

I talked to three people for about 15 to 20 minutes each. Only one of them owns a record player.

- **P1** has never owned a player. They described lifting the needle to stop, then pressing a button to stop the platter.
- **P2** has used one once, at their brother's. They stopped it by taking the needle off the record.
- **P3** owns 78 albums and a Sony automatic turntable. They stop it with a button and move the needle past a song only when desperate.

## Three decisions

### Keep hands off the needle

P1 worried about scratches because records cost so much. P2 found it hard to place the needle on a specific song. P3 can stop with a button. To skip when they're desperate, they move the needle, mute the speaker or flip the record.

I drew ten ways to play, pause, stop or skip safely. I starred the touchscreen and drew ten versions of it. The final design combines the touchscreen with another idea from the page, a sensor that notices a hand near the arm.

![A page of 20 small pencil sketches titled "Challenge: play, pause, stop, or skip safely". The top half has ten ideas, including a starred touchscreen, a physical button, a voice command and a sensor that warns when a hand is near the arm. The bottom half has ten versions of the touchscreen, including playback controls, album art and hands-off warnings.](images/sketch-10plus10-challenge1.webp){: width="1200" height="1600"}

While a song plays, a strip along the bottom of the display says to tap pause instead of lifting the arm. If a hand gets close, a warning covers the screen with a large Pause button.

![The player's touchscreen with a warning that reads "Hands off the tonearm. Lifting the needle mid-song can scratch the record. Tap pause instead and the arm lifts itself." Below it is a large Pause button.](images/display-needle-warning.webp){: width="1496" height="1076"}

The arm also handles finding a song. When you skip, scrub or tap a lyric, the needle lifts, swings to that groove and lowers again. The display shows the arm moving, so you can see where it will land.

### Lock the speed while a record plays

At the end of each interview I asked if I'd missed anything. P3 said their player lets you change the speed even when a record is meant for 33 RPM, and that a signifier should prevent it.

I added the signifier and made the player block the mistake too:

- **While a record plays,** the speed knob is locked and the speed label shows a lock. If you try to turn the knob, the display tells you to pause first.
- **Before a record plays,** a sensor on the platter reads the size of the disc. A 12″ LP plays at 33⅓ RPM and a 7″ single at 45. If the knob is on the wrong speed, the needle won't drop and the display tells you which speed to set.

| Turning the knob mid-song | Pressing play at the wrong speed |
| --- | --- |
| ![A message on the touchscreen: "Speed locked. The needle is on the record. Pause first, then change the speed." Below it is a Pause button.](images/display-speed-locked.webp){: width="1496" height="1076"} | ![A message on the touchscreen: "This is a 12-inch LP. It plays at 33⅓ RPM. Turn the speed knob to 33⅓ RPM to play it."](images/display-wrong-speed.webp){: width="1496" height="1076"} |

### Make both screens show the same player

P1 wanted alerts on the player and didn't want another app. P2 and P3 wanted alerts on their phone. I kept both screens, which meant they could never disagree about what the player was doing.

My spec says that both screens represent one physical player, so an action on one has to show up on the other. In the code, the display, the phone and the testing panel all read and change one shared state. It holds the record, side, song, time, volume, speed and tonearm position.

If you drag the scrubber on the phone, the arm swings on the player's display. When a side ends, both screens tell you whether to flip the record or swap discs, and you can choose on either one.

![The player's touchscreen and the phone side by side during a scrub from the phone. The display shows the tonearm swinging to a new groove, and the phone says "Moving the needle…". Both show the same song.](images/phone-scrub-sync.webp){: width="1800" height="868"}

Volume needed a change to the hardware design. If you turned the volume down from the phone, an ordinary knob would still point at the old number. I made it an endless knob with a ring of lights, so the phone and the knob can both set the volume.

## What's unproven or unfinished

- **No hardware exists.** The sensors, the automatic arm and the knob lock are simulated. I assumed they were feasible and left how to build them out of scope.
- **The interviews were small.** Three people reacted to my early sketch and concepts. I don't have feedback from them on the finished mock-up.
- **Changing the speed doesn't change the sound.** The mode knob changes the display and how fast the record spins on screen.
- **You can't try a 7″ single.** Both sample records are LPs. The only check on playing a single is a unit test of the rule that matches disc size to speed.
- **There are no health alerts.** The phone rates the player from six simulated sensors, but you have to open the app to see it. P1 wanted alerts on the player, and I haven't added those yet.
- **Some requests aren't built.** P1 asked for monthly top records and skipped songs. P2 wanted to share stats with friends.

## Music credit

The sample records are two albums by Josh Woodward: [*The Wake*](https://freemusicarchive.org/music/Josh_Woodward/The_Wake_1790/) ([CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)) and [*Crawford Street*](https://freemusicarchive.org/music/Josh_Woodward/Crawford_Street/) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). For the demo, each album's songs were joined into one file, re-encoded and split into sides. *Crawford Street* leaves out two songs. The covers are resized, and the screenshots on this page show the cover of *The Wake*.

## Read more

The [full write-up](full/) has the affordance study, all the sketches, the interview findings, every screen of both interfaces and the implementation notes.
