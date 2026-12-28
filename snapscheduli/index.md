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

![SnapScheduli logo: an orange-to-purple calendar icon with a green checkmark above the SnapScheduli wordmark](images/logo.jpg){: .sized width="280" height="280"}

## The project

If the app reads a class time wrong, that mistake can show up every week. With SnapScheduli you fix it once, before the app makes any copies.

## What I built

I started SnapScheduli and wrote most of it. I built the React Native client for web and mobile with Expo and brought the different versions of the event editor into one shared `EventBubble` component. [lukebrogee](https://github.com/lukebrogee) wrote the first upload, edit and download pages and connected them to the backend, and [Maya2234](https://github.com/Maya2234) worked on the submit button.

I also changed how the app stores a schedule. The unit you edit is a single week. That week becomes the template for the rest of the calendar.

## How it works

1. Upload a photo of your schedule. Google Cloud Vision reads the text.
2. The Flask backend turns that text into a week of classes. Check the dates and times and edit anything it got wrong.
3. When you download the calendar, the server repeats the corrected week for the number of weeks you chose and writes an `.ics` file.

## Outcome

The template week fixed bugs with events spanning dates and with editing dates. If you correct a Monday class time, every Monday copy in the exported calendar gets the same correction.
