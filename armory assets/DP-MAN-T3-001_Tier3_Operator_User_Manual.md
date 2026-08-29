# Command Center — Operator User Manual

**Digital Point — Mission Control Panel · Tier 3 Contributors**

---

| Field | Value |
|---|---|
| **Document ID** | `DP-MAN-T3-001` |
| **Revision** | `1.0` |
| **Audience** | All Tier 3 contributors — engineers, designers, analysts |
| **Classification** | 🟢 **Internal — All Personnel.** Contains no restricted material. |
| **Owner** | Nadia — Head of Comms & PR |
| **Technical Reviewer** | Rodney — Head of Software |
| **Approver** | Duke Xorlali Hanyabui — Co-Founder & Executive Director | | Gabriel Dylan Owusu Afriyie — Co-Founder & Executive Director |
| **Reading time** | About fifteen minutes |

---

## Welcome

You're reading this because you've been given access to the **Mission Control
Panel** — Digital Point's internal operations platform. It's where the firm's
work lives: what needs doing, who's doing it, where it stands, and the
procedures we follow to do it properly.

This manual gets you from your first sign-in to genuinely useful, in about
fifteen minutes. It assumes no prior knowledge of the system. It doesn't assume
you're a beginner at your actual job.

**A note on tone.** Some of what follows is written firmly, particularly around
security. That's not because we expect anything to go wrong. It's because
Digital Point's entire business rests on clients believing we handle their
systems carefully, and the most convincing evidence of that is how we handle our
own. You're now part of that evidence.

**If something in this manual doesn't match what you see on screen, the app is
right and the manual is wrong.** Tell Rodney. We'll fix the manual.

---

## Contents

- [1. What the Command Center Is](#1--what-the-command-center-is)
- [2. Signing In](#2--signing-in)
- [3. Your Desk and the Mission Board](#3--your-desk-and-the-mission-board)
- [4. The Armory](#4--the-armory)
- [5. When Something Looks Wrong](#5--when-something-looks-wrong)
- [6. Your Responsibilities](#6--your-responsibilities)
- [Quick Reference](#quick-reference)
- [Glossary](#glossary)

---

# 1 · What the Command Center Is

## 1.1 The Short Version

The Command Center replaces the scattered spreadsheets, chat threads, and
personal to-do lists we used to run the firm on. One place, one record, one
version of the truth.

For you, day to day, it does three things:

| | |
|---|---|
| **Shows you your work** | Every task assigned to you, what it involves, and where it stands |
| **Lets you move it forward** | Update status, add detail, mark things done |
| **Tells you how we do things** | The Armory — our library of standard procedures and shared assets |

## 1.2 Why It's Built the Way It Is

Digital Point works with corporate clients and government institutions on
security-sensitive systems. That shapes how this platform is built in one
specific way that you'll notice:

> **The system decides what you can see, and it decides at the database — not in
> the screen you're looking at.**

Most software hides things by not showing them. Ours goes further: information
outside your clearance isn't hidden from your screen, it's **never sent to your
computer in the first place.** There is nothing to stumble across.

That design has a practical consequence worth understanding early. **You will
sometimes see less than a colleague sitting next to you, and that is the system
working correctly, not a bug.** If you need something you can't see, the answer
isn't a workaround — it's a two-minute conversation with your department head.

## 1.3 Where You Sit

Digital Point runs three clearance levels. You're **Tier 3**.

| Tier | Who | What they see |
|---|---|---|
| **Tier 1** | Dylan, Duke | Everything |
| **Tier 2** | Rodney, Nadia, Kenneth, Kelvin | Their department, plus firm-wide delivery and finance |
| **Tier 3** | **You** | Your assigned work, and the shared resources everyone uses |

**Tier 3 is not a probationary status and it isn't a comment on your seniority.**
It's the clearance that matches the work. A principal engineer contributing to
delivery sits at Tier 3, and so does a first-week analyst. Access follows the
job, not the person.

## 1.4 What's Live Today

Phase 3 is complete and Phase 4 is underway. We'd rather tell you plainly what
works than let you discover the gaps yourself.

| Feature | Status |
|---|---|
| Sign-in and identity | ✅ Fully live |
| Mission Board — viewing and creating tasks | ✅ Fully live |
| Task status updates | ✅ Live *(see §5.2 for a known issue)* |
| The Armory | ⚠️ Browsable — content still being loaded |
| Direct messages | ⚠️ Interface only, no backend yet — it will show empty |
| Notifications | ⚠️ Same — empty is correct, not broken |
| File uploads | ⛔ Phase 4 |
| Live multi-user updates | ⛔ Phase 4 — refresh to see others' changes |

> **An empty screen in this platform means "there is nothing here," never "this
> failed to load."** We deliberately don't fill blank spaces with sample data.
> If a list is empty, that's the honest answer.

---

# 2 · Signing In

## 2.1 First Sign-In

You'll receive an invitation by email from Rodney or your department head.
Accounts are created for you — **there's no public sign-up page, and that's
deliberate.**

1. Open the invitation and set your password.
2. **Set up two-factor authentication when prompted.** Use an authenticator app rather than SMS.
3. Sign in at the Command Center URL your department head gave you.
4. You'll land on your dashboard, scoped to your clearance and department.

**On passwords:** use a password manager and a long, unique password. Don't
reuse one from anywhere else. If you don't have a password manager, ask Rodney —
the firm will provide one.

## 2.2 How Identity Sync Works

Two separate things have to line up before the Command Center will let you in:

```
   ┌──────────────────────┐        ┌──────────────────────┐
   │   YOUR CREDENTIAL    │        │  YOUR PERSONNEL      │
   │                      │  ───▶  │  RECORD              │
   │  Email, password,    │        │                      │
   │  two-factor code     │        │  Your name, clearance│
   │                      │        │  tier, department    │
   │  "Are you who you    │        │  "What are you       │
   │   say you are?"      │        │   entitled to see?"  │
   └──────────────────────┘        └──────────────────────┘
              │                               │
              └───────────────┬───────────────┘
                              ▼
                    ┌──────────────────┐
                    │  IDENTITY SYNC   │
                    │  Both matched →  │
                    │  you're in       │
                    └──────────────────┘
```

Proving who you are and establishing what you may see are **two separate
checks**, and both run again on every page you load. That's why your clearance
takes effect immediately when it changes — you don't need to sign out and back
in for a new department assignment to apply.

## 2.3 If Your Session Drops

Sessions expire. It's a security feature, not a fault. You'll be returned to the
sign-in page — sign in again and carry on. Nothing you'd saved is lost.

**Sign in again if:**
- You've been idle a while
- You're on a new device or browser
- You've cleared cookies
- You changed your password anywhere

**Tell Rodney immediately if:**
- You're signed out repeatedly over a short period
- You're signed out mid-task, more than once
- You receive a sign-in notification you don't recognise

That last one matters. **A sign-in you didn't perform is the single most
important thing you can report**, and reporting it costs nothing even if it
turns out to be your own phone. Nobody will mind.

## 2.4 The "Identity Sync Failure" Screen

Occasionally you may see a dark screen reading **Identity Sync Failure**.

**What it means:** your credential is valid — you really are signed in — but the
system can't find your personnel record. Usually this follows a database
maintenance window or an account that was only half set up.

**What to do:**

1. Press **Clear Session**. This signs you out properly and returns you to the sign-in page.
2. Sign in again.
3. If you see the same screen a second time, **stop and message Rodney.** Don't keep retrying — your account needs a fix that you can't apply from your side.

**What not to do:** don't clear your browser data, don't try a different browser,
and don't create a second account. None of those help, and the last one creates
work for someone.

> **This screen is the system being careful, not broken.** Rather than guess at
> your clearance when it can't confirm it, the platform stops and says so. Given
> what a wrong guess would mean, we think that's the right behaviour — and you
> should expect the same standard from anything we build for a client.

---

# 3 · Your Desk and the Mission Board

## 3.1 Your Desk

**My Desk** is your default view: the tasks assigned to you, and nothing else.
It's the screen to start the day on and the screen to end it on.

## 3.2 Reading a Task

Every task carries a permanent identifier — `DP-047`, `DP-112`. **Use it.** It's
how the whole firm refers to work: in stand-ups, in commit messages, in
messages to your department head. *"DP-047 is blocked on the client"* is
unambiguous. *"That auth thing"* isn't.

The ID is displayed in a monospaced typeface throughout the platform. That's a
deliberate signal you'll see everywhere: **monospaced type means the value came
from the system and is exact.** Regular type means a human wrote it. Once you
notice the convention you'll read the interface much faster.

Click any ID to copy it. IDs are never reused — `DP-047` means the same task
forever, including after it's closed.

A task card shows:

| Field | Meaning |
|---|---|
| **ID** | Permanent reference |
| **Title** | What it is |
| **Status** | Where it stands (§3.3) |
| **Priority** | Low, Medium, High, Critical |
| **Department** | Which team owns it |
| **Assignee** | Who's doing it |

Click the card to open the **detail drawer** on the right. Descriptions support
Markdown, with a formatting toolbar — and you can always toggle to the raw
source. Design references from Figma embed directly in the drawer, so you can
see the design beside the task rather than in another tab.

## 3.3 Statuses and How to Change Them

Four statuses, one flow:

```
   BACKLOG  ────▶  IN PROGRESS  ────▶  REVIEW  ────▶  DEPLOYED
   not started      being worked      awaiting        done and
                                      a check         shipped
```

**Two ways to change one:**

- **Drag** the card between columns on the board.
- **Open the task** and change the status in the detail drawer.

Both do exactly the same thing. **Use whichever you prefer — and if you use a
keyboard rather than a mouse, the drawer is fully keyboard-operable.** Drag isn't
the only route to anything, by design.

**Move the card when the work moves.** A board that reflects reality is worth
having; one that's updated in a rush before a stand-up isn't. If something's
stuck, move it to Review or leave a comment saying so. **Nobody has ever been
criticised at this firm for flagging a blocker early.**

## 3.4 The Topology View

The Mission Board has a second view: **Topology**, a three-dimensional map of
the work as a constellation of connected nodes.

**What you're looking at:** each node is a task. Connections between nodes show
relationships — parent tasks to sub-tasks, dependencies. Colour indicates status,
using the same four signal colours as the rest of the platform, and every node is
labelled, so you never have to rely on colour alone to read it.

**Why it exists:** the standard board answers *"what am I doing next?"* The
topology view answers *"how does this all hang together?"* — where the clusters
are, what's isolated, what's blocking a lot of other things. It's most useful
when you're planning or trying to understand an unfamiliar area.

**How to use it:** drag to rotate, scroll to zoom, click a node to open its
detail drawer. If the on-screen controls differ from that, trust the screen and
tell us.

**Two honest caveats:**

- **The standard board is authoritative.** Topology is a way of looking at the same data. If they ever disagree, believe the board and report it.
- **If you have any sensitivity to motion**, turn on "reduce motion" in your operating system's accessibility settings. The platform respects it and the view will stop moving on its own. You should never be moved by a screen you didn't ask to move. The standard board is always available and loses you nothing.

## 3.5 What You Can and Can't See

You'll see:

- ✅ Tasks assigned to you
- ✅ Tasks in your department, depending on how your department head has scoped things
- ✅ The Armory
- ✅ Your own profile

You won't see:

- ❌ Other departments' internal work
- ❌ Financial records — invoices, expenses, budgets
- ❌ The Executive Vault

**On the Executive Vault:** it holds board-level material — client commercial
terms, treasury position, compliance records. It isn't hidden from you in the
sense of being tucked away; **the system doesn't send it to your computer at
all.** You won't find it in a menu because, for your account, it doesn't exist.

That's the same architecture we build for clients handling regulated data, and
we hold ourselves to it because it would be strange not to.

**If you need something you can't see, ask your department head.** Access is
granted, not worked around. Nobody will think less of you for asking — and if it
turns out you should have had it all along, that's a scoping fix we want to know
about.

---

# 4 · The Armory

## 4.1 What It Is

The Armory is the firm's knowledge vault: how we do things, and the assets we
share. Two sections.

**Knowledge Vault** — standard operating procedures. Deployment runbooks, design
guidelines, data-handling protocols, communication standards. When you're unsure
how Digital Point does something, look here before asking. When you've worked it
out, tell your department head so we can write it down.

**Shared Assets** — logos, templates, brand files, reusable components.

## 4.2 Using It

Open **Armory** from the sidebar and search or browse by department. Documents
open in the reading view; assets can be previewed and downloaded.

**Search works on content, not just titles.** You don't need to know a document's
name — describe what you're trying to do.

## 4.3 Clearance in the Armory

Some documents are Tier 1 or Tier 2 only. They won't appear in your search
results, and that's correct rather than a search failure. **The clearance check
runs before the search, not after** — so restricted material isn't filtered out
of your results; it was never in scope.

You'll never be shown a document you can't open, and you'll never see a
frustrating "access denied" wall. Things either exist for you or they don't.

## 4.4 Current State

**The Armory's content is still being loaded.** The interface works; the library
is being filled through Phase 4, starting with the firm's foundational
procedures. If you search for something and find nothing, it very likely isn't
there yet.

**Tell your department head what you looked for and didn't find.** That list is
genuinely the best guide we have to what to write next.

---

# 5 · When Something Looks Wrong

## 5.1 How to Report

Message Rodney, or your department head, with:

1. **The task ID** if there is one — `DP-047`
2. **What you were doing** — "dragged it from In Progress to Review"
3. **What you expected**
4. **What happened instead**
5. **A screenshot** if you can

That's it. **We would much rather have five reports of the same thing than none,
and you will never be told you should have worked it out yourself.** A platform
this young stays reliable because people mention things.

## 5.2 A Known Issue — Please Report Sightings

**Occasionally a newly created task doesn't reappear after a page refresh.**

We know about this. The cause has been identified and a fix is scheduled for
Phase 4.

**If it happens:**

1. Refresh once. It often comes straight back.
2. If it doesn't, **don't create the task again** — you'll end up with duplicates.
3. Send Rodney the title and roughly when you created it. The record still exists in the database and can be recovered.

**Please do report it even though we know about it.** Knowing which tasks were
affected is what lets us recover them.

## 5.3 Report Immediately

Some things go straight to Rodney or your department head, without waiting:

- A sign-in you didn't perform
- Being signed out repeatedly
- **Seeing data you don't think you should have access to** — financial records, another department's work, anything from the Executive Vault
- An email asking for your Command Center password *(nobody at Digital Point will ever ask for it)*
- A lost or stolen laptop or phone with your account signed in

> **On the third item especially.** If you ever see something that looks above
> your clearance, tell us straight away. **You will not be in trouble.** You'll
> have found something genuinely important, and you'll have our thanks — we would
> vastly rather hear it from you than from a client.

---

# 6 · Your Responsibilities

Short, and none of it onerous.

## 6.1 Please Do

- ✅ **Use two-factor authentication.** Non-negotiable, and it takes thirty seconds.
- ✅ **Use a unique password**, kept in a password manager.
- ✅ **Lock your screen** when you step away.
- ✅ **Keep the board honest.** Move cards when work moves.
- ✅ **Ask when you're unsure.** Every time.
- ✅ **Report anything odd**, however small it seems.

## 6.2 Please Don't

- ❌ **Share your account.** If someone needs access, they get their own — it's a five-minute request. Shared accounts make it impossible to tell who did what, which matters more than the inconvenience it saves.
- ❌ **Put client credentials in the Command Center.** Not in a task, not in a description, not in a comment. Client secrets have their own handling process — ask your department head.
- ❌ **Paste client data into external AI tools**, including this class of assistant, without written authorisation naming the specific service. This is a contractual obligation, not a preference.
- ❌ **Screenshot Command Center content into external channels.** Personal WhatsApp, personal email, public repositories.
- ❌ **Try to reach data outside your clearance.** If you're curious about how the access control works, ask Rodney — genuinely, he'd enjoy the conversation. Probing it quietly looks identical to an attack in our monitoring, and that's an uncomfortable conversation neither of us wants.

## 6.3 Why We Ask

Digital Point holds client systems, architecture documents, and security
findings. That makes us a more attractive target than most of our clients
individually — one successful attack on us is a route into every engagement we
hold.

**None of that is your burden to carry.** It's the reason the rules above exist,
and the reason they're short: they're the small number of things that actually
matter, rather than a long list nobody reads.

Use two-factor. Don't share your account. Ask when you're unsure. That's most of
it.

---

# Quick Reference

```
╔══════════════════════════════════════════════════════════════════════╗
║  DIGITAL POINT COMMAND CENTER — TIER 3 QUICK REFERENCE               ║
╠══════════════════════════════════════════════════════════════════════╣
║  GETTING IN                                                          ║
║   Signed out?  ............  Sign in again. Normal. Nothing lost.    ║
║   "Identity Sync Failure"..  Press Clear Session → sign in.          ║
║                              Twice in a row → message Rodney.        ║
║                                                                      ║
║  DAILY USE                                                           ║
║   Your work  ..............  My Desk                                 ║
║   Move a task  ............  Drag the card, or use the detail drawer ║
║   Refer to a task  ........  Always by ID — DP-047                   ║
║   Find a procedure  .......  Armory → search by what you're doing    ║
║   See someone's change  ...  Refresh (live updates land in Phase 4)  ║
║                                                                      ║
║  READING THE INTERFACE                                               ║
║   Monospaced type  ........  A system value. Exact. Copyable.        ║
║   Regular type  ...........  Written by a person.                    ║
║   An empty list  ..........  There is nothing there. Not an error.   ║
║                                                                      ║
║  TELL SOMEONE NOW                                                    ║
║   ▸ A sign-in you didn't perform                                     ║
║   ▸ Repeated unexpected sign-outs                                    ║
║   ▸ Data above your clearance  (you will NOT be in trouble)          ║
║   ▸ Anyone asking for your password  (we never will)                 ║
║   ▸ Lost or stolen device                                            ║
║                                                                      ║
║  WHO TO ASK                                                          ║
║   Something broken  .......  Rodney (Software)                       ║
║   Access you need  ........  Your department head                    ║
║   How we do something  ....  Armory first, then your dept head       ║
║   Anything security  ......  Rodney or Duke. Always. No filter.      ║
╚══════════════════════════════════════════════════════════════════════╝
```

---

# Glossary

| Term | Meaning |
|---|---|
| **Clearance / Tier** | The level that determines what the system shows you. You're Tier 3. |
| **Command Center** | This platform. Also "Mission Control Panel." |
| **Detail drawer** | The panel that slides in from the right when you open a task. |
| **Identity Sync** | The two-part check — who you are, and what you may see — that runs on every page load. |
| **Mission Board** | The firm-wide task board. |
| **My Desk** | Your personal view — your assigned work only. |
| **Task ID** | The permanent reference for a task, e.g. `DP-047`. Never reused. |
| **The Armory** | The knowledge vault: procedures and shared assets. |
| **Topology view** | The 3D map of tasks and their relationships. |

---

## Document Control

| Rev | Date | Author | Change |
|---|---|---|---|
| 1.0 | 2026-08-03 | Comms & PR, with Software | Initial issue for Phase 3 Tier 3 onboarding. |

**Questions about this manual:** Nadia (Comms & PR).
**Questions about the platform:** Rodney (Software).
**Anything security-related:** Rodney or Duke, always, without hesitation.

---

*Digital Point — Ask when you're unsure. Every time. That's the whole rule.*
