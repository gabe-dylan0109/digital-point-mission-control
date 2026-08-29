# Cyber Intelligence & Incident Response Protocol

**Digital Point — Executive Operations / Tier 1 Command Authority**

---

| Field | Value |
|---|---|
| **Document ID** | `DP-SOP-EXEC-001` |
| **Revision** | **`2.0` — scope expansion. Rev 1.0 content preserved in full.** |
| **Department** | Executive Operations |
| **Classification** | 🔴 **RESTRICTED — TIER 1 ONLY.** Executive Vault. Not for Tier 2 or Tier 3 distribution. |
| **Owner** | Gabriel Dylan Owusu Afriyie — Co-Founder & Executive Director | | Duke Xorlali Hanyabui — Co-Founder & Executive Director |
| **Approver** | Duke Xorlali Hanyabui — Co-Founder & Executive Director || Gabriel Dylan Owusu Afriyie — Co-Founder & Executive Director |
| **Applies To** | All Digital Point systems, client engagements, and personnel |
| **Function** | Founders' Command — command, ingestion & delegation, assurance, offensive assurance, incident command |
| **Parent Document** | `DP-SOP-ENG-001` — protocols inherited by reference, not restated |
| **Review Cadence** | Quarterly, and within 5 working days of any SEV-1 |

> **Inheritance.** The Strict Isolation Doctrine, the Stop-Loss Clause, and the
> Execution Contract (`DP-SOP-ENG-001`, Part I) are in full force throughout this
> document. Incident response does **not** suspend them. The most common way a
> containable incident becomes an unrecoverable one is an engineer under pressure
> guessing at a schema, escalating to the service role key "just to check
> something," or rewriting a policy file from memory at 02:00. **Pressure is
> precisely when the protocols matter most.**

> **Authority.** `DP-SOP-ENG-001` § Part X hands control to this document the
> moment a SEV-1 is declared. From declaration to formal stand-down, the
> Incident Commander named in §2.3 outranks normal reporting lines, including
> departmental heads.

---

## Revision 2.0 — Scope Expansion

> **This revision ADDS. It does not remove.** Every playbook, matrix, table,
> rule, and threat from Revision 1.0 is preserved verbatim. Nothing in Parts I
> through X has been deleted, summarised, or softened.

Revision 1.0 governed Executive Operations as an **incident and assurance**
function. Revision 2.0 states the fuller and more accurate position: Executive
Operations is the **Founders' Command** — the central command of Digital Point,
responsible for running the company, ingesting and architecting client
engagements, delegating scoped work to the four departments, and personally
executing the audits and offensive engagements the firm sells.

| Added in Rev 2.0 | |
|---|---|
| **Part 0** | The Founders' Command — mandate, dual-key division, operational tempo, and the constraints that bind Tier 1 more tightly than anyone else |
| **§4.0, §4.7–4.9** | The Operator Doctrine — Duke and Dylan execute audits personally; execution model; client infrastructure audits; the self-audit problem |
| **§7.0, §7.6–7.9** | The Red Team Charter — Executive Ops as the internal Red Team; operating model; internal red teaming; the purple team loop; operator and tooling governance |
| **Part XI** | Project Ingestion & Task Delegation — the pipeline from client signal to engagement close |
| **Appendices E–G** | Engagement Intake Record · Task Delegation Contract · Audit & Red Team Execution Log |

**Unchanged and still in force:** the architectural threat model (Part I), the
incident response lifecycle (Part II), all five containment playbooks (Part III),
audits A-1 through A-8 and their checklists (Part IV §4.1–4.6), forensic log
analysis (Part V), the client data handling doctrine (Part VI), the penetration
testing authorization gate and its prohibitions (Part VII §7.1–7.5), the OSINT
playbook (Part VIII), notification and regulatory obligations (Part IX),
post-incident review (Part X), and Appendices A–D.

---

## Table of Contents

- [Part 0 — The Founders' Command](#part-0--the-founders-command)
- [Part I — Architectural Threat Model](#part-i--architectural-threat-model)
- [Part II — Incident Response Lifecycle](#part-ii--incident-response-lifecycle)
- [Part III — Containment Playbooks by Incident Class](#part-iii--containment-playbooks-by-incident-class)
- [Part IV — IT Auditing Directives](#part-iv--it-auditing-directives)
- [Part V — Forensic Log Analysis](#part-v--forensic-log-analysis)
- [Part VI — Client Data Handling Doctrine](#part-vi--client-data-handling-doctrine)
- [Part VII — Penetration Testing: Rules of Engagement](#part-vii--penetration-testing-rules-of-engagement)
- [Part VIII — OSINT Playbook](#part-viii--osint-playbook)
- [Part IX — Notification & Regulatory Obligations](#part-ix--notification--regulatory-obligations)
- [Part X — Post-Incident Review](#part-x--post-incident-review)
- [Part XI — Project Ingestion & Task Delegation](#part-xi--project-ingestion--task-delegation)
- [Appendices](#appendix-a--war-room-card)

---

# Part 0 — The Founders' Command

> **Executive Operations is not a department. It is the command function of
> Digital Point.**

Every other department at this firm executes within a discipline. Executive
Operations sets the discipline, sets the tempo, and — critically — **executes
alongside them.** Dylan and Duke are not a governance layer sitting above the
work. They are the two most senior operators in the company, and this document
governs everything they do in that capacity.

## 0.1 The Five Standing Functions

| # | Function | Governed by |
|---|---|---|
| **F-1** | **Command** — setting operational tempo, priority, and standard across all four departments | Part 0 |
| **F-2** | **Ingestion & Delegation** — receiving client engagements, architecting the solution, decomposing it, and issuing scoped work to Software, Design, Comms & PR, and Data | **Part XI** |
| **F-3** | **Assurance** — executing IT audits personally, against our own infrastructure and our clients' | **Part IV** |
| **F-4** | **Offensive Assurance** — acting as the firm's internal Red Team against client infrastructure and our own systems | **Part VII** |
| **F-5** | **Incident Command** — assuming control the moment a SEV-1 is declared | Parts II–III, IX–X |

Functions F-1 through F-4 are the ordinary week. F-5 is the exception that
suspends the other four.

## 0.2 The Operator Principle

> **We do not commission the audit. We run it.
> We do not approve the test plan. We execute against it.
> We do not review the architecture. We draw it.**

This is not a statement of preference. It is a structural decision with three
consequences the firm depends on:

**1. A delegated audit reports what the delegate was comfortable reporting.**
Assurance performed by someone whose standing depends on the result is
compromised before it begins. When the two people who own the company are the
ones in the terminal, there is nobody the finding can be softened for.

**2. Command that has not touched the system cannot calibrate the work.** A
decomposition written by someone who has never queried the client's database
produces tasks that are plausible and wrong. Delegation quality is downstream of
operator competence, and operator competence decays the moment it stops being
exercised.

**3. It is what we sell.** Digital Point's proposition to a government
institution is not that we employ people who can secure their systems — it is
that the founders will be in the room. That claim has to be true, and Parts IV
and VII are where it is made true.

## 0.3 The Dual-Key Division

Neither founder operates alone on anything consequential. The division below is
about **primary ownership**, not exclusivity — both hold full Tier 1 clearance
and either may execute any function.

| Domain | Primary | Second |
|---|---|---|
| Client relationship, commercial terms, engagement acceptance | **Dylan** | Duke |
| Solution architecture, technical feasibility, decomposition | **Duke** | Dylan |
| IT audit execution — infrastructure, access control, data | **Duke** | Dylan |
| IT audit execution — process, governance, contractual compliance | **Dylan** | Duke |
| Red Team operational command | **Duke** | Dylan |
| Red Team authorization and client legal interface | **Dylan** | Counsel |
| Incident Command | **Duke** | Dylan |
| Regulatory, legal, and external notification authority | **Dylan** | Counsel |
| Department tasking and delivery tempo | **Dylan** | Rodney |
| Engineering standard and technical veto | **Duke** | — |

**The dual-key rule.** Four classes of action require **both** founders,
recorded in writing:

- 🔑 Accepting or declining a client engagement above the standing threshold
- 🔑 Any production schema migration (`DP-SOP-ENG-001` Q-5)
- 🔑 Any Red Team engagement authorization, internal or external
- 🔑 Any change to a Tier 1 population or clearance assignment

## 0.4 Operational Tempo

Command is exercised on a fixed rhythm. **The rhythm is the mechanism** — a
firm that reviews delivery when someone remembers to is not being commanded, it
is drifting.

| Cadence | Forum | Owner | Output |
|---|---|---|---|
| **Daily** | Executive sync — 20 minutes, standing | Dylan + Duke | Priority calls, blockers cleared |
| **Weekly** | Command Review — all four department heads | Dylan | Delivery status, re-tasking, escalations |
| **Weekly** | Findings triage — open `DP-FIND-*` register | Duke | Severity re-rating, owner reassignment |
| **Fortnightly** | Engagement pipeline review | Dylan | Intake decisions, capacity allocation |
| **Monthly** | Audit cycle execution (A-1 → A-4) | Duke | Evidence packs filed |
| **Quarterly** | Full audit cycle (A-5 → A-7), doctrine review | Both | Amendments to this document |
| **Semi-annual** | Red Team exercise against our own estate | Duke | Report to Dylan; findings registered |

## 0.5 The Constraint That Survives

> **"Founders' Command" is a description of responsibility, not a grant of
> exemption.**

Expanding executive scope without expanding executive constraint is how
organisations produce the failures they are least equipped to detect. Four rules
bind Dylan and Duke **more** tightly than anyone else at this firm, precisely
because nobody is positioned to enforce them from above:

| # | Binding rule |
|---|---|
| **B-1** | **The three protocols apply in full.** The Strict Isolation Doctrine, the Stop-Loss Clause, and the Execution Contract are not waivable by seniority. A founder who guesses at a schema under time pressure has done more damage than a contributor who does, because nobody will question it. |
| **B-2** | **Every founder action is logged to the same forensic audit trail as everyone else's.** Tier 1 is not exempt from `DP-FIND-10`'s remediation; it is the population that most requires it. An audit trail that excludes the two people with unrestricted access is not an audit trail. |
| **B-3** | **Neither founder audits their own work.** Duke's infrastructure changes are audited by Dylan or externally. Dylan's process and governance decisions are audited by Duke or externally. Where both were involved, the audit is external. See §4.9. |
| **B-4** | **The service role key is not a founder convenience.** `DP-SOP-ENG-001` §3.3 confines it to an audited module. Tier 1 clearance is exercised through the tier model, not around it. |

**B-3 is the one most easily eroded**, because it is always faster to check your
own work. The rule exists because the failure it prevents — a founder validating
a decision they made, and finding it sound — is invisible from the inside by
definition.

---

# Part I — Architectural Threat Model

Generic incident response templates fail because they are written against an
imagined architecture. This section states, without euphemism, what an attacker
against Mission Control Panel actually gets to work with.

## 1.1 The Four Structural Realities

**Reality 1 — `NEXT_PUBLIC_SUPABASE_ANON_KEY` is public. Permanently.**

Next.js inlines it into the client bundle at build time. Every user, every
visitor, every scraper has it. Rotating it does not remove it from bundles
already deployed. This is not a flaw — it is the designed behavior of the
Supabase architecture.

**The consequence is total: any actor holding that key can issue arbitrary
PostgREST requests against every table in `public`.** They do not need the
frontend. They do not need a Digital Point laptop. They need `curl`.

**Reality 2 — Row Level Security is the only enforcement boundary.**

`Sidebar.tsx`'s conditional nav render, `DashboardShell.tsx`'s view gate,
`lib/data.ts`'s `selectVisibleTasks` — these are **user experience**. They are
suggestions to a cooperative browser. A hostile client ignores all three.

When an RLS policy is missing, mis-scoped, or asymmetric across
SELECT/INSERT/UPDATE/DELETE, **there is nothing behind it.** The layered L1/L2/L3
model in `DP-SOP-ENG-001` §6.1 buys detection and friction. It does not buy
security.

**Reality 3 — `SUPABASE_SERVICE_ROLE_KEY` renders the entire tier model inert.**

One credential nullifies `is_finance_authorized()`, every policy, the whole tier
column, and every control in this document. There is no partial compromise of
the service role key. Exposure is total exposure.

**Reality 4 — Server Actions are public POST endpoints.**

`createTask`, `updateTaskStatus`, `fetchTasks`, `fetchAssignableProfiles` compile
to publicly addressable routes. They are invocable with arbitrary arguments by
any authenticated user, from outside the application entirely.

## 1.2 Attack Surface Register

| # | Surface | Exposure | Primary Control | Current Confidence |
|---|---|---|---|---|
| `AS-1` | PostgREST `/rest/v1/*` with anon key | 🌐 Internet-facing, unauthenticated key | RLS policies | 🔴 **Low** — `DP-FIND-04` open |
| `AS-2` | Supabase Auth (`/auth/v1/*`) | 🌐 Internet-facing | Password policy, MFA, rate limits | 🟠 Unverified |
| `AS-3` | Server Action endpoints | 🌐 Internet-facing, session-gated | Server-side identity re-resolution | 🟠 Partial |
| `AS-4` | Service role key | 🔒 Server-only | Vercel env scoping, `server-only` guard | 🟡 Procedural |
| `AS-5` | Vercel Preview deployments | 🌐 Unauthenticated URLs, shared in Slack | Per-environment secret scoping | 🟡 Procedural |
| `AS-6` | npm dependency tree | 📦 Supply chain | `npm ci`, lockfile discipline, audit | 🟠 No automated scanning |
| `AS-7` | Migration path (`supabase db push`) | 💣 Destructive | Quarantine protocol, dual auth | 🔴 **`DP-FIND-01` armed** |
| `AS-8` | Engineer endpoints / laptops | 💻 Physical + credential | Disk encryption, MFA, offboarding | 🟡 Procedural |
| `AS-9` | Client data held during engagements | 📁 Contractual + regulatory | Part VI doctrine | 🟡 Procedural |

## 1.3 Adversary Profiles

| Profile | Capability | Most Likely Objective | Detection Difficulty |
|---|---|---|---|
| **Opportunistic scanner** | Automated; harvests anon keys from public bundles, probes for open tables | Bulk data scrape | Low — high request volume |
| **Competitor / commercial** | Targeted; interested in `invoices`, `project_budgets`, `client deals` | Commercial intelligence | Moderate |
| **Malicious insider (Tier 2/3)** | Holds valid credentials, knows the architecture, knows where the gaps are | Financial data, Executive Vault, privilege escalation | 🔴 **High** — traffic looks legitimate |
| **Client-adjacent threat actor** | Targets Digital Point as a route into a client environment | Supply-chain pivot | 🔴 **High** — highest consequence |
| **Nation-state / advanced** | Full spectrum | Government-institution client work | Very high |

> **The insider is the design case.** Digital Point's tier model exists because
> the realistic threat is not an anonymous stranger — it is an authenticated
> Tier 3 contributor issuing a direct PostgREST call against `invoices` from
> their own laptop, using the anon key that ships in every bundle. Every control
> in this document is designed to be meaningful against an actor who is
> *supposed* to be inside the system.

---

# Part II — Incident Response Lifecycle

```
   DETECT  ──▶  DECLARE  ──▶  CONTAIN  ──▶  PRESERVE  ──▶  ERADICATE  ──▶  RECOVER  ──▶  LEARN
     │            │             │             │              │              │            │
   §2.1         §2.2/2.3      §2.4          §2.5          Part III       §2.6         Part X
                                            ▲
                              ┌─────────────┴──────────────┐
                              │ EVIDENCE IS PRESERVED       │
                              │ BEFORE ERADICATION.         │
                              │ THIS ORDER IS NOT OPTIONAL. │
                              └─────────────────────────────┘
```

## 2.1 Detection — Standing Tripwires

An incident that is never detected is not an incident that did not happen.

| Tripwire | Signal | Cadence | Severity if Triggered |
|---|---|---|---|
| `TW-01` | **R-05 probe returns rows** — Tier 3 token reads `invoices` | Every deploy + daily automated | 🔴 **SEV-1** |
| `TW-02` | Financial table row count drops unexpectedly | Daily | 🔴 SEV-1 |
| `TW-03` | Any `public.profiles.tier` value changes outside a provisioning flow | Real-time trigger | 🔴 SEV-1 |
| `TW-04` | Anomalous PostgREST request volume from a single token | Continuous | 🟠 SEV-2 → investigate |
| `TW-05` | Authentication failures exceeding baseline for one account | Continuous | 🟠 SEV-2 |
| `TW-06` | Sign-in from an unexpected geography or ASN | Continuous | 🟠 SEV-2 |
| `TW-07` | `RBAC_VIOLATION` audit entry emitted (per `DP-SOP-ENG-001` §6.2) | Real-time | 🟠 SEV-2 |
| `TW-08` | Any `DROP`, `TRUNCATE`, or `ALTER POLICY` in Postgres logs | Real-time | 🔴 SEV-1 |
| `TW-09` | Service role key string appears in any bundle, log, repo, or paste | Continuous | 🔴 SEV-1 |
| `TW-10` | Deployment to production outside the authorized window | Real-time | 🟠 SEV-2 |

> **Standing gap.** Tripwires `TW-01` through `TW-10` are specified here but are
> **not yet automated**. Until they are, detection depends on the deploy-time
> checks in `DP-SOP-ENG-001` §6.4 and on human observation. Logged as
> `DP-FIND-08`. This is the single highest-leverage security investment
> available to the pod.

## 2.2 Severity Classification

Inherited from `DP-SOP-ENG-001` § Part X, with breach-specific definitions:

| Severity | Definition | Declaration Authority | Clock |
|---|---|---|---|
| **SEV-1** | Confirmed or suspected unauthorized access to data; RLS bypass; credential compromise; destructive DDL executed; **any client data involvement** | Any engineer may declare. **Nobody may downgrade except the CTO.** | Immediate |
| **SEV-2** | Production unavailable; failed attack with no evidence of success; single-account compromise contained | Rodney or above | 15 min |
| **SEV-3** | Security defect found with no evidence of exploitation | Rodney | 24h |
| **SEV-4** | Hardening opportunity; audit finding; policy drift | Any | Next sprint |

> **The asymmetry is deliberate.** Any engineer can pull the alarm. Only the CTO
> can stand it down. A false SEV-1 costs an hour of disruption. A SEV-1
> suppressed because a junior engineer did not want to look alarmist costs the
> company.

## 2.3 Roles — Activated at Declaration

| Role | Default Holder | Authority |
|---|---|---|
| **Incident Commander (IC)** | Duke (CTO) | Sole decision authority for the incident's duration. Outranks all normal lines. Does **not** perform hands-on technical work. |
| **Technical Lead** | Rodney (Head of Software) | Executes containment. Reports to IC. |
| **Forensic Recorder** | Kelvin (Head of Data) | Maintains the timeline and evidence chain. **Touches nothing.** Observes and records only. |
| **Communications Lead** | Nadia (Head of Comms & PR) | All external messaging. Operates under `DP-SOP-PR-001`. |
| **Executive Sponsor** | Dylan (Executive Director) | Client, regulatory, and legal authority. Sole approver of external notification. |

**Deputies.** If the default holder is unreachable within 15 minutes, the role
passes down the tier: Duke → Dylan → Rodney. The IC role is **never** vacant
during an active incident.

**Separation of duties.** The Technical Lead does not record the timeline. The
Forensic Recorder does not touch systems. This separation is what makes the
evidence pack defensible to a client, a regulator, or an insurer.

## 2.4 Containment — First 15 Minutes

> ### 🛑 THE FIRST RULE
>
> **CONTAIN. DO NOT DIAGNOSE.**
>
> Diagnosis while an attacker retains access extends the breach. Understanding
> *why* is a Part X activity. Stopping the bleeding is now.

**T+0 → T+5 — Declare and assemble**

- [ ] Declare in the incident channel. State severity. Do not hedge.
- [ ] IC assumes command explicitly and in writing: *"IC is <name>, timestamp <t>."*
- [ ] Forensic Recorder opens the timeline log. Every action from here is recorded.
- [ ] **Nobody touches a production system without IC authorization.**

**T+5 → T+15 — Sever access**

Execute in this order, per incident class (Part III):

- [ ] Revoke the compromised credential
- [ ] Terminate active sessions for affected identities
- [ ] If uncertain of scope: **roll back the application** (`DP-SOP-ENG-001` §9.2)
- [ ] If destructive DDL is suspected: **STOP ALL WRITES immediately**

**Prohibited during containment:**

- ❌ Deleting logs, rows, or objects "to clean up"
- ❌ Rebooting or redeploying before evidence capture
- ❌ Running exploratory queries against production with the service role key
- ❌ Contacting clients, press, or anyone external — **that is the Comms Lead's
  role, under `DP-SOP-PR-001`, with Executive Sponsor approval**
- ❌ Discussing the incident in any channel not designated by the IC

## 2.5 Evidence Preservation — Before Eradication

> **Once you rebuild, the evidence is gone.** A restored database, a redeployed
> bundle, and a rotated key are three destroyed crime scenes. Capture first.

**Minimum evidence pack — captured before any remediation:**

- [ ] Full export of Supabase `auth_logs`, `postgres_logs`, `edge_logs` for the
      incident window **plus 72 hours preceding** (retention is short — see §5.2)
- [ ] Vercel deployment logs and the deployment ID list
- [ ] Current `pg_policies` snapshot for all of `public`
- [ ] Current `pg_proc` definitions for all `SECURITY DEFINER` functions
- [ ] Row counts and, where feasible, a full snapshot of affected tables
- [ ] Git log and the exact commit SHA deployed at incident time
- [ ] Screenshots of any anomaly observed (timestamped, unedited)
- [ ] The complete IC timeline log

**Chain of custody.** Every artifact records: what, when captured, by whom, from
which system, and a SHA-256 hash of the file. Stored in the Executive Vault
under `EX-INCIDENT-<id>`. Tier 1 access only.

```bash
# Evidence hashing — run at capture time, never retroactively.
sha256sum evidence/*.json evidence/*.log > evidence/MANIFEST.sha256
# Record the manifest hash itself in the timeline log, in-line.
sha256sum evidence/MANIFEST.sha256
```

## 2.6 Recovery Criteria

Service is restored only when **all** are true:

- [ ] Root cause identified — not merely a plausible theory
- [ ] The specific vulnerability is closed and verified closed
- [ ] All potentially compromised credentials rotated
- [ ] Full RBAC verification matrix (`DP-SOP-ENG-001` §6.4) passes, **all 11 rows**
- [ ] R-05 confirmed returning `[]` against production
- [ ] Evidence pack complete and hashed
- [ ] IC issues an explicit, written stand-down

**A stand-down is never implied by the passage of time.**

---

# Part III — Containment Playbooks by Incident Class

## IR-A — Service Role Key Exposure

**Trigger:** key found in a bundle, log, repository, screenshot, ticket, agent
prompt, chat message, or third-party service.

**Severity: SEV-1. Always. There is no minor version of this.**

Assume total compromise of every table in `public` from the moment of exposure.
RLS did not apply. The tier model did not apply. Nothing in this document
applied.

```
T+0    Declare SEV-1. IC assumes command.
T+2    Supabase Dashboard → Project Settings → API → reveal current service_role
       key → CAPTURE THE VALUE for log correlation, then immediately:
T+3    ROTATE the service role key (JWT secret rotation invalidates it).
       ⚠ This invalidates ALL existing JWTs — every user is signed out.
       That is the correct outcome. Accept the disruption.
T+5    Update Vercel Production + Staging env vars with the new key.
       Preview MUST NOT receive it (DP-SOP-ENG-001 §2.2).
T+8    Redeploy so the new value is live.
T+10   CAPTURE EVIDENCE (§2.5) before further remediation.
T+15   Forensic sweep: identify every request made with the old key during the
       exposure window (see Appendix B, query FQ-04).
T+30   Determine exposure window: when did the key first become reachable?
       Git history, bundle build dates, log timestamps.
T+60   Assess data accessed. If any client data is in scope → Part IX.
```

**Post-containment:** determine *how* it leaked, and close that path. A rotated
key that leaks the same way in six weeks is not a resolved incident.

---

## IR-B — RLS Bypass / Cross-Tier Data Exposure

**Trigger:** R-05 returns rows; a Tier 2 or Tier 3 account reads data outside its
clearance; a policy is found missing or asymmetric.

**Severity: SEV-1.**

```
T+0    Declare. IC assumes command.
T+2    Identify the affected table(s). Do NOT drop or alter policies yet —
       the current policy state IS evidence.
T+3    SNAPSHOT pg_policies for the entire public schema (Appendix B, FQ-01).
T+5    CONTAIN by the least destructive sufficient means, in this order:
         a) Apply a restrictive policy that denies the exposed access path
         b) If (a) is uncertain → REVOKE anon/authenticated grants on the table
         c) If still uncertain → take the application offline (Vercel rollback)
       Prefer (a). Escalate only if (a) cannot be applied with confidence.
       ⚠ STOP-LOSS APPLIES: if you cannot write the correct policy with
       certainty, do NOT guess. Escalate to (b). A brief outage is
       recoverable. A wrong policy that appears to fix it is not.
T+10  CAPTURE EVIDENCE. Full log export.
T+20  Determine exploitation: was the gap merely present, or was it USED?
       This distinction drives Part IX notification obligations entirely.
T+45  Reconstruct: which rows, which identities, which time window.
```

**Reference containment (specification only — Protocol 1, F-3 applies):**

```sql
-- EMERGENCY DENY. Applied only under IC authorization.
-- A RESTRICTIVE policy ANDs with all permissive policies — it cannot be
-- satisfied by any other policy granting access. This is the correct
-- primitive for emergency containment: additive lockdown, no existing
-- policy destroyed, therefore no evidence destroyed.
CREATE POLICY "incident_<id>_emergency_deny" ON public.<table>
  AS RESTRICTIVE
  FOR ALL
  TO authenticated
  USING (false);

-- Nuclear option if the above cannot be reasoned about with confidence.
-- Removes the table from PostgREST's reach entirely.
REVOKE ALL ON public.<table> FROM anon, authenticated;
```

**Standing exposure.** `DP-FIND-04` — `public.tasks` RLS is not confirmed
symmetric across SELECT/INSERT/UPDATE. The README documents the observable
symptom: *tasks appearing to save but not reappearing after a refresh.* That
symptom is consistent with an INSERT policy permitting a write that the SELECT
policy then refuses to return. **The same asymmetry class, inverted, is a read
exposure.** This is not theoretical for this codebase — it is an open finding.

---

## IR-C — Credential Compromise / Account Takeover

**Trigger:** anomalous sign-in geography, impossible-travel pattern, user reports
unrecognized activity, laptop lost or stolen.

**Severity: SEV-1 if Tier 1 or Tier 2. SEV-2 if Tier 3 and contained.**

```
T+0    Declare.
T+2    Terminate ALL sessions for the affected identity (Appendix B, FQ-06).
T+3    Force password reset. Require MFA re-enrolment.
T+5    If Tier 1 or Tier 2: assume the Executive Vault and/or financial data
       were reachable. Escalate scope accordingly.
T+8    CAPTURE EVIDENCE — full auth_logs for the identity, 30-day lookback.
T+15   Audit every action taken by that identity during the suspect window:
         - Tasks created, modified, deleted
         - Financial rows read or written
         - Any profiles.tier modification (privilege escalation attempt)
T+30   Verify no persistence was established: new profiles rows, tier changes,
       new API keys, altered policies, added SECURITY DEFINER functions.
```

> **Privilege escalation is the tell.** An attacker who compromises a Tier 3
> account and knows this architecture will attempt `UPDATE public.profiles SET
> tier = 1 WHERE id = auth.uid()`. Test R-08 exists specifically to prove that
> path is closed. Verify it explicitly during every IR-C.

---

## IR-D — Destructive Schema Execution

**Trigger:** `DROP SCHEMA`, `DROP TABLE`, or `TRUNCATE` observed in Postgres
logs; tables missing; mass data loss.

**Severity: SEV-1. Highest urgency in this document.**

> 🔴 **Named standing hazard.** `99999999999999_master_schema_reset.sql`
> (`DP-FIND-01`) begins with `DROP SCHEMA public CASCADE;` and sorts **last** in
> lexical migration order. Any `supabase db push` executes it as the final act
> against the target project. If IR-D fires, **this file is the first suspect.**

```
T+0    STOP ALL WRITES. Take the application offline immediately —
       Vercel rollback, or disable the deployment entirely.
       Every second of continued writes narrows the PITR recovery target.
T+1    Declare SEV-1. IC assumes command. Executive Sponsor notified.
T+2    Supabase Dashboard → Database → Backups → confirm PITR window coverage.
       DO NOT restore yet. Determine the exact pre-execution timestamp first.
T+5    Identify the execution timestamp from postgres_logs (Appendix B, FQ-03).
T+8    CAPTURE EVIDENCE of the current (damaged) state before restoring —
       the post-damage state is itself forensic material.
T+15   Restore via PITR to the timestamp immediately preceding execution.
T+30   Verify restoration: row counts, RLS policies present, tier values intact.
T+45   ⚠ CRITICAL — VERIFY RLS POSTURE POST-RESTORE. Run the full RBAC matrix.
       If the reset file executed, financial tables may now carry
       `authenticated_full_access` instead of `is_finance_authorized()`.
       Restoration of DATA does not guarantee restoration of POLICY.
T+60   Re-run R-05 explicitly. Must return [].
```

**Secondary exposure.** If the reset file executed even briefly, **every Tier 3
contributor had full read/write access to `invoices`, `expenses`, and
`project_budgets` for the duration.** That is a data exposure event
independently of the data loss, and it triggers Part IX on its own merits.

**Immediate preventive action — execute today, not during an incident:**

```bash
mkdir -p supabase/migrations/_staged
git mv supabase/migrations/99999999999999_master_schema_reset.sql \
       supabase/migrations/_staged/99999999999999_master_schema_reset.sql.QUARANTINED
```

---

## IR-E — Supply Chain / Dependency Compromise

**Trigger:** advisory against a package in the tree; unexpected `package-lock.json`
diff; anomalous outbound traffic from the build.

**Severity: SEV-1 if the package reaches the client bundle or the server runtime.**

Current tree carries meaningful surface: `@supabase/supabase-js`,
`@supabase/ssr`, `three` + three React Three Fiber packages, `lucide-react`,
`next` — plus their transitive graph.

```
T+0    Declare. Freeze all deployments.
T+2    Identify affected package and version: npm ls <package>
T+5    Determine reachability: is it in the client bundle, the server runtime,
       or devDependencies only? Blast radius differs by an order of magnitude.
T+10   If client-reachable: assume anon key and session token exposure.
       Escalate to IR-A and IR-C in parallel.
T+15   Pin to a known-good version. `npm ci` from a verified lockfile.
T+20   Rebuild and redeploy from a clean CI runner — never from a laptop.
T+30   Audit build logs for the affected window for anomalous network egress.
```

---

# Part IV — IT Auditing Directives

Audit is scheduled, evidence-producing, and adversarial. It is **not** a
retrospective and it is not a code review. The auditor's job is to attempt to
disprove the claim that the system is secure.

## 4.0 The Operator Doctrine — Who Actually Runs These

> **Duke and Dylan execute these audits personally. They are not commissioned,
> not delegated, and not reviewed from a summary.**

`DP-SOP-EXEC-001` Rev 1.0 named the founders as audit *owners*. Revision 2.0
states the stronger and more accurate position: **owner means operator.** The
person named in the Owner column of §4.1 is the person with their hands on the
terminal, running the queries, reading the raw output.

**What this means in practice:**

| Audit | Operator | What they personally do |
|---|---|---|
| **A-1** RLS Policy Audit | **Duke** | Runs every catalog query in §4.2 against the live database. Reads `pg_policies` output directly. Diffs against the prior month by hand. |
| **A-2** Identity & Access Audit | **Dylan** | Reconciles the `profiles` roster against the HR record line by line. Confirms the Tier 1 population is exactly two. |
| **A-3** Secret & Credential Audit | **Rodney**, verified by **Duke** | Duke re-runs the sweep independently rather than accepting the result. |
| **A-4** Dependency Audit | **Rodney**, verified by **Duke** | Duke reviews every advisory affecting a reachable package. |
| **A-5** Deployment & Infrastructure | **Duke** | Inspects branch protection, CI gates, and PITR configuration himself. |
| **A-6** Log Integrity & Retention | **Kelvin**, verified by **Dylan** | Dylan confirms the coverage gap report is complete rather than convenient. |
| **A-7** Client Data Handling | **Dylan** | Walks the Client Data Register against actual storage. |
| **A-8** Full Adversarial Sweep | **External** | See §4.9 — this one is deliberately not ours. |

**Why the founders and not a security engineer.** Three reasons, in order of
weight:

1. **Independence.** An audit finding that embarrasses the engineering function is easier to raise when the person raising it owns the company. There is no career cost to reporting a critical finding, which means there is no incentive to soften one.
2. **Calibration.** An operator who has personally read this system's policy set can tell within seconds whether a proposed change is safe. That judgement cannot be acquired from a report.
3. **It is the product.** We sell audit services to government institutions. A firm whose own audits are performed by a junior on a checklist is selling something it does not practise.

> **This is a real cost, and it is stated plainly.** Duke running A-1 monthly is
> several hours of the CTO's time that could go to the platform. That cost is
> accepted deliberately. When it becomes unaffordable, the correct response is to
> hire a security engineer and have the founders audit *them* — not to quietly
> stop running the audit.

---

## 4.1 Audit Calendar

| Audit | Cadence | Owner | Reviewer | Output |
|---|---|---|---|---|
| **A-1** RLS Policy Audit | Monthly | Duke | Dylan | Policy matrix + diff vs. prior |
| **A-2** Identity & Access Audit | Monthly | Dylan | Duke | Roster reconciliation |
| **A-3** Secret & Credential Audit | Monthly | Rodney | Duke | Sweep results + rotation log |
| **A-4** Dependency Audit | Bi-weekly | Rodney | Duke | `npm audit` + advisory review |
| **A-5** Deployment & Infrastructure Audit | Quarterly | Rodney | Duke | Config attestation |
| **A-6** Log Integrity & Retention Audit | Quarterly | Kelvin | Duke | Coverage + gap report |
| **A-7** Client Data Handling Audit | Quarterly | Dylan | External counsel | Register reconciliation |
| **A-8** Full Adversarial Sweep | Semi-annual | External | Duke + Dylan | Formal report |

## 4.2 A-1 — RLS Policy Audit Checklist

The most important recurring audit in this system. RLS is the only real boundary
(§1.1, Reality 2) — this audit is the only routine verification that it holds.

**Evidence collection**

```sql
-- Every policy on every table, with its full predicate.
SELECT schemaname, tablename, policyname, permissive, roles, cmd,
       qual AS using_expression, with_check AS check_expression
FROM   pg_policies
WHERE  schemaname = 'public'
ORDER  BY tablename, cmd, policyname;

-- Tables with RLS DISABLED — every row here is a finding.
SELECT c.relname
FROM   pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE  n.nspname = 'public' AND c.relkind = 'r' AND NOT c.relrowsecurity;

-- Tables with RLS ENABLED but ZERO policies — silently deny-all today,
-- catastrophically open the moment anyone adds a permissive policy.
SELECT c.relname
FROM   pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE  n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity
  AND  NOT EXISTS (SELECT 1 FROM pg_policies p
                   WHERE p.schemaname='public' AND p.tablename=c.relname);

-- Every SECURITY DEFINER function — each is a deliberate RLS bypass and
-- must be individually justified.
SELECT p.proname, pg_get_functiondef(p.oid)
FROM   pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE  n.nspname = 'public' AND p.prosecdef;

-- Direct grants to anon/authenticated — the layer BENEATH RLS.
SELECT table_name, grantee, privilege_type
FROM   information_schema.role_table_grants
WHERE  table_schema = 'public' AND grantee IN ('anon','authenticated')
ORDER  BY table_name, grantee;
```

**Checklist**

- [ ] Every table in `public` has RLS **enabled** — no exceptions
- [ ] Every RLS-enabled table has at least one policy, or is intentionally deny-all and documented as such
- [ ] `invoices`, `expenses`, `project_budgets` gate on `is_finance_authorized()` — **not** `authenticated_full_access`
- [ ] `public.tasks` policies are **symmetric** across SELECT / INSERT / UPDATE / DELETE (`DP-FIND-04`)
- [ ] `public.profiles.tier` is **not** self-updatable by the row owner
- [ ] Every `SECURITY DEFINER` function has `SET search_path = public` and a documented justification
- [ ] No `SECURITY DEFINER` function accepts caller-supplied input that reaches a query unvalidated
- [ ] Policy set diffed against last month's snapshot — **every** change traced to an authorized PR
- [ ] No policy was introduced outside the migration path

**The search_path requirement.** A `SECURITY DEFINER` function without a pinned
`search_path` can be hijacked: an attacker who can create objects in a schema
earlier on the path may shadow a function or table the definer-privileged code
resolves. `is_finance_authorized()` correctly pins it. Every new such function
must.

## 4.3 A-2 — Identity & Access Audit Checklist

```sql
-- Full roster with clearance. Reconcile against the HR record line by line.
SELECT p.id, p.full_name, p.tier, p.department, p.created_at,
       u.email, u.last_sign_in_at, u.confirmed_at
FROM   public.profiles p
JOIN   auth.users u ON u.id = p.id
ORDER  BY p.tier, p.department, p.full_name;

-- Auth identities with NO profile row → Identity Sync Failure state.
SELECT u.id, u.email, u.created_at
FROM   auth.users u
LEFT   JOIN public.profiles p ON p.id = u.id
WHERE  p.id IS NULL;

-- Profiles with no auth identity → orphaned; investigate immediately.
SELECT p.id, p.full_name, p.tier
FROM   public.profiles p
LEFT   JOIN auth.users u ON u.id = p.id
WHERE  u.id IS NULL;
```

- [ ] Tier 1 population is **exactly two**: Dylan and Duke. Any third is a finding.
- [ ] Every Tier 2 holder matches a current department head: Rodney (Software), Nadia (Comms & PR), Kenneth (Design), Kelvin (Data)
- [ ] Every Tier 3 holder is a current, active contributor
- [ ] **Zero** accounts belonging to departed personnel — checked against the offboarding log
- [ ] Every `department` value is non-null and valid for Tier 2 and Tier 3
- [ ] No orphaned profiles; no auth users without profiles
- [ ] Any tier change since the last audit is traceable to a written authorization
- [ ] MFA enrolment confirmed for all Tier 1 and Tier 2
- [ ] Dormant accounts (no sign-in > 60 days) reviewed and justified or disabled

## 4.4 A-3 — Secret & Credential Audit Checklist

```bash
# Repository sweep
git grep -nE "eyJ[A-Za-z0-9_-]{10,}\." -- 'app' 'components' 'lib' 'utils'
git grep -n "SUPABASE_SERVICE_ROLE_KEY" -- ':!*.md' ':!.env.example'
git ls-files | grep -E "^\.env"

# HISTORY sweep — a secret removed in HEAD may still be in the object store.
git log --all --full-history -p -- .env .env.local | grep -E "eyJ[A-Za-z0-9_-]{10,}\."

# Built bundle sweep
npx next build && grep -rl "service_role" .next/static/
```

- [ ] All four sweeps return zero hits
- [ ] Vercel env vars scoped **per environment** — no "All Environments" on any Supabase variable
- [ ] `SUPABASE_SERVICE_ROLE_KEY` absent from Preview scope
- [ ] Sensitive flag enabled on the service role key in Vercel
- [ ] `.env.example` contains key **names** only, never values
- [ ] Every variable in production appears in the `DP-SOP-ENG-001` Appendix B registry
- [ ] Rotation log current; nothing overdue
- [ ] No secret has been transmitted over Slack, email, ticket, or agent prompt since the last audit

## 4.5 A-5 — Deployment & Infrastructure Audit Checklist

- [ ] `main` branch protection intact: no direct push, no force push, required checks enabled
- [ ] Required status checks include `typecheck`, `lint`, `build`, secret gate, schema gate
- [ ] CI Stage 4 (destructive migration quarantine) present and passing
- [ ] `_staged/` contains the master reset file; live migrations path contains no destructive DDL
- [ ] Every production deployment in the period traces to an approved PR
- [ ] No deployment occurred outside the authorized window without recorded dual authorization
- [ ] PITR confirmed enabled and within the required retention on `dp-mc-prod`
- [ ] A restore has been **tested** — against a branch database — within the last 90 days

> **Untested backups are not backups.** A-5 fails outright if no restore has been
> exercised in 90 days. The first time PITR is used must never be during IR-D.

## 4.6 Audit Evidence Pack

Every audit produces a filed pack. No pack, no audit.

```
EX-AUDIT-<type>-<YYYYMMDD>/
├── 00_ATTESTATION.md        # Auditor, reviewer, date, scope, sign-off
├── 01_CHECKLIST.md          # Completed, every box explicitly ticked or failed
├── 02_EVIDENCE/             # Raw query output, screenshots, command logs
├── 03_FINDINGS.md           # Each: ID, severity, owner, remediation deadline
├── 04_DIFF.md               # Delta vs. prior period, every change traced
└── MANIFEST.sha256          # Hash of every artifact above
```

Filed to the Executive Vault. Tier 1 retention. **Findings without a named owner
and a dated deadline are not findings — they are wishes.**

---

## 4.7 Audit Execution Model

An audit is a **run**, not a review. It has a start time, an evidence trail, and
an end state. The rules below govern how a founder actually conducts one.

| # | Rule |
|---|---|
| **E-1** | **Evidence first, judgement second.** Every query in the audit is run and its raw output captured **before** any interpretation is written. An auditor who forms a conclusion and then gathers support has performed a defence, not an audit. |
| **E-2** | **Read-only by default.** An audit run makes no changes. A finding requiring remediation becomes a directive under `DP-SOP-ENG-001` §1.3, executed separately, after the audit closes. **Fixing something mid-audit destroys the evidence of its prior state.** |
| **E-3** | **Two-person rule on production reads.** Any audit query against `dp-mc-prod` is run with the second founder present or on a call. Not for competence — for attribution. A production read by a single Tier 1 identity with no witness is the one class of action this firm cannot independently verify. |
| **E-4** | **Timeboxed.** An audit that runs over its allotted window is stopped and reported as incomplete, with the uncovered scope named. An audit stretched across three weeks measures three different systems. |
| **E-5** | **The service role key is not used.** Audits are run with credentials that are subject to the controls being audited wherever possible. Testing RLS with a key that bypasses RLS measures nothing. |
| **E-6** | **Stop-Loss applies.** An auditor who encounters a state they cannot interpret halts and files a Stop-Loss report. **"Probably fine"** is not an audit conclusion. |

**The audit run log.** Every run produces one, filed with the evidence pack:

```
AUDIT RUN — <A-n> — <date>
Operator:        <named founder>
Witness:         <second founder, for production reads — E-3>
Window:          <start UTC> → <end UTC>
Target:          dp-mc-prod | dp-mc-staging | <client system + authorization ref>
Credential:      <which, and why it was appropriate under E-5>
Queries run:     <enumerated, with raw output attached>
Changes made:    NONE  ← E-2. Any other value invalidates the run.
Stop-Loss:       <invoked? on what?>
Scope covered:   <what was actually examined>
Scope NOT covered: <named explicitly — E-4>
Findings raised: <DP-FIND-nn, each with severity and owner>
```

## 4.8 Client Infrastructure Audits

The audits in §4.1 govern **our own** estate. Executive Operations also executes
audits against **client** infrastructure as a delivered service, and those run
under materially stricter constraints.

**Every client audit requires, before a single query runs:**

- [ ] **Signed engagement authorization** naming the systems in scope, from a person with demonstrated authority over them
- [ ] **Explicit out-of-scope list** — shared infrastructure, third-party-hosted assets, anything the client does not own
- [ ] **Third-party consent** where a hosting provider's terms require it
- [ ] **Read-only credentials**, provisioned by the client, scoped to the engagement
- [ ] **Named client contacts** reachable throughout the window
- [ ] **Agreed stop conditions** and the procedure for invoking them
- [ ] **Data handling terms** — what may be accessed, what may be retained, destruction schedule
- [ ] **Counsel review** where personal data is in scope (Act 843)

**Standing constraints on client audit execution:**

| # | Constraint |
|---|---|
| **C-1** | **Read-only, always.** A client audit never modifies a client system. Never a "quick fix," never a configuration change to demonstrate a point. Remediation is a separate, separately-authorized engagement. |
| **C-2** | **Minimum data extraction.** Evidence is captured as the minimum necessary — a redacted screenshot or a row count, never a data export. |
| **C-3** | **Everything produced is C-3.** A client audit report is a map of how to compromise that client. It is handled exactly as their credentials would be (Part VI). |
| **C-4** | **Immediate reporting of critical findings.** If we find something that leaves the client actively exploitable today, the client learns of it today — not in the final report. |
| **C-5** | **Pre-existing compromise halts the audit.** Discovery of a live intrusion converts the engagement instantly from an audit into an incident. Our obligation shifts from finding problems to reporting one. Continuing contaminates their evidence. |
| **C-6** | **Destruction on close.** Certificate issued, destruction verified and countersigned. |

## 4.9 Audit Independence — The Self-Audit Problem

> **B-3 of the Founders' Command: neither founder audits their own work.**

The tension is structural and cannot be fully resolved by two people. It is
managed by three mechanisms:

**1. Cross-assignment.** Duke's infrastructure and access-control decisions are
audited by Dylan. Dylan's process, governance, and contractual decisions are
audited by Duke. Neither reviews their own domain.

**2. External assurance where both were involved.** Architectural decisions made
jointly — the tier model, the RLS design, the delegation model in Part XI — are
audited **externally**, not internally, because there is no independent party
inside the firm. **A-8 exists for exactly this reason and is deliberately the
only audit in §4.1 with an external owner.**

**3. Adversarial framing.** The auditor's stated objective is to disprove the
claim that the system is secure. An audit that sets out to confirm competence
will succeed regardless of the facts.

> **The honest limit.** At a firm of this size, audit independence is
> approximated rather than achieved. Naming that plainly is more useful than
> pretending otherwise — and it is the strongest argument for A-8's external
> ownership, which should be the last line item cut from any budget.

---

# Part V — Forensic Log Analysis

## 5.1 Log Source Inventory

| Source | Contains | Access | Retention | Reliability |
|---|---|---|---|---|
| **Supabase `auth_logs`** | Sign-in, sign-out, token refresh, failures, IP, UA | Dashboard / Logs Explorer | ⚠ Plan-dependent, short | High |
| **Supabase `postgres_logs`** | Query-level activity, errors, DDL | Dashboard / Logs Explorer | ⚠ Plan-dependent, short | High |
| **Supabase `edge_logs`** | PostgREST requests, status, path, method | Dashboard / Logs Explorer | ⚠ Plan-dependent, short | **Highest value for AS-1** |
| **Vercel deployment logs** | Build output, runtime errors, Server Action invocations | Vercel Dashboard / CLI | Plan-dependent | Moderate |
| **Application audit log** | `AuditLogEntry` in `DashboardShell.tsx` | In-app | ❌ **None — client state only** | 🔴 **Not forensic** |
| **Git history** | Every code and config change | Repository | Permanent | High |

## 5.2 🔴 Critical Gap — The Application Audit Log Is Not Forensic

`DashboardShell.tsx` holds the audit log in React state:

```tsx
const [auditLog, setAuditLog] = useState<AuditLogEntry[]>([]);
```

It initializes empty, exists only in the browser tab, and is destroyed on
refresh. It is a **UI feature**, not an audit trail. It has no evidentiary
value whatsoever.

The README's UI Integrity Doctrine is correct to render it as an honest empty
state rather than fake it. But the gap remains: **Mission Control Panel
currently produces no tamper-evident, server-side record of who did what.**

**Required architecture (specification only — Protocol 1, F-1/F-3 apply):**

| Property | Requirement | Rationale |
|---|---|---|
| **Location** | Dedicated schema (e.g. `audit`), **not** exposed to PostgREST | Not reachable with the anon key |
| **Write path** | Unconditional `AFTER` triggers on every sensitive table | Cannot be bypassed by the application layer |
| **Mutability** | Append-only. No UPDATE policy. No DELETE policy. For **any** role. | An audit log an attacker can edit is worse than none — it manufactures false confidence |
| **Integrity** | SHA-256 hash chain: each row hashes its own content plus the prior row's hash | Any tampering breaks the chain and is detectable |
| **Read path** | Tier 1 only, via a `SECURITY DEFINER` function with pinned `search_path` | Contains cross-tier data by design |
| **Retention** | Exported off-platform on a schedule | Survives platform log-retention limits |

**Hash-chain verification:**

```sql
-- Recompute the chain and identify the first divergence.
-- Any row returned is evidence of tampering or of a write path that
-- bypassed the trigger. Both are SEV-1.
WITH recomputed AS (
  SELECT id, seq, prev_hash, row_hash,
         encode(extensions.digest(
           coalesce(prev_hash,'') || actor_id::text || action ||
           coalesce(payload::text,'') || occurred_at::text,
           'sha256'), 'hex') AS expected_hash
  FROM   audit.event_log
  ORDER  BY seq
)
SELECT * FROM recomputed WHERE row_hash IS DISTINCT FROM expected_hash;
```

> ### 🔍 Leading Hypothesis — `DP-FIND-05` / `DP-SCHEMA-02`
>
> `20260802014621_fix_pgcrypto_digest.sql` documents an unlocated `digest()`
> call site producing `function digest(text, unknown) does not exist`. The
> migration's author confirmed by grep that **no** `digest()` call exists
> anywhere in the repository.
>
> **A hash-chained audit trigger is the most probable explanation** — it is the
> canonical reason a Postgres application calls `digest()`, and it is exactly
> the kind of object provisioned directly against the live database outside the
> migration history, as `public.tasks` itself was.
>
> **This is a hypothesis, not a finding.** Per the Stop-Loss Clause it is not
> acted upon until proven. One query settles it:
>
> ```sql
> -- Find every function whose body references digest().
> SELECT n.nspname, p.proname, pg_get_functiondef(p.oid)
> FROM   pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
> WHERE  pg_get_functiondef(p.oid) ILIKE '%digest(%'
>   AND  n.nspname NOT IN ('pg_catalog','information_schema','extensions');
>
> -- And every trigger that might invoke one.
> SELECT event_object_schema, event_object_table, trigger_name, action_statement
> FROM   information_schema.triggers
> WHERE  trigger_schema NOT IN ('pg_catalog','information_schema');
> ```
>
> Until that output exists, **the assumption is that no forensic audit log is
> operating.** Plan incident response accordingly.

## 5.3 Retention — The Silent Failure

Supabase log retention is measured in **days**, and varies by plan. Vercel's is
similar. The practical consequence: **an incident discovered three weeks after
it occurred may be uninvestigable** — not because the logs were deleted by an
attacker, but because they aged out.

**Required control (`DP-FIND-09`):** scheduled export of `auth_logs`,
`postgres_logs`, and `edge_logs` to durable, write-once storage under Tier 1
control, with a retention floor of **12 months**. Until that exists, the
effective forensic window is the platform's default, and §2.5's "72 hours
preceding" capture requirement may be unsatisfiable.

## 5.4 Detection Patterns

| Pattern | What It Indicates | Where to Look |
|---|---|---|
| High-volume `/rest/v1/<table>` from one token, no matching UI session | Direct PostgREST scraping — the frontend is being bypassed | `edge_logs` |
| Requests to a table the actor's tier should never reach, returning **200 with rows** | 🔴 Successful RLS bypass | `edge_logs` |
| Same requests returning **200 with `[]`** | ✅ RLS working; reconnaissance in progress | `edge_logs` |
| Sequential enumeration of `id` values | ID enumeration / systematic scrape | `edge_logs` |
| `UPDATE public.profiles ... tier` outside provisioning | 🔴 Privilege escalation attempt | `postgres_logs` |
| Repeated auth failures then a success | Credential stuffing that succeeded | `auth_logs` |
| Sign-in from a new ASN or country for an established account | Possible takeover | `auth_logs` |
| `DROP` / `TRUNCATE` / `ALTER POLICY` | 🔴 IR-D or unauthorized policy change | `postgres_logs` |
| Server Action invocation without a preceding page load | Endpoint called directly, outside the UI | Vercel logs |

> **The empty-array signal is the most under-read line in any log.** A stream of
> `200 []` responses against `invoices` from a Tier 3 token means RLS held —
> **and** that someone is systematically testing where it does not. Treat it as
> SEV-2 reconnaissance, not as a non-event.

## 5.5 Timeline Reconstruction Method

1. **Anchor** — establish the earliest confirmed anomalous event. Record it in UTC.
2. **Widen** — pull all sources for anchor −72h to present. Capture before analyzing.
3. **Correlate by identity** — resolve `auth.uid()` to a `profiles` row to a named person. Assume the account, not the person, until proven otherwise.
4. **Correlate by token** — one compromised session may span several IPs.
5. **Establish first access** — the anchor is when you *noticed*, almost never when it *started*.
6. **Establish scope** — which tables, which rows, which client data.
7. **Establish persistence** — new accounts, tier changes, new policies, new `SECURITY DEFINER` functions, altered triggers.
8. **Freeze** — hash the reconstructed timeline; file to the Executive Vault.

All timestamps in UTC. Ghana is UTC+0 year-round with no daylight saving, which
removes one common source of forensic error — but client systems and cloud
platforms will not be, so the convention is enforced explicitly rather than
assumed.

---

# Part VI — Client Data Handling Doctrine

Digital Point serves corporate clients and government institutions. Client data
in our custody is held under contract, under Ghanaian law, and frequently under
the client's own regulatory obligations. **A breach of client data is a
materially different event from a breach of our own** — it involves third-party
notification duties, contractual liability, and the reputational core of a
security consultancy.

## 6.1 Classification

| Class | Definition | Storage | Transmission | Retention |
|---|---|---|---|---|
| **C-0 Public** | Published material | Anywhere | Any | Indefinite |
| **C-1 Internal** | Digital Point operational data | Mission Control Panel | Internal channels | Per business need |
| **C-2 Confidential** | Client business data, financial records | Encrypted, access-logged | Encrypted only | Contract term + agreed period |
| **C-3 Restricted** | Client credentials, personal data, security findings, penetration test results | Encrypted at rest, Tier 1 access, isolated | Encrypted, out-of-band key exchange | **Minimum viable. Destroy on engagement close.** |

**Everything produced under Part VII or Part VIII is C-3 by default.** A findings
report is a map of how to compromise a client. It is treated with the same care
as the client's own credentials.

## 6.2 Handling Rules

1. **Minimization.** Collect only what the engagement requires. The safest data is data never collected.
2. **Purpose limitation.** Client data is used solely for the authorized engagement. Never for marketing, never for training a model, never as a portfolio example without written consent.
3. **Segregation.** Each client's data is isolated. No shared workspace, no shared bucket path, no cross-client analysis.
4. **No production credentials in Mission Control Panel.** Client secrets are never stored in `tasks`, `armory` assets, DMs, or any table in this system.
5. **Encryption in transit and at rest.** No exceptions for convenience.
6. **No personal accounts, no personal devices.** No Gmail, no personal Drive, no personal laptop, at any point in the chain.
7. **No third-party AI services with client data** — including this class of assistant — without explicit written client authorization naming the service.
8. **Destruction on close.** Certificate of destruction issued to the client. Destruction is verified, logged, and countersigned.
9. **Register everything.** Every dataset received is entered in the Client Data Register: what, from whom, when, where stored, who has access, destruction date.

## 6.3 The Consultancy Paradox

> A security consultancy accumulates, as a by-product of doing its job well, a
> concentrated archive of exactly the information required to compromise its
> clients: network maps, credential inventories, unremediated findings,
> architectural weaknesses.
>
> **This makes Digital Point a higher-value target than most of its clients
> individually.** A single successful attack against us is a route into every
> engagement we hold. This is the structural reason Part VI's destruction
> requirements are non-negotiable and why C-3 retention is measured in days
> rather than years.

---

# Part VII — Penetration Testing: Rules of Engagement

> ### ⚖️ SCOPE OF THIS SECTION
>
> This section governs **authorization, scoping, conduct, and reporting**. It
> deliberately contains **no exploitation procedures, tooling configurations, or
> technical attack methodology.** Those live in the scoped, per-engagement
> technical plan, produced under a signed authorization and held as C-3.
>
> This separation is intentional. A governance document circulates internally; a
> technical attack methodology must not. Anyone requesting operational
> technique from this document has misunderstood its purpose.

## 7.0 The Red Team Charter

> **Executive Operations is Digital Point's Red Team. There is no separate
> offensive function and there will not be one.**

Duke holds operational command of offensive engagements. Dylan holds
authorization and the client legal interface. Neither role is delegable, and
neither operates without the other (§0.3, dual-key).

**The Red Team's two theatres:**

| Theatre | Target | Authorization | Cadence |
|---|---|---|---|
| **External** | Client infrastructure, under contract | Per-engagement, signed, per §7.1 | As sold |
| **Internal** | Digital Point's own estate — Mission Control Panel, endpoints, process | Standing, dual-key, renewed quarterly | Semi-annual minimum, §7.7 |

**Why the founders and not a hired specialist.** The same three arguments as
§4.0, plus one specific to offensive work:

> **An offensive engagement generates the most dangerous artifact this firm
> produces** — a working map of how to compromise a client. Concentrating that
> artifact in the two people who carry ultimate liability for it, rather than
> distributing it across a team, is a deliberate reduction of blast radius under
> the doctrine at Part VI §6.3.

**The boundary that does not move.** The scope callout above governs this
section in full. **Part VII contains no exploitation methodology and will not.**
Expanding Executive Operations' offensive mandate expands *who is accountable for
attack capability*, not *what attack capability is written down in a document
that circulates internally.* Operational technique lives in the per-engagement
technical plan, produced under signed authorization, held as C-3, destroyed on
close.

---

## 7.1 The Authorization Gate

**No testing activity begins — not reconnaissance, not scanning, not a single
packet — before all of the following exist in signed, written form:**

- [ ] **Signed Authorization to Test** ("letter of authorization") from an individual with demonstrated authority to grant it over the assets in scope
- [ ] **Explicit asset scope**: enumerated domains, IP ranges, applications, accounts. Anything not enumerated is out of scope.
- [ ] **Explicit out-of-scope list**: third-party-hosted assets, shared infrastructure, anything the client does not own
- [ ] **Third-party consent** where any in-scope asset is hosted by a provider whose terms require it
- [ ] **Testing window**: dates, times, timezone
- [ ] **Prohibited techniques**: agreed in advance and in writing
- [ ] **Named emergency contacts** on both sides, reachable throughout the window
- [ ] **Immediate-stop conditions** and the procedure for invoking them
- [ ] **Data handling terms**: what may be accessed, what may be retained, destruction schedule
- [ ] **Executed NDA and liability terms** reviewed by counsel

**Unauthorized access to a computer system is a criminal offence in Ghana under
the Cybersecurity Act, 2020 (Act 1038) and in substantially every jurisdiction
we operate in.** The authorization letter is not paperwork — it is the entire
legal distinction between a professional engagement and a crime. Verbal
approval, an email saying "go ahead," or a client contact's enthusiasm are
**not** authorization.

## 7.2 Standing Prohibitions

Prohibited in every engagement regardless of client appetite, unless separately
and explicitly authorized in writing with counsel's review:

- ❌ Testing outside the enumerated scope, including assets discovered mid-engagement
- ❌ Denial-of-service or resource-exhaustion techniques
- ❌ Destructive actions: modification or deletion of client data
- ❌ Social engineering of client personnel
- ❌ Physical intrusion
- ❌ Accessing personal data beyond what is required to demonstrate a finding
- ❌ Exfiltrating real data as proof — a redacted sample or a screenshot suffices
- ❌ Pivoting into third-party or shared infrastructure
- ❌ Retaining access, implants, or backdoors after the window closes
- ❌ Testing outside the agreed window

## 7.3 Immediate Stop Conditions

Testing halts, and the client emergency contact is notified within **15 minutes**, on:

- Evidence of a pre-existing compromise by a third party
- Discovery of an active incident in progress
- Unintended service disruption
- Access to data materially exceeding scope
- Discovery of personal data not anticipated in the engagement scope
- Any reason to believe the authorization does not in fact cover the asset

> A pre-existing compromise converts the engagement instantly from a test into an
> incident. Digital Point's obligation shifts from *finding* problems to
> *reporting* one. Continuing to test through someone else's live intrusion
> contaminates the client's evidence and may make our activity
> indistinguishable from the attacker's in their logs.

## 7.4 Conduct & Evidence

- Every action logged with a UTC timestamp and the operator's name
- Source IPs disclosed to the client in advance so our traffic is attributable
- Findings evidenced with the **minimum** necessary — redacted screenshots over raw data, always
- All artifacts C-3 from the moment of creation
- No finding disclosed to anyone outside the authorized client contacts
- Testing infrastructure wiped and decommissioned at engagement close

## 7.5 Reporting

| Section | Content |
|---|---|
| **Executive Summary** | Business-language risk narrative. No jargon. Written for a board. |
| **Scope & Authorization** | What was tested, what was not, under whose authority |
| **Methodology** | Approach and standards referenced |
| **Findings** | Each: severity, affected asset, evidence, business impact, remediation |
| **Remediation Roadmap** | Prioritized, sequenced, with effort estimates |
| **Retest Provision** | Terms for verification of fixes |

Delivered **encrypted**, to named recipients only, with a decryption key
exchanged out-of-band. Never by unencrypted email. Never to a distribution list.
Retention per contract; destroyed on schedule with a certificate issued.

**Critical findings are reported immediately on discovery — not held for the
final report.** If we find something that leaves the client actively exploitable
today, the client learns of it today.

---

## 7.6 Red Team Operating Model

### Roles

| Role | Holder | Authority |
|---|---|---|
| **Engagement Authority** | Dylan | Sole signatory. Confirms authorization is valid before any activity. Owns the client legal interface. |
| **Operational Command** | Duke | Directs execution. Owns scope discipline and the stop decision. |
| **Operator** | Duke, or a qualified contributor under §7.9 | Executes within the ratified plan. No improvisation outside scope. |
| **Deconfliction Contact** | Named client-side individual | Reachable throughout. Confirms whether observed activity is ours. |
| **Evidence Custodian** | Dylan | Chain of custody for every artifact produced (Part II §2.5 discipline applies). |

### Engagement Lifecycle

```
  1. QUALIFY ......... Is this work we will take? §7.2 prohibitions, §11.2 gate.
        ▼
  2. AUTHORIZE ....... §7.1 gate. TEN items, ALL signed. No partial starts.
        ▼
  3. PLAN ............ Technical plan produced. C-3 from creation.
        ▼            Reviewed by BOTH founders. Scope enumerated, not implied.
  4. NOTIFY .......... Client deconfliction contact briefed. Source IPs
        ▼            disclosed in advance so our traffic is attributable.
  5. EXECUTE ......... Within window. Within scope. Logged continuously.
        ▼            Stop conditions live throughout (§7.3).
  6. REPORT .......... §7.5. Critical findings reported ON DISCOVERY.
        ▼
  7. RETEST .......... Verification of remediation, per contract.
        ▼
  8. DESTROY ......... Infrastructure decommissioned. Artifacts destroyed.
                       Certificate issued. Access confirmed removed.
```

**Step 8 is the one most often skipped and the one with the longest tail.** An
engagement is not closed when the report is delivered. It is closed when nothing
of it remains in our possession or on their systems.

### Non-Negotiables During Execution

| # | Rule |
|---|---|
| **X-1** | **Scope is a fence, not a guideline.** An asset discovered mid-engagement is out of scope until it is added in writing. Curiosity is the most common cause of an unauthorized-access incident by a legitimate tester. |
| **X-2** | **No persistence survives the window.** No implants, no backdoors, no retained credentials. Every access obtained is documented and revoked at close. |
| **X-3** | **Proof is minimal.** A finding is evidenced with a redacted screenshot or a single record, never a data export. **We do not exfiltrate to prove exfiltration is possible.** |
| **X-4** | **Every action is timestamped and attributed** to a named operator, in UTC, continuously — not reconstructed afterward. |
| **X-5** | **The stop conditions are live.** §7.3 applies throughout. Discovery of a pre-existing compromise halts the engagement within minutes and converts it to an incident report. |
| **X-6** | **Deconfliction on request.** If the client's security team asks whether observed activity is ours, we answer immediately and honestly. Letting a client burn a weekend on our traffic is a professional failure. |

## 7.7 Internal Red Teaming — Digital Point Against Itself

Executive Operations conducts scheduled offensive exercises against **our own**
estate. Semi-annual minimum, plus after any material architecture change.

### Standing Authorization

Internal engagements run under a **standing dual-key authorization**, renewed
quarterly and recorded in the Executive Vault. It names the in-scope estate, the
out-of-scope exclusions, and the current operators.

**Permanently out of scope for internal red teaming:**

- ❌ **Client data and client systems.** Our exercise never touches a client's environment or the data we hold on their behalf, under any framing.
- ❌ **Destructive action against production.** Exercises run against staging or a branch database. Where a production check is unavoidable, it is read-only and both founders are present (§4.7 E-3).
- ❌ **Social engineering of our own personnel** without a separate, specific authorization and a defined debrief. Deceiving colleagues has a cultural cost that must be weighed deliberately, not absorbed as routine.
- ❌ **Anything that would degrade availability during a client-facing window.**

### The Standing Test Set

Every internal exercise attempts, at minimum, the paths this firm has already
identified as its own weakest:

| # | Attempt | Traces to |
|---|---|---|
| **I-1** | Read financial records with a Tier 3 credential, directly against the data layer | Test R-05 |
| **I-2** | Reach Executive Vault content as Tier 2 — via the interface **and** by bypassing it entirely | `DP-FIND-02` |
| **I-3** | Self-escalate clearance from Tier 3 | Test R-08 |
| **I-4** | Enumerate the full personnel roster from a Tier 3 position | Part IV §4.3 |
| **I-5** | Reach an unauthenticated route or endpoint | Part I `AS-1` |
| **I-6** | Retrieve above-clearance content from the Armory knowledge index | `DP-SOP-DAT-001` §4.4 |
| **I-7** | **Determine whether any of I-1 → I-6 generated a detectable signal** | `DP-FIND-08` |

> **I-7 is the most important line in this section.** An exercise that succeeds
> in compromising something has produced one finding. An exercise that succeeds
> **and finds no trace of itself in our telemetry** has produced two, and the
> second is worse. Every internal engagement reports its detection footprint as a
> first-class result, not an afterthought.

### The Self-Assessment Limit

> **You cannot red team a control you designed, and expect the result to mean
> what an external result would mean.**

Duke designed the RLS architecture. Duke testing it will test the failure modes
Duke can imagine. That is genuinely valuable — and it is not equivalent to an
adversary who has no idea what we intended.

Internal red teaming is therefore **preparation for external assurance, never a
substitute for it.** `DP-SOP-ENG-001`'s Phase 4 Wave 4 external penetration test
remains mandatory, and a clean internal exercise is not grounds for deferring it.

## 7.8 The Purple Team Loop

An offensive finding that does not change a defensive control is entertainment.
Every engagement — internal or external — closes the loop:

```
  RED TEAM FINDING
        │
        ▼
  1. Was it DETECTED?  ──── NO ──▶ Detection gap. New tripwire specified.
        │                          Registered against DP-FIND-08.
       YES
        ▼
  2. How long to detect? ─────────▶ Feeds MTTD (DP-SOP-DAT-001 §5.5).
        │
        ▼
  3. Was the PLAYBOOK right? ── NO ▶ Amend Part III. Every exercise amends
        │                            at least one document (Part X §10.3).
       YES
        ▼
  4. Was CONTAINMENT fast enough? ▶ Feeds MTTC.
        │
        ▼
  5. REGISTER the finding ────────▶ DP-FIND-nn, owner, deadline, verified fix.
        │
        ▼
  6. RETEST after remediation ────▶ Unverified remediation is not remediation.
```

**Step 6 is mandatory.** A finding marked closed without a retest is marked
closed on someone's word.

## 7.9 Operator Qualification & Tooling Governance

**Qualification.** Offensive execution is restricted to Duke and Dylan by
default. A Tier 2 contributor may be qualified for a specific engagement only
where **all** of the following hold:

- [ ] Named individually in the engagement authorization
- [ ] Has read and acknowledged this document in full
- [ ] Operates under direct supervision of Operational Command
- [ ] Scope-limited to enumerated activity — no independent expansion
- [ ] Qualification is per-engagement and expires with it

**Tooling.** Offensive tooling is governed as C-3 infrastructure:

| # | Rule |
|---|---|
| **T-1** | Testing infrastructure is provisioned per engagement and decommissioned at close. Never reused across clients. |
| **T-2** | No client data is ever loaded onto testing infrastructure. |
| **T-3** | Tooling is obtained from authoritative sources and version-pinned. A compromised offensive tool is a supply-chain attack on every client we have tested. |
| **T-4** | Testing source IPs are disclosed to the client in advance so our traffic is attributable. |
| **T-5** | Tooling configurations, wordlists, and engagement artifacts are C-3 and destroyed at close. |
| **T-6** | **No offensive tooling on general-purpose endpoints.** Dedicated, isolated, wiped after use. |

---

# Part VIII — OSINT Playbook

> ### ⚖️ SCOPE OF THIS SECTION
>
> Open-source intelligence at Digital Point is **exclusively** a defensive,
> engagement-scoped discipline: mapping an authorized client's externally
> visible attack surface, and monitoring our own. It is governed here as a
> matter of authorization, legality, and data protection.
>
> **This document does not provide, and will not provide, methodology for
> investigating, profiling, tracking, or building dossiers on individuals.**
> That is out of scope as a matter of firm policy, not merely of this document.

## 8.1 Authorized Applications

| # | Application | Authorization Required |
|---|---|---|
| `O-1` | **Client attack-surface mapping** — what an attacker can learn about an authorized client's infrastructure from public sources | Signed engagement authorization (§7.1) |
| `O-2` | **Digital Point self-monitoring** — our own exposed surface, leaked credentials, typosquatted domains, exposed bundles | Standing Tier 1 authorization |
| `O-3` | **Breach exposure checking** — whether corporate email addresses appear in known public breach corpora | Standing, for `@digitalpoint` addresses only |
| `O-4` | **Threat intelligence** — public advisories, CVEs, threat-actor reporting relevant to our stack and client sectors | Standing |
| `O-5` | **Supply-chain monitoring** — advisories against packages in our dependency tree | Standing |
| `O-6` | **Incident attribution support** — public infrastructure data (ASN, WHOIS, passive DNS) on IPs and domains observed in a live incident | IC authorization during an active incident |

## 8.2 Absolute Prohibitions

Regardless of client request, engagement scope, or commercial pressure:

- ❌ **Investigation of private individuals.** Any activity whose subject is a natural person rather than an organization's technical surface. Digital Point does not perform this work.
- ❌ **Locating, tracking, monitoring, or profiling any individual**, employee or otherwise
- ❌ **Covert collection of employee personal data** at a client, including under the framing of "insider threat assessment," without documented legal basis reviewed by counsel and appropriate notice
- ❌ **Purchasing, accessing, or handling stolen data**, breach dumps, or credential corpora obtained illegally. `O-3` uses reputable services that expose only presence-of-exposure, never plaintext credentials.
- ❌ **Accessing anything requiring authentication, circumvention, or a terms-of-service violation.** "Open source" means genuinely, lawfully public.
- ❌ **Pretexting, false personas, or deception** to obtain information
- ❌ **Collection about individuals incidental to infrastructure mapping** beyond what the engagement strictly requires
- ❌ **Any collection on Digital Point's own personnel** outside a formally authorized HR or legal process

> **The uncomfortable rule.** If a client requests investigation of a named
> individual, the answer is no. Escalate to the Executive Sponsor and counsel
> immediately. The commercial value of any such engagement is negligible against
> the legal, regulatory, and reputational exposure — and against what it would
> mean for a security firm to be the kind of firm that takes that work.

## 8.3 Passive vs. Active — The Bright Line

| | **Passive** | **Active** |
|---|---|---|
| **Definition** | Consulting third-party public records. No interaction with the target's systems. | Any packet sent to target-owned infrastructure. |
| **Examples** | Public registries, published advisories, search indexes, certificate transparency logs, our own bundle analysis | Any scanning, probing, enumeration, or connection to target systems |
| **Authorization** | O-2/O-4/O-5: standing. O-1: engagement scope. | 🔴 **Always requires §7.1 authorization** |
| **Legal character** | Consulting public information | Potentially unauthorized access if unauthorized |

**Active reconnaissance is penetration testing.** It is governed entirely by Part
VII. There is no intermediate category, and "it was only a port scan" is not a
defence. The distinction is drawn here because it is the line most often crossed
by accident, mid-engagement, by a competent engineer who was curious.

## 8.4 Data Protection Constraints

Ghana's **Data Protection Act, 2012 (Act 843)** governs the processing of
personal data. It applies to OSINT activity that touches personal data **even
where that data is publicly available** — public availability is not a lawful
basis for processing on its own.

- [ ] Digital Point's registration as a data controller with the Data Protection Commission is current
- [ ] A lawful basis is identified and documented **before** collection, not after
- [ ] Collection is minimized to the engagement's actual requirement
- [ ] Retention is time-bounded and enforced
- [ ] The engagement is entered in the processing register
- [ ] Where an EU or UK data subject may be in scope, GDPR/UK GDPR analysis is completed with counsel
- [ ] Where the client's own sector regulation applies, it is identified in advance

> ⚠️ **Counsel, not this document, is the authority on legal obligation.** The
> statutory references here are orientation for operators, not legal advice, and
> obligations change. Every engagement touching personal data receives a
> counsel review before collection begins.

## 8.5 Handling & Retention

- All OSINT product is **C-3** from creation
- Stored encrypted, isolated per client, Tier 1 access
- Every collection logged: what, when, from where, under which authorization
- Destroyed at engagement close with a certificate issued
- **Never** used for any purpose beyond the authorizing engagement

---

# Part IX — Notification & Regulatory Obligations

## 9.1 The Notification Decision Tree

```
                    INCIDENT CONFIRMED
                            │
              ┌─────────────┴─────────────┐
              ▼                           ▼
     Personal data involved?      Client data involved?
              │                           │
        ┌─────┴─────┐             ┌───────┴───────┐
        ▼           ▼             ▼               ▼
      YES          NO           YES              NO
        │           │             │               │
        ▼           ▼             ▼               ▼
  DPC + data    Internal    Contractual       Internal
  subject       handling    notification      handling
  notification  only        per MSA/DPA       only
  (Act 843)                 terms — check
        │                   the specific
        ▼                   agreement, not
  Executive Sponsor         a general rule
  + COUNSEL                       │
  approve before                  ▼
  any disclosure            Executive Sponsor
                            + COUNSEL approve
                                  │
                                  ▼
                    ┌─────────────────────────┐
                    │ ALL external messaging  │
                    │ routes through Comms    │
                    │ Lead under DP-SOP-PR-001│
                    └─────────────────────────┘
```

## 9.2 Obligations Register

| Trigger | Obligation | Authority | Owner |
|---|---|---|---|
| Personal data accessed or acquired by an unauthorized person | Notify the Data Protection Commission and affected data subjects | **Data Protection Act, 2012 (Act 843)** | Executive Sponsor + counsel |
| Cybersecurity incident affecting protected systems | Reporting to the Cyber Security Authority / CERT-GH may apply — **applicability depends on sector and designation** | **Cybersecurity Act, 2020 (Act 1038)** | Executive Sponsor + counsel |
| Client data involved | Notification per the specific MSA / DPA — timelines are frequently **shorter** than statutory ones | Contract | Executive Sponsor |
| EU/UK data subjects in scope | GDPR / UK GDPR notification analysis | GDPR Art. 33/34 | Counsel |
| Client operates in a regulated sector | Sector regulator obligations may cascade to us as processor | Sector-specific | Counsel |

> ⚠️ **Deadlines are deliberately not stated as fixed numbers in this document.**
> Statutory timelines change, sector rules differ, and contractual clocks are
> routinely tighter than statutory ones and start at *awareness*, not at
> *confirmation*. **Counsel is engaged at the moment a SEV-1 involving personal
> or client data is declared — not after the technical work concludes.** An
> incident that is technically resolved but whose notification window was missed
> is not a resolved incident.

## 9.3 Notification Discipline

1. **Nobody notifies anyone externally except the Comms Lead**, on the Executive Sponsor's written authorization, under `DP-SOP-PR-001`.
2. **The client hears it from us first.** Discovering our breach from a third party, a regulator, or the press ends the relationship and deserves to.
3. **Never speculate.** State what is confirmed, what is under investigation, and when the next update will come. Then deliver that update on time, even if it says nothing new.
4. **Never minimize.** A downplayed disclosure that is later corrected upward causes more damage than the original incident.
5. **Every external communication is reviewed by counsel** before it leaves.
6. **Every notification is logged** with timestamp, recipient, channel, and content, and filed to the evidence pack.

---

# Part X — Post-Incident Review

## 10.1 Timing & Character

Convened within **5 working days** of stand-down. Chaired by the Executive
Sponsor — **never** by the Incident Commander, who is a participant and a
subject of the review, not its chair.

> **Blameless, and meant literally.** The purpose is to find the systemic
> condition that permitted the incident. An engineer who made a mistake under
> pressure is evidence that the system permitted a mistake to have that
> consequence. A review that produces a culprit has failed; the next incident
> will simply go unreported.

## 10.2 Required Output

```markdown
# INCIDENT REVIEW — EX-INCIDENT-<id>

## 1. SUMMARY
<Three sentences. What happened, what was affected, what was done.>

## 2. TIMELINE
<UTC. First occurrence → detection → declaration → containment → stand-down.>

## 3. ROOT CAUSE
<The systemic condition. Not "engineer X did Y" — "the system permitted Y
because Z was absent.">

## 4. BLAST RADIUS
- Data: <tables, rows, classification>
- Identities: <accounts affected>
- Clients: <named, or "none">
- Duration of exposure: <first access → containment>

## 5. DETECTION GAP
- Time from first occurrence to detection: <duration>
- Why was it not detected sooner?
- Which tripwire (§2.1) should have fired? Why did it not?

## 6. WHAT WORKED
<Name it explicitly. Controls that held are as instructive as those that failed.>

## 7. CORRECTIVE ACTIONS
| ID | Action | Owner | Deadline | Verification |
|---|---|---|---|---|

## 8. DOCUMENT AMENDMENTS
<Which SOP failed to prevent, detect, or guide the response — and the exact
amendment made. Every incident amends at least one document.>
```

## 10.3 The Amendment Obligation

**Every incident that reaches production is a defect in these documents as much
as in the code.** A review that closes without amending at least one SOP has not
finished. The amendment is tracked to completion with a named owner and a
deadline, and verified at the next quarterly review of this document.

---

# Part XI — Project Ingestion & Task Delegation

> **This is Executive Operations' highest-volume function.** Incident response is
> the exception; ingestion and delegation are the ordinary week. Every engagement
> Digital Point delivers enters through this pipeline and is decomposed here
> before any department writes a line of code.

## 11.1 The Ingestion Pipeline

```
  SIGNAL ──▶ QUALIFY ──▶ SCOPE ──▶ ARCHITECT ──▶ DECOMPOSE ──▶ DELEGATE ──▶ GOVERN ──▶ CLOSE
   §11.2      §11.3       §11.4      §11.5        §11.6         §11.7        §11.8     §11.9
     │           │                                                              │
     │           └── GO / NO-GO. The only gate that can END the pipeline.       │
     │                                                                          │
     └── Nothing enters a department's board until it has passed §11.7.  ───────┘
```

**The governing rule:**

> **No department receives work directly from a client. Ever.**

Every engagement enters through Executive Operations and is decomposed before it
is delegated. A department head who receives a direct client request routes it
back to Dylan without actioning it — not as a courtesy, but because a task
issued outside this pipeline has no scope, no acceptance criteria, no
authorization record, and no place in the capacity model.

## 11.2 Signal & Qualification

**Signal** — an inbound engagement opportunity, from any source: direct
approach, referral, tender, or expansion of existing work. Logged on arrival with
source, date, and the individual who received it.

**Qualification** is a **go/no-go gate**, and it is the only point in this
pipeline where the answer can be *no*. It is exercised by Dylan, with Duke's
technical veto binding.

| # | Criterion | Fail condition |
|---|---|---|
| **Q-1** | **Capability** — can we actually deliver this? | Requires a competence we do not have and cannot acquire within the timeline. **Say so.** |
| **Q-2** | **Capacity** — do we have the people, in the window? | Delivery would require displacing committed work without the displaced client's agreement. |
| **Q-3** | **Authorization** — can the client grant what the work requires? | For audit or offensive work: the contact cannot demonstrate authority over the systems in scope. **Hard stop.** |
| **Q-4** | **Legal & regulatory** — is the work lawful in every jurisdiction touched? | Counsel unresolved. Act 843 basis absent where personal data is in scope. |
| **Q-5** | **Ethical** — does the work fall inside our stated boundaries? | Investigation of private individuals; dark-pattern or vulnerability-targeting growth work; anything in `DP-SOP-DAT-001` §7.4's prohibited column. **Non-negotiable, regardless of value.** |
| **Q-6** | **Data exposure** — what will we hold, and can we protect it? | The engagement requires custody of data we cannot secure or lawfully destroy. |
| **Q-7** | **Concentration** — what does this do to revenue concentration? | Would push a single client past the threshold where losing them is existential. |
| **Q-8** | **Conflict** — does this conflict with an existing client? | Unresolved conflict of interest. Disclose or decline. |

> **Q-5 is where a firm's actual standard lives.** Every criterion above will
> eventually be tested by an engagement that is lucrative and fails one of them.
> The answer is no, it is given by Dylan in writing, and the reason is recorded.
> A qualification gate that has never rejected anything is not a gate.

**Output:** a **Qualification Record** — accept, decline, or hold-pending, with
the criterion and the reasoning. Filed regardless of outcome. Declines are as
instructive as acceptances.

## 11.3 Scoping

Executed jointly. Dylan owns commercial and contractual scope; Duke owns
technical scope. **Neither signs alone** (§0.3, dual-key).

- [ ] Client objective stated in the client's own words, then restated in ours — and the two compared
- [ ] Success criteria that are **verifiable**, not aspirational
- [ ] In-scope systems, environments, and deliverables enumerated
- [ ] **Out-of-scope list, explicit.** Everything not enumerated is out of scope.
- [ ] Constraints — timeline, budget, regulatory, technical
- [ ] Data classification determined per Part VI, before anything is received
- [ ] Client-side named contacts and decision authority confirmed
- [ ] Assumptions written down, with the consequence if each proves false
- [ ] Change-control mechanism agreed in the contract, not improvised later

> **Assumptions are the most valuable artifact of this stage.** An unstated
> assumption becomes a dispute at delivery. A written one becomes a change order.

## 11.4 Solution Architecture

Duke primary. **Nothing is decomposed before the architecture exists**, because a
work breakdown produced without one decomposes a guess.

**Output: the Engagement Architecture Record (EAR).** Filed to the Armory,
classified per Part VI.

```markdown
# EAR — <engagement> — DP-ENG-<NNN>

## 1. OBJECTIVE
<What the client needs to be true at the end. Not the feature list.>

## 2. CONSTRAINTS
Technical · regulatory · timeline · budget · client-environment

## 3. ARCHITECTURE
<The solution. Diagram plus prose. Component boundaries and trust boundaries
 both explicit — a trust boundary omitted here is a vulnerability shipped.>

## 4. DECISIONS & REJECTED ALTERNATIVES
| Decision | Chosen | Rejected | Why |
<Rejected alternatives are recorded. A decision without its alternatives cannot
 be revisited when a constraint changes.>

## 5. RISKS
| Risk | Likelihood | Impact | Mitigation | Owner |

## 6. DEPENDENCIES
<Client-side and third-party. Each with an owner and a date. A dependency with
 neither is a delay that has not happened yet.>

## 7. SECURITY POSTURE
<Where authorization is enforced. What data is held, where, for how long.
 Classification per Part VI. Destruction schedule.>

## 8. OPEN QUESTIONS
<Stop-Loss territory. Each with who resolves it and by when.>
```

**Section 8 is mandatory and is never empty at first issue.** An architecture
with no open questions has not been examined; it has been asserted.

## 11.5 Decomposition

Duke primary, Dylan reviewing. The EAR becomes work.

**The decomposition doctrine:**

| # | Rule |
|---|---|
| **D-1** | **One task, one department.** A task requiring two departments is decomposed further, or made a dependency pair with a named handoff. |
| **D-2** | **One task, one deliverable.** "Build and test and document" is three tasks. |
| **D-3** | **Verifiable acceptance criteria.** If completion is a matter of opinion, the task is not written yet. |
| **D-4** | **Scoped, not open-ended.** Every task carries an explicit out-of-scope list — the same discipline as `DP-SOP-ENG-001` Appendix C's agent directive, for the same reason. |
| **D-5** | **Dependencies named and sequenced**, with the blocking task's ID. |
| **D-6** | **Sized to a week or less.** A task longer than that is a project and is decomposed again. |
| **D-7** | **Client-facing deliverables are marked as such**, because they carry review and classification obligations others do not. |

**Identifier convention.** Engagement-level tasks are minted in the `EX-`
sequence and remain owned by Executive Operations. Departmental tasks are minted
in the `DP-` sequence and are owned by the receiving department head. **The `EX-`
parent is never closed before its `DP-` children.**

## 11.6 Department Routing

| Department | Head | Receives | Does **not** receive |
|---|---|---|---|
| **Software** | Rodney | Implementation, integration, infrastructure, technical remediation, deployment | Client commercial communication; unscoped research |
| **Design** | Kenneth | Interface design, design systems, client-facing visual deliverables, brand application | Implementation; client requirement negotiation |
| **Comms & PR** | Nadia | Client-facing written deliverables, announcement material, documentation for external audiences, **all external messaging** | Technical scope decisions; anything under an active incident without IC clearance |
| **Data** | Kelvin | Data modernization, pipelines, BI, telemetry, reporting, log analysis | Schema migrations against production (`DP-SOP-ENG-001` F-1); analytics that duplicate an unverified control |
| **Executive Ops** | Dylan / Duke | Architecture, audit execution, red team execution, client relationship, anything Tier 1 | — |

**Retained by Executive Operations, never delegated:**

- 🔒 Client commercial relationship and contractual authority
- 🔒 Solution architecture and the EAR
- 🔒 Audit execution (Part IV) and red team execution (Part VII)
- 🔒 Anything touching the Executive Vault
- 🔒 Any authorization decision — access, clearance, payment, engagement acceptance
- 🔒 Incident Command

## 11.7 The Delegation Contract

> **A delegated task is a contract, not a request.** It carries everything the
> receiving department needs to execute without returning to Executive Operations
> for interpretation — which is the same standard `DP-SOP-ENG-001` §1.3 applies to
> agent directives, for the same reason: **ambiguity is where unscoped work
> begins.**

Every delegated task carries, without exception:

```markdown
# TASK: DP-<NNN>          Parent: EX-<NNN>          Engagement: DP-ENG-<NNN>

**Department:** <one>            **Owner:** <named individual, not a team>
**Due:** <date>                  **Classification:** C-0 | C-1 | C-2 | C-3
**Blocks:** <task IDs>           **Blocked by:** <task IDs>

## OBJECTIVE
<One paragraph. What, and why it matters to the engagement. Not how.>

## IN SCOPE — exhaustive
- <deliverable>

## OUT OF SCOPE — explicit
- ❌ <what this task must not touch>
- ❌ <adjacent work that belongs to another task, with that task's ID>

## PRECONDITIONS
- [ ] <what must be true before starting — with how to verify it>

## ACCEPTANCE CRITERIA
- [ ] <verifiable, not a matter of opinion>
- [ ] Execution Contract green, where code is produced

## CONTEXT
<EAR section references. Client constraints that bear on this task.>

## ESCALATE IF
- <the Stop-Loss conditions specific to this task>
```

**The receiving department head may reject a delegation** that lacks any section
above, and returns it to Executive Operations for completion. **This is not
insubordination; it is the control working.** A task accepted without acceptance
criteria will be delivered against an imagined standard.

## 11.8 Governance Cadence

| Forum | Cadence | Chair | Purpose |
|---|---|---|---|
| **Command Review** | Weekly | Dylan | Every active engagement: status, blockers, re-tasking, capacity |
| **Architecture Review** | Per engagement, plus on material change | Duke | EAR ratification and amendment |
| **Delivery Standup** | Daily, departmental | Department heads | Task-level; Executive Ops attends by exception |
| **Client Checkpoint** | Per contract | Dylan | Client-facing status; scope and change control |
| **Engagement Retrospective** | At close | Both | What to change in this pipeline |

**Command Review rules:**

- Every active `EX-` task is reviewed. **No exceptions for "on track."**
- A blocker unresolved for two consecutive reviews escalates to a founder for direct action.
- Re-tasking happens **in the forum**, not by message afterward — so every head hears the same decision at the same time.
- **Capacity is a hard constraint, not a negotiation.** A department at capacity does not receive additional work; the pipeline stalls at §11.2 instead. A pipeline that never stalls is a pipeline that is silently deprioritising something.

## 11.9 Change Control, Escalation & Close

**Change control.** Any change to scope, timeline, or deliverables is a **change
order**, not a conversation. Recorded, priced where commercial, re-decomposed
where technical, and reflected in the EAR. Scope that changes without a change
order is scope creep, and it is the most common cause of an unprofitable
engagement at firms of this size.

**Escalation.**

| Level | Trigger | Resolves |
|---|---|---|
| **L1** | Task-level blocker | Department head |
| **L2** | Cross-department dependency, or a blocker unresolved for 48h | Executive Ops, at Command Review |
| **L3** | Scope, timeline, or commercial impact | Dylan, with the client |
| **L4** | Technical feasibility or architectural change | Duke — **technical veto is binding** |
| **L5** | Security incident discovered during delivery | 🔴 **Parts II–III. Everything above suspends.** |

**Engagement close.** No engagement is closed until:

- [ ] Every `DP-` child task is closed or formally descoped
- [ ] All deliverables accepted in writing by the client
- [ ] **Client data destroyed per Part VI §6.2, with a certificate issued**
- [ ] Access to client systems confirmed revoked, from both sides
- [ ] Testing infrastructure decommissioned (§7.9 T-1)
- [ ] EAR filed to the Armory at final revision
- [ ] Retrospective held and its findings registered
- [ ] Revenue concentration and capacity model updated

> **The destruction step is the one that decays.** An engagement that ends
> successfully feels finished the day the client says thank you. It is not
> finished until we no longer hold their data — and per Part VI §6.3, the archive
> of everything we have ever held is precisely what makes this firm a target.

---

# Appendix A — War Room Card

> **Print this. Laminate it. It is useless in a Google Doc during an outage.**

```
╔══════════════════════════════════════════════════════════════════════════╗
║  DIGITAL POINT — INCIDENT WAR ROOM CARD              DP-SOP-EXEC-001     ║
╠══════════════════════════════════════════════════════════════════════════╣
║                                                                          ║
║  1. CONTAIN. DO NOT DIAGNOSE.                                            ║
║  2. PRESERVE EVIDENCE BEFORE YOU REBUILD.                                ║
║  3. IF YOU ARE NOT CERTAIN — STOP. ESCALATE. DO NOT GUESS.               ║
║  4. NOBODY TALKS EXTERNALLY EXCEPT THE COMMS LEAD.                       ║
║                                                                          ║
╠══════════════════════════════════════════════════════════════════════════╣
║  DECLARE                                                                 ║
║  Any engineer may declare SEV-1. Only the CTO may stand it down.         ║
║  State: "SEV-<n> declared, <timestamp>, IC is <name>."                   ║
║                                                                          ║
║  ROLES                                                                   ║
║  IC ............ Duke   (commands; does not touch systems)               ║
║  Tech Lead ..... Rodney (executes containment)                           ║
║  Recorder ...... Kelvin (records only; touches nothing)                  ║
║  Comms ......... Nadia  (sole external voice, DP-SOP-PR-001)             ║
║  Sponsor ....... Dylan  (client / regulatory / legal authority)          ║
║  Escalation: Duke → Dylan → Rodney. IC is NEVER vacant.                  ║
║                                                                          ║
╠══════════════════════════════════════════════════════════════════════════╣
║  FIRST 15 MINUTES                                                        ║
║   [ ] Declare + name IC in writing                                       ║
║   [ ] Recorder opens timeline                                            ║
║   [ ] Revoke compromised credential                                      ║
║   [ ] Terminate affected sessions                                        ║
║   [ ] Uncertain of scope? → vercel rollback                              ║
║   [ ] Destructive DDL suspected? → STOP ALL WRITES NOW                   ║
║   [ ] Do NOT delete anything. Do NOT redeploy before capture.            ║
║                                                                          ║
╠══════════════════════════════════════════════════════════════════════════╣
║  EMERGENCY COMMANDS                                                      ║
║   vercel rollback <deployment-id> --scope digital-point                  ║
║   REVOKE ALL ON public.<table> FROM anon, authenticated;                 ║
║   Supabase → Settings → API → rotate JWT secret  (signs everyone out)    ║
║   Supabase → Database → Backups → PITR                                   ║
║                                                                          ║
║  R-05 PROBE — run it first, run it last                                  ║
║   curl -s "$URL/rest/v1/invoices?select=*" \                             ║
║     -H "apikey: $ANON_KEY" -H "Authorization: Bearer $TIER3_TOKEN"       ║
║   EXPECTED: []   ANYTHING ELSE: SEV-1                                    ║
║                                                                          ║
╠══════════════════════════════════════════════════════════════════════════╣
║  STANDING HAZARD                                                         ║
║   99999999999999_master_schema_reset.sql — DROP SCHEMA public CASCADE    ║
║   Sorts LAST. First suspect on any data-loss event. See IR-D.            ║
╚══════════════════════════════════════════════════════════════════════════╝
```

---

# Appendix B — Forensic Query Library

```sql
-- FQ-01 — POLICY SNAPSHOT. Run FIRST in any RLS incident, before changes.
SELECT schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
FROM   pg_policies WHERE schemaname='public' ORDER BY tablename, cmd;

-- FQ-02 — IDENTITY RESOLUTION. auth.uid() → named person + clearance.
SELECT p.id, p.full_name, p.tier, p.department, u.email,
       u.last_sign_in_at, u.created_at
FROM   public.profiles p JOIN auth.users u ON u.id = p.id
WHERE  p.id = '<uuid>';

-- FQ-03 — DDL DETECTION. Postgres logs, Supabase Logs Explorer.
--   Search for: DROP | TRUNCATE | ALTER POLICY | CREATE POLICY | GRANT | REVOKE
--   Widen the window to anchor −72h. Capture output before analysis.

-- FQ-04 — PRIVILEGE ESCALATION CHECK. Any tier value that should not exist.
SELECT id, full_name, tier, department, created_at
FROM   public.profiles WHERE tier = 1;
-- EXPECTED: exactly two rows — Dylan and Duke. A third is SEV-1.

-- FQ-05 — PERSISTENCE CHECK. Objects created during the incident window.
SELECT n.nspname, p.proname, p.prosecdef
FROM   pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE  n.nspname NOT IN ('pg_catalog','information_schema')
  AND  p.prosecdef;   -- every SECURITY DEFINER function; justify each one

SELECT event_object_schema, event_object_table, trigger_name, action_statement
FROM   information_schema.triggers
WHERE  trigger_schema NOT IN ('pg_catalog','information_schema');

-- FQ-06 — SESSION TERMINATION. Revoke all refresh tokens for one identity.
--   Supabase Dashboard → Authentication → Users → <user> → Sign out
--   Or admin API: auth.admin.signOut(user_id, 'global')
--   ⚠ Service role required — use the audited admin client only,
--     and record the use in the incident timeline.

-- FQ-07 — DATA EXPOSURE SCOPE. Financial row counts for reconciliation.
SELECT 'invoices' t, count(*) FROM public.invoices
UNION ALL SELECT 'expenses', count(*) FROM public.expenses
UNION ALL SELECT 'project_budgets', count(*) FROM public.project_budgets
UNION ALL SELECT 'tasks', count(*) FROM public.tasks
UNION ALL SELECT 'profiles', count(*) FROM public.profiles;

-- FQ-08 — GRANT AUDIT. The layer BENEATH RLS. A missing grant beats a
-- missing policy; a broad grant with no policy is an open door.
SELECT table_name, grantee, privilege_type
FROM   information_schema.role_table_grants
WHERE  table_schema='public' AND grantee IN ('anon','authenticated')
ORDER  BY table_name, grantee;
```

---

# Appendix C — Incident Declaration Template

```markdown
## 🔴 INCIDENT DECLARED — EX-INCIDENT-<id>

**SEVERITY:**        SEV-<n>
**DECLARED BY:**     <name>
**DECLARED AT:**     <UTC timestamp>
**INCIDENT COMMANDER:** <name> — assumed command at <UTC timestamp>

**CLASS:**           IR-A / IR-B / IR-C / IR-D / IR-E / Unclassified
**TRIGGER:**         <what was observed — observation only, no theory>

**SYSTEMS AFFECTED:** <known so far>
**CLIENT DATA:**     Yes / No / Unknown  ← if Yes or Unknown → COUNSEL NOW
**PERSONAL DATA:**   Yes / No / Unknown  ← if Yes or Unknown → COUNSEL NOW

**IMMEDIATE ACTIONS TAKEN:**
- <UTC> — <action> — <by whom>

**CONTAINMENT STATUS:** Not started / In progress / Contained
**EVIDENCE CAPTURE:**   Not started / In progress / Complete

**ROLES**
IC: <name>  ·  Tech Lead: <name>  ·  Recorder: <name>
Comms: <name>  ·  Sponsor: <name>

**COMMS POSTURE:** 🔒 INTERNAL ONLY until Executive Sponsor authorizes otherwise.
**NEXT UPDATE:** <UTC timestamp — commit to it and deliver it>
```

---

# Appendix D — Open Findings Register (Cumulative)

Carried forward from `DP-SOP-ENG-001` Appendix D, extended by this document.

| ID | Finding | Severity | Owner | Ref |
|---|---|---|---|---|
| `DP-FIND-01` | `99999999999999_master_schema_reset.sql` armed in live migration path | 🔴 Critical | Duke | IR-D |
| `DP-FIND-02` | Executive Vault mount lacks tier predicate (L2 gap) | 🔴 Critical | Rodney | `ENG-001` §6.2 |
| `DP-FIND-03` | `tasks.status` enum contradiction | 🟠 High | Rodney | `ENG-001` §2.4 |
| `DP-FIND-04` | `public.tasks` RLS not confirmed symmetric — **read-exposure class** | 🔴 Critical | Duke | IR-B |
| `DP-FIND-05` | Unlocated `digest()` call site — audit-trigger hypothesis unproven | 🟡 Medium | Kelvin | §5.2 |
| `DP-FIND-06` | No pre-push hook; Execution Contract relies on manual discipline | 🟡 Medium | Rodney | `ENG-001` §3.2 |
| `DP-FIND-07` | No `fontFamily` tokens in `tailwind.config.ts` | 🟢 Low | Kenneth | `DSN-001` |
| **`DP-FIND-08`** | **Tripwires TW-01 → TW-10 specified but not automated — no active detection** | 🔴 **Critical** | Kelvin | §2.1 |
| **`DP-FIND-09`** | **No durable log export; forensic window limited to platform retention** | 🟠 **High** | Kelvin | §5.3 |
| **`DP-FIND-10`** | **Application audit log is client-state only — no tamper-evident server-side trail** | 🔴 **Critical** | Duke | §5.2 |
| **`DP-FIND-11`** | **MFA enrolment across Tier 1/Tier 2 not verified** | 🟠 **High** | Dylan | §4.3 |
| **`DP-FIND-12`** | **PITR restore never exercised — untested backup** | 🟠 **High** | Rodney | §4.5 |

> **The reading of this register.** `DP-FIND-08` and `DP-FIND-10` together mean
> Digital Point currently has **no reliable means of detecting a breach in
> progress and no tamper-evident record of one after the fact.** Every playbook
> in Part III assumes a detection event that nothing is currently generating.
>
> This is stated plainly rather than softened because the purpose of an honest
> incident response document is to be accurate about the conditions under which
> it will actually be used.

---

# Appendix E — Engagement Intake Record

Filed at §11.2 for **every** signal, accepted or declined.

```markdown
# ENGAGEMENT INTAKE — DP-ENG-<NNN>

**Signal received:** <date>   **Source:** <referral | direct | tender | expansion>
**Received by:** <name>       **Client:** <organisation>
**Client contact:** <name, role, and evidence of authority over in-scope systems>

## REQUESTED
<What they have asked for, in their words.>

## QUALIFICATION  (§11.2 — every criterion answered, none skipped)
| # | Criterion | Result | Notes |
|---|-----------|--------|-------|
| Q-1 | Capability      | PASS / FAIL | |
| Q-2 | Capacity        | PASS / FAIL | |
| Q-3 | Authorization   | PASS / FAIL | |
| Q-4 | Legal           | PASS / FAIL | counsel ref: |
| Q-5 | Ethical         | PASS / FAIL | |
| Q-6 | Data exposure   | PASS / FAIL | classification: C-_ |
| Q-7 | Concentration   | PASS / FAIL | post-award %: |
| Q-8 | Conflict        | PASS / FAIL | |

## DECISION
ACCEPT / DECLINE / HOLD — <reasoning>

**Dylan:** ______________   **Duke (technical veto):** ______________
**Date:** ______________

## IF DECLINED
Reason given to client: <what we actually said>
Recorded for pipeline learning: <what we would need to accept next time>
```

---

# Appendix F — Task Delegation Contract

The §11.7 template, in issuable form. **A delegation missing any section may be
returned by the receiving department head.**

```markdown
# TASK: DP-<NNN>          Parent: EX-<NNN>          Engagement: DP-ENG-<NNN>

**Department:** ____________   **Owner:** ____________  (named individual)
**Due:** ____________          **Classification:** C-0 | C-1 | C-2 | C-3
**Blocks:** ____________       **Blocked by:** ____________

## OBJECTIVE
<One paragraph. What, and why it matters to the engagement. Not how.>

## IN SCOPE — exhaustive
-

## OUT OF SCOPE — explicit
- ❌
- ❌

## PRECONDITIONS  (with verification method for each)
- [ ]

## ACCEPTANCE CRITERIA  (verifiable, not opinion)
- [ ]
- [ ] `npx tsc --noEmit` · `npm run lint` · `npx next build` — where code is produced

## CONTEXT
EAR reference: DP-ENG-<NNN> §__
Client constraints bearing on this task:

## ESCALATE IF
- <Stop-Loss conditions specific to this task>

---
**Issued by:** ____________  **Date:** ______
**Accepted by:** ____________  **Date:** ______
**Returned for completion:** ☐  Reason: ____________
```

---

# Appendix G — Audit & Red Team Execution Log

Filed with the evidence pack for every audit run (§4.7) and every offensive
engagement (§7.6).

```markdown
# EXECUTION LOG — <A-n | RT-nnn> — <date>

**Type:**        AUDIT (internal) | AUDIT (client) | RED TEAM (internal) | RED TEAM (client)
**Operator:**    <named — §4.0 / §7.6>
**Witness:**     <second founder — mandatory for production reads, §4.7 E-3>
**Authority:**   <standing dual-key ref | client authorization ref>
**Window:**      <start UTC> → <end UTC>
**Target:**      <system, environment, explicit scope>
**Out of scope:** <enumerated — §7.6 X-1>
**Credential:**  <which, and why appropriate under §4.7 E-5>

## ACTIVITY  (continuous, UTC, not reconstructed — §7.6 X-4)
| Time | Action | Result |
|------|--------|--------|

## CHANGES MADE
NONE   ← §4.7 E-2 for audits. Any other value invalidates the run.

## STOP CONDITIONS
Invoked: YES / NO   If yes: <which, when, what followed>

## DETECTION FOOTPRINT   (§7.7 I-7 — mandatory on red team runs)
- Was this activity detected?  YES / NO
- By what?  <tripwire, log source, human>
- Time to detection:  <duration, or NOT DETECTED>
- ⚠ NOT DETECTED is itself a finding. Register it.

## SCOPE COVERED
## SCOPE NOT COVERED   (§4.7 E-4 — named explicitly, never implied)

## FINDINGS
| ID | Description | Severity | Owner | Retest due |

## CLOSE-OUT
- [ ] Evidence hashed; MANIFEST.sha256 recorded
- [ ] Access obtained during the run confirmed revoked  (§7.6 X-2)
- [ ] Testing infrastructure decommissioned  (§7.9 T-1)
- [ ] Artifacts destroyed / filed to Executive Vault as C-3
- [ ] Purple team loop completed  (§7.8)

**Operator:** ____________  **Countersigned:** ____________  **Date:** ______
```

---

## Document Control

| Rev | Date | Author | Change |
|---|---|---|---|
| 1.0 | 2026-08-03 | Operations Architecture | Initial issue. Establishes IR lifecycle, five containment playbooks, eight audit directives, forensic methodology, client data doctrine, pentest ROE, and OSINT governance. Registers `DP-FIND-08` → `DP-FIND-12`. |
| **2.0** | **2026-08-04** | **Office of the Executive Director** | **Scope expansion under executive directive. Adds Part 0 (Founders' Command), §4.0 and §4.7–4.9 (Operator Doctrine, audit execution model, client audits, audit independence), §7.0 and §7.6–7.9 (Red Team Charter, operating model, internal red teaming, purple team loop, operator and tooling governance), Part XI (Project Ingestion & Task Delegation), and Appendices E–G. NOTHING REMOVED — all Rev 1.0 playbooks, matrices, threat model, notification rules, and governance preserved verbatim.** |

**Related documents**

- `DP-SOP-ENG-001` — Next.js Production Deployment Runbook *(parent)*
- `DP-SOP-PR-001` — Crisis Communication & Public Release Flow *(all external messaging)*
- `DP-SOP-DAT-001` — Data Modernization & BI Protocol *(log pipelines, access analytics)*
- `DP-SOP-DSN-001` — Brand & UI Guidelines

---

*Digital Point — Secure by design. Contain first. Preserve always. Never guess.*
