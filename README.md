# CodeStudy Room

**A friendly place to practice coding, on your own or with your class.** It's free, there's nothing to install, and you don't need an account.

Learning to code can feel lonely. You read the example and it makes sense. Then you face an empty file, nothing works, and it seems like everyone else already gets it. Most of the time, they're stuck on something too.

CodeStudy Room was made to help with that problem, and AI was used efficiently to help solve it. That process means explaining a problem clearly, checking what the AI gives you, and testing it before you trust it. It's one that anyone going into this field should become familiar with.

You don't have to work through the hard part alone. Open a room, send your classmates the link, and work on the same question together. Everyone writes their own answer, and your classmates can't see your code until it's submitted.

Getting it wrong is a normal part of this. There are no points and no grades here. When your output doesn't match, you can ask for a small hint first. If you're still stuck, you can see the idea behind it, and then get help with the exact spot in your own code. Take as many tries as you need.

If you've never written a line of code, start with **Input and output** at the **Foundation** level. If you've been at it for a while, the later units and the **Challenge** level are there for you.

![A room with five people working on the same question. The host's Python answer matches every check.](docs/media/workspace.png)

## What you can do here

- **Practice step by step.** There are 33 units, from your first `print` to data structures and algorithms. Each one has four levels, so you can start easy and work your way up.
- **Study together, live.** Up to 40 people can join a room with a link, a six-character code or a QR code.
- **Learn from each other.** Once you and a classmate have both submitted, you can compare your code side by side. There's often more than one good way to solve a problem.
- **Say you'd like another look.** Press **Review later** on a question that didn't click. Your host may see that the class wants to go over it, but not who asked.
- **Bring your own questions.** Add a PDF, a photo of a worksheet, a Word or PowerPoint file, or your own code, and turn it into practice for the room.
- **Write in the language you're learning.** Pick from 13, including Python, Java, JavaScript, C++ and Go. Python and JavaScript also run right in your browser.

[Practice or join a room](#practice-or-join-a-room) · [Host a room](#host-a-room) · [Put it online for free](#put-it-online-for-free) · [Work on the code](#work-on-the-code)

## Practice or join a room

1. Open the link your host sent you, type your name and press **Join room**. Studying alone? Open the site, choose **Practice solo** and pick a unit.
2. Write your answer and press **Run** to see what it does. You can run it as often as you like.
3. Press **Submit** when you're ready. In a room, you can then open **Compare** to see how others solved it.

## Host a room

Anyone can host: a teacher, a tutor, or a few friends the night before an exam.

1. Choose **Host a room**, pick a unit, a language and a difficulty, then press **Create room**.
2. Press **Invite** and share the link, the code or the QR code.
3. Open **Difficulty & room settings** to change the unit, set a timer, turn hints on or off, or submit for everyone.
4. To use your own material, press **Custom study** there and add your files. You check every question before anyone else sees it. If you add code in a language people can't type here, it asks which one they should answer in.

<p>
  <img src="docs/media/lobby.png" width="49%" alt="The start page, where you choose a course, unit, language and difficulty">
  <img src="docs/media/settings.png" width="49%" alt="Room settings, with difficulty, course, unit, timer and hints">
</p>

<img src="docs/media/language-choice.png" width="720" alt="Choosing the language people will answer in, after adding a file">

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
