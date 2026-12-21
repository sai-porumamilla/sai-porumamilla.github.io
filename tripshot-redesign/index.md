---
layout: case-study
title: TripShot Redesign
description: A campus shuttle planner that tells you which bus to catch and when to leave for the stop.
project: tripshot
glance:
  - { k: Context, v: 'UI/UX · "If it is broke, fix it." · Team of 3' }
  - { k: Built with, v: "SvelteKit, Leaflet and a Cloudflare Worker" }
---

"I need to get to Digital Futures by 9:05." I know where my class is. Do I need to know which shuttle goes there before I can plan the trip?

## The project

TripShot, the University of Cincinnati's shuttle tracker, starts with a route. Our UI/UX course brief was "If it is broke, fix it." Jonathan Cheruiyot, Evan Soreefan and I started with the destination. Type a building, dorm or stop and the app works out which shuttle to take and when to leave.

Jonathan, Evan and I did the course project together. I wrote all 39 commits in the repository: every screen of the app, the live-data proxy, the trip planner, the screenshots and the write-up.

## What's not working

| Area | What a rider runs into |
| --- | --- |
| Choosing a route | The planner lists every route to the destination. Checking a route and its arrival time takes two steps. |
| Learning the system | Day, break and NightRide schedules share one interface. Routes appear and disappear without an explanation. |
| Missed trips | A suspension is easy to miss in the alerts list. You can end up waiting at a stop the bus will skip. |
| Finding a ride at night | NightRide looks like any other route, even when it's the only service running. |

## How the findings shaped the screens

We drew the phone and desktop layouts in Figma. We kept the route colors riders already knew and changed what they saw first.

| What riders need to know | What we put on screen |
| --- | --- |
| What's running near me? | **Running now** shows nearby departures and switches to a night view during NightRide hours. |
| Which bus gets me there? | **Search** recommends one trip. If it takes two shuttles, it shows where to change and how long you'll wait. |
| Can I make it to the stop? | **Live route** puts the bus, stop and arrival time on one map screen. **Leave now** counts the walk to the stop. |
| Where do I board if my stop closes? | The map points to the temporary stop and the app recalculates the walk. |

![Three phone screens. Running now near Langsam Library in the day theme and in the dark night view, each listing North Night Ride and Southwest Night Ride departures from Transit Row. The live route screen for Southwest says "Arriving in 3 min" with a "Leave now for Transit Row" card, a progress bar for the 2-minute walk and the bus on the map.](images/running-now-and-leave-now.jpg)

## What I built

I built the SvelteKit app for phones and desktops, including the Leaflet map and the trip planner that compares walking with taking one or two shuttles. I connected it to UC's live TripShot data through a Cloudflare Worker. I used Claude Code to generate most of the app and Worker code from our designs and descriptions.

Three things in the live data changed how the planner worked.

### The next bus might be the same bus

An early version sent a rider at University Edge on a nine-minute walk to catch a bus farther along its route. The nearest stop was only 80 meters away. The bus would be back there in about 14 minutes.

TripShot only listed arrivals for the current lap. If you couldn't reach the stop in time, the planner lost sight of that bus. I used the time between buses and the day's scheduled trips to estimate the next pass at the closer stop.

![Phone screen of Running now, listing a Northeast departure from Jefferson & Ruther, a 2-minute walk away, in about 14 minutes and labeled "Next lap"](images/phone-16-next-lap-now.jpg){: width="320"}

### Nearly every bus was "Delayed"

The status label gave riders little help deciding whether to wait. The live route screen remembers the first arrival estimate for your stop. If that estimate slips by three minutes or more, the app flags the delay and checks whether another option gets you there sooner.

![Phone screen of a Southwest Night Ride live route marked "Delayed 6 min". A card reads "ETA changed: 13 min → 19 min" and explains heavy traffic, and a "Still faster?" section compares waiting for the bus with walking.](images/phone-05-delay.jpg){: width="320"}

### A closure was a paragraph

On October 7, an MLK Drive closure moved boarding from Transit Row to Jefferson Avenue. TripShot posted the change in an alert. The map and arrival times still pointed riders to Transit Row.

I built a [replay of the closure](https://sai-porumamilla.github.io/TripShot_Redesign/?scenario=mlk-closure) that applies the change to today's buses. You can see the new stop, walk and departures together. The prototype needs someone to enter the change because TripShot only supplies the alert as text.

![Desktop Running now screen during the closure replay. A banner says Transit Row is closed and to board on Jefferson Ave instead, both NightRide departures now leave from Jefferson Ave (temporary) with a 5-minute walk, and a map marks Transit Row as closed beside the stop to board at today.](images/desktop-08-service-change.jpg)

## Outcome

The working prototype uses live UC shuttles. If you're more than 3 km from campus, the demo starts you at Langsam Library. Try searching for **Ravine & Straight**. Depending on what's running, you might see a transfer at Transit Row or find out you'd get there sooner on foot.

![Desktop search results for Ravine & Straight. The best trip arrives around 12:22 PM: walk 2 minutes, board Northeast at Jefferson & Ruther, then change to Southwest at Transit Row with a 4-minute wait. Other options list Southwest from Transit Row and a 23-minute walk.](images/desktop-14-two-shuttles.jpg)

## Links

[**Try the live app**](https://sai-porumamilla.github.io/TripShot_Redesign/) · [Demo video](https://youtu.be/vjof9EEIPKQ) · [Final design in Figma](https://www.figma.com/design/F7E1kaUqpjY6kxHisKDWsN) · [Source code on GitHub](https://github.com/sai-porumamilla/TripShot_Redesign)
