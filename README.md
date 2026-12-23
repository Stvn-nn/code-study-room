# CodeStudy Room

Practice coding in your browser, alone or with your class. Nothing to install and no account to make.

CodeStudy Room is for all levels, especially beginners working to pass their units. There are no points. When your output doesn't match, it explains what happened and why.

![A room with five people, a Python answer and its feedback](docs/media/workspace.png)

- **33 units** in Programming Fundamentals, Data Structures and Algorithms, each from Foundation to Challenge
- **Live rooms** for up to 40 people, joined with a link, a six-character code or a QR code
- **Feedback in small steps**: first a hint, then the idea behind it, then help with your own code
- **Compare code** with classmates once you have both submitted
- **Your own questions** from a PDF, a photo, Word, PowerPoint, text or almost any code file
- **13 languages** to write in, from Python and Java to Go, Kotlin and Rust

[Practice or join a room](#practice-or-join-a-room) · [Host a room](#host-a-room) · [Put it online for free](#put-it-online-for-free) · [Work on the code](#work-on-the-code)

## Practice or join a room

1. Open the link your host sent you, type your name and press **Join room**. To study alone, open the site, choose **Practice solo** and pick a unit.
2. Write your answer and press **Run** to see what it does.
3. Press **Submit** when you are ready. In a room, you can then open **Compare**.

## Host a room

1. Choose **Host a room**, pick a unit, a language and a difficulty, then press **Create room**.
2. Press **Invite** and share the link, the code or the QR code.
3. Open **Difficulty & room settings** to change the unit, set a timer, turn hints on or off, or submit for everyone.
4. To use your own material, press **Custom study** there and add your files. You check every question before your class sees it.

<p>
  <img src="docs/media/lobby.png" width="49%" alt="The start page, where you choose a course, unit, language and difficulty">
  <img src="docs/media/settings.png" width="49%" alt="Room settings, with difficulty, course, unit, timer and hints">
</p>

## Put it online for free

Only one person does this, once. Everyone else just opens the link.

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/Stvn-nn/code-study-room)

<a href="docs/media/deploy-and-invite.mp4"><img src="docs/media/deploy-and-invite.webp" width="720" alt="Video: press Deploy to Render, sign in with GitHub, type a name, press Deploy Blueprint, open the new link, host a room and invite a classmate"></a>

[Open the video on its own](docs/media/deploy-and-invite.mp4) to pause or rewind it. Render's pages may look a little different for you.

1. Press **Deploy to Render** and sign in with GitHub.
2. Type any name under **Blueprint Name**, then press **Deploy Blueprint**. Leave everything else as it is.
3. Wait until Render shows **Live**. This can take a few minutes.
4. Open the address on that page. It ends in `.onrender.com`.
5. Choose **Host a room**, press **Create room**, then press **Invite** and send the link to your class.

### Good to know

- **Python and JavaScript run for free**, inside each student's own browser. The first Python run downloads a few megabytes.
- **All 13 languages** can be written, submitted and compared. Running Java, C, C++ and C# needs a [separate service that usually costs money](docs/contributing.md#running-code), and the other seven cannot run.
- **The free site falls asleep** after 15 minutes without visitors. Open it a minute or two before class.
- **Study files stay with you.** They are read inside your own browser. Only the questions, page text and small page pictures go to your site, and they disappear with the room.
- **Rooms are not saved.** They end after four hours or when the site restarts. Updating the `main` branch restarts the site, so do that outside class.

## Work on the code

You need Node 26.

```bash
npm ci
npm run dev
```

Then open `http://localhost:5173`. The tests also need Python 3.12 and Bash, as the contributor guide explains.

- [Contributor guide](docs/contributing.md): setup, tests, and how to add exercises
- [Architecture](ARCHITECTURE.md): what each folder does
- [Design guide](docs/design.md): colors, spacing and components
