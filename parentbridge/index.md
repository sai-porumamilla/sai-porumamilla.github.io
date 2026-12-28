---
layout: case-study
title: ParentBridge
description: A live voice interpreter for parent-teacher meetings, with an AI agent that drafts the follow-up in French.
project: parentbridge
glance:
  - { k: Context, v: "Hack The Nest · November 2026 · Team of 2" }
  - { k: Built with, v: "React, FastAPI, Postgres, WebRTC, the Claude API and ElevenLabs" }
---

A French-speaking parent and an English-speaking teacher sit down to talk about a student. Each one taps a mic and speaks. The other hears it in their own language, with captions in both.

## The project

A family that doesn't share the school's language usually needs an interpreter for a parent-teacher meeting. Evan Soreefan and I spent a weekend building a way for the two people to talk directly.

ParentBridge works on one shared device or over a video call. When the meeting ends, it writes a summary in both languages with a list of who agreed to do what. An AI agent then drafts a follow-up message for the parent.

![The meeting screen on two devices. On a laptop, French and English captions sit side by side with a mic under each. On a phone lying flat, the English half is turned upside down so it faces the teacher.](images/in-person.jpg){: width="1400" height="932"}

## What I built

I built the React app: the meeting screen, video calls, dashboards, summaries and the follow-up view. I also wrote the follow-up agent and the backend routes for it and for video calls. Evan built the speech and translation pipeline, the school glossary, the database and sign-in on the backend.

I used Claude Code for much of my part.

## How one turn works

1. The speaker taps their mic. The button they tap sets the language, so the app never has to guess it.
2. ElevenLabs turns the speech into text.
3. Claude Haiku translates it, using the last six turns and a glossary of school terms such as "IEP".
4. ElevenLabs reads the translation aloud to the listener.

We store the summary, the action items and any follow-up the teacher sends. We don't store audio or the full transcript.

## An agent the teacher checks

The agent uses Claude Sonnet with two tools. One reads the student's past meetings. The other looks up a school term in the glossary. It finds promises that are still open or overdue, then drafts a message in French and English and questions for the next meeting.

It can't send anything. The teacher reads the draft and taps Send, and the parent can then read it or hear it in French. Each step the agent takes shows on the screen as it happens.

![The follow-up screen. Five finished steps show the agent reading 7 meetings and looking up two school terms. Below them are three open action items and a drafted message to the parent in English and French.](images/follow-up-agent.jpg){: width="1400" height="932"}

## Two problems on phones

### The translation was silent on iPhones

With the ringer off, an iPhone played nothing. At other times the voice came out of the quiet earpiece. We were sending the sound through the browser's Web Audio tools so a glow could follow the voice, and iOS mutes that route with the ringer.

I moved playback to a plain audio player and unlocked it when the person taps the mic, because the translation arrives too late to count as a response to the tap. The mic now opens only while someone is talking, so the sound returns to the loudspeaker. The glow follows a loudness curve read from the same audio file.

### A translated clip was too big to send

In a video call, the translated audio goes straight from one browser to the other. Safari limits each message to 64 KB, and a clip can be larger than that. I split each one into 16,000-character pieces and joined them on the other side.

![The parent's side on three phone screens in French: the list of past meetings, the teacher's follow-up message being read aloud, and a translated video call with captions.](images/parent-phone.jpg){: width="1400" height="932"}

## Outcome

We finished with a deployed app that covers the meeting, the video call, the summary and the follow-up. The people and the school in every screenshot are made up. We haven't tested it with real parents or teachers.

To look around, open the demo and choose "Continue without an account". It uses sample replies, so you don't need a mic. The free server sleeps when nobody is using it, so the first load can take a minute or two.
