---
layout: case-study
title: SnapScheduli
description: Turn a photo of a class schedule into a calendar file for several weeks.
project: snapscheduli
notes: compact
glance:
  - { k: Context, v: "Side project · Summer 2025" }
  - { k: Built with, v: "React Native, Expo, TypeScript, Flask and Google Cloud Vision" }
---

I built an app that turns a photo of your class schedule into a file you can import into Google or Apple Calendar.

![SnapScheduli upload screen running in the browser. It shows the SnapScheduli calendar logo, a Schedule Start Date field set to 12/28/2026, a Number of Weeks field set to 4 with an End Date preview of 1/25/2027, a dashed Tap to select an image box, and a green Submit button.](images/upload-screen.jpg){: width="1200" height="1309"}

The schedule in these screenshots is made up. The app ran without Google Cloud Vision, so it was given the schedule's text directly.

## The project

If the app reads a class time wrong, that mistake can show up every week. With SnapScheduli you fix it once, before the app makes any copies.

## What I built

I started SnapScheduli and wrote most of it. I built the React Native client for web and mobile with Expo and combined the active versions of the event editor into one shared `EventBubble` component. [lukebrogee](https://github.com/lukebrogee) wrote the first upload, edit and download pages and connected them to the backend, and [Maya2234](https://github.com/Maya2234) worked on the submit button.

I also changed how the app stores a schedule. The unit you edit is a single week. That week becomes the template for the rest of the calendar.

## How it works

1. Pick a start date, choose the number of weeks and upload a photo of your schedule. Google Cloud Vision reads the text.
2. The Flask backend turns that text into a week of classes. Check the dates and times and edit anything it got wrong.
3. When you download the calendar, the server repeats the corrected week for the number of weeks you chose and writes an `.ics` file.

![SnapScheduli edit screen showing the first class card from the template week, CS 2010-001 Lecture on 12/28/2026 at North Hall 214, after correcting its time to 10:00 AM through 10:50 AM. The card includes fields for event name, dates, times, an All Day toggle, location, description, URL and a Delete Event button, below an orange Force Refresh All Events debug button.](images/edit-screen.jpg){: width="1200" height="1418"}

## Outcome

The shared editor fixed two bugs: late events spilled onto the next day, and date edits snapped back.

With the template week, one correction carries through the export. In a four-week test, moving a Monday class from 9:30 to 10:00 moved all four Mondays in the `.ics` file.
