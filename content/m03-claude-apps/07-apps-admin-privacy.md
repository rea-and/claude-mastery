---
id: apps-admin-privacy
title: "Team & Enterprise administration and privacy"
minutes: 35
level: intermediate
certs: ["CCAO-F:responsible-use", "CCAO-F:products", "CCAR-P:governance", "CCDV-F:security"]
summary: "Understand how organisations govern Claude (roles, SSO/SCIM, analytics, spend, connector and Skill policy, retention, training terms, audit logs and the Compliance API) and what that means for you as a user handling sensitive data."
---

When a company rolls out Claude, its legal, security and IT teams ask the same questions. Who can sign in? What data goes where? Is it used for training? How long is it kept? Can we audit it? Which tools can reach our systems? As a power user you need these answers too. They tell you what you may paste, which connectors you'll see, why a model is missing from your picker, and how to answer a colleague who says "isn't this training on our data?". This lesson covers the user-facing view of administration and privacy in the Claude apps. API-side org governance (Admin API, workspaces, spend limits for developers) is in [Organizational governance](lesson:sec-governance), and compliance programmes in [Secrets, data privacy and compliance](lesson:sec-secrets-data).

## Consumer vs commercial: the distinction that answers most questions

| | Consumer (Free, Pro, Max, Ultra) | Commercial (Team, Enterprise, API, Gov, Education) |
|---|---|---|
| Terms | Consumer Terms | Commercial Terms |
| Model training on your chats | **Your choice** via the *Help improve Claude* setting | **Not used for training by default** |
| Retention if training opted in | Up to **5 years** (new/resumed chats) | n/a |
| Retention otherwise | Deleted chats removed from back-end within **30 days** | 30 days standard. Enterprise can set **custom retention** |
| Admin control | None (individual) | Owners/admins, SSO, policies |

Background: in **August 2025** Anthropic updated its consumer terms. Free, Pro and Max users (including when using Claude Code from those accounts) were asked to choose whether their chats may be used to improve models, with a deadline of **8 October 2025**. Opting in extends retention to five years for new or resumed chats. Not opting in keeps the 30-day back-end deletion of deleted chats. Commercial products, including Team and Enterprise, the API, and Claude via Bedrock or Vertex, were **excluded** from that change. The setting lives at **Settings → Privacy (Data privacy controls) → Help improve Claude**. Turning it off stops future use but can't remove data from training runs that already happened.

**Feedback is a special case on every plan.** When you press thumbs up or down, the related conversation may be stored (de-linked from your identity) for up to five years and used for research and training, even on commercial plans. On Team and Enterprise, Owners can disable feedback with the *Rate chats* setting. Tell colleagues: **don't rate chats that contain confidential material** unless your org has cleared it.

:::exam
A classic CCAO-F item: "An employee on the company's **Team** plan worries their client data will train Claude." The correct answer is that commercial plans aren't used for training by default, with feedback submissions as the noted exception. A distractor tells them to turn on incognito, which concerns history and memory, not commercial training terms. Another says Team data is used unless they opt out, which describes consumer terms.
:::

## Roles

| Role | Can do | Can't do |
|---|---|---|
| **Primary Owner** (exactly one) | Everything, including org-level privacy settings (Compliance API, HIPAA, data export), transferring Primary Owner | Be removed by SCIM or "sign out everywhere" |
| **Owner** | Billing, settings, connectors, Skills, members, everything except managing the Primary Owner role | Remove themselves |
| **Admin** | Member management: invite, remove, export member list | Billing |
| **User / Member** | Use Claude within policy | Change org settings |
| **Custom roles** (Enterprise) | Fine-grained: seven permission areas (Identity & Access, Billing, Analytics, Privacy, User Management, Libraries, Directory), each No access / Can view / Can manage, plus capability, connector and model tabs | Note: a role with *Identity & Access: Manage* can edit roles, including its own, so assign it sparingly |

Invites expire after 21 days, and a pending invite holds a seat. Team defaults are friendlier (invite links and member-to-member invites on). Enterprise defaults are stricter.

## Identity: SSO, domain verification, JIT and SCIM

```mermaid
flowchart LR
  IdP["Identity provider (Okta, Entra ID, Google...)"] -->|"SAML 2.0 / OIDC"| SSO[Claude SSO]
  IdP -->|"SCIM (Enterprise)"| PROV[User & group provisioning]
  DNS["DNS TXT record"] --> DV[Domain verification]
  DV --> CAP["Domain capture (Enterprise): migrate personal accounts"]
  PROV --> ROLES["Group mappings → roles & seat tiers"]
  SSO --> U[Members sign in]
  ROLES --> U
```

- **SSO** (Team and Enterprise) supports **SAML 2.0 and OIDC**, with guides for Okta, Microsoft Entra ID, Google, OneLogin and JumpCloud.
- **Domain verification** uses a DNS TXT record. Once your parent org verifies a domain, no other org can claim it.
- **Domain capture** (Enterprise only) can **migrate existing personal accounts** on your domain into the Enterprise org. It is one-way. Users choose to bring their data over or start fresh. Team can verify a domain and block new personal sign-ups, but it can't migrate existing accounts.
- **JIT provisioning** (Team and Enterprise) creates the account at first login. Deprovisioning is manual: an unassigned user can't log in but keeps their seat until removed.
- **SCIM** (**Enterprise only**, not Team) provisions users before first login and deprovisions automatically. **Group mappings** assign roles and seat tiers, and users get the highest role across their groups. Changes can take up to about 15 minutes.

Why it matters to users: with SCIM, leaving a group can remove your access or downgrade your seat automatically. If your seat type changes overnight, check with IT before filing a bug.

## Usage analytics and spend

- **Analytics dashboards**: Team (Owners) and Enterprise (Owners and Admins; spend hidden from Admins) can see adoption and activity, such as active users, and on Enterprise usage of artifacts, files, Skills and connectors by SCIM group. Claude Code has its own analytics. Enterprise also has an **Analytics API** (keys generated by the Primary Owner) and an "analytics chat" that answers plain-language questions about usage.
- **Spend controls**: Owners can turn on **extra usage** and set an **org-wide cap**. Enterprise adds group and per-user caps. Admins get alerts at **75% and 90%** of the org cap, users see notices at 75% and 95% of their own limit, and users can request an increase in-product. At an individual cap you're paused until month end. At the org cap everyone is blocked until the next period or until the cap is raised. Team buys usage credits in advance. Seat-based Enterprise is billed in arrears.
- **Model entitlements** (Enterprise): admins can set default models and restrict models or effort levels per role. That's why your picker may differ from a colleague's.

## Capability, connector and Skill governance

Owners decide what members can use, mostly under **Organization settings**:

| Area | Typical controls |
|---|---|
| **Capabilities** | Web search, code execution / file creation (and its network egress level), memory, artifacts sharing/external sharing, Claude in Chrome, computer use, agentic tasks & Auto mode availability |
| **Connectors** | Which directory and custom connectors exist for the org. **Enterprise-managed auth** (IdP-managed, requires SSO) ties connector access to identity, and IdP deprovisioning removes it. Admins choose which **roles** get each connector and can narrow scopes. They can require managed authorization only, which blocks personal connectors, and force approval for write tools |
| **Skills & plugins** | Turn Skills on (requires code execution), disable user-created Skills, provision org Skills (on by default, users can switch off but not delete), publishing policy (*Requires review / Open / Off*), Enterprise skill/plugin **security scanning**, plugin states (installed by default / available / required / not available) |
| **Desktop** | Extension directory allowlist, enterprise policies that override in-app settings |
| **Sharing** | Project sharing, artifact external sharing |

:::pitfall SCIM suspension ≠ connector revocation
In managed connector setups, **IdP deprovisioning** removes connector access, but a **SCIM suspension** alone may not; deletion does. Offboarding runbooks should cover connector access explicitly. This is a good example of why governance needs a checklist rather than assumptions.
:::

## Data retention and deletion

- **Standard**: a chat you delete disappears from your history immediately and from back-end storage **within 30 days**. Content flagged for Usage Policy violations may be kept longer: inputs and outputs up to 2 years, classifier scores up to 7 years.
- **Enterprise custom retention** (set by the Primary Owner or an Owner under Organization settings → Data and privacy): minimum **30 days**, default **indefinite**, with separate periods for chats, Projects and artifacts. A Project's period overrides its chats'. **Artifacts with public links aren't deleted by retention.** Shortening a period schedules irreversible deletion, run by a daily job. Some surfaces are out of scope; check current docs for the list (for example Claude Tag and some cloud agent surfaces).
- **Incognito chats** are still retained, 30 days by default or per custom retention, and are **included in data exports and the Compliance API** ([claude.ai essentials](lesson:apps-claude-ai-essentials)).
- **Agentic tasks** you delete are purged within 30 days.

## Audit logs and the Compliance API

- **Audit logs** (Enterprise): Owners export the last **180 days** of events: logins, settings changes, retention changes, sharing and so on. The download link is emailed and valid 24 hours. Logs carry **IDs, not chat content or titles**.
- **Compliance API** (Enterprise, enabled by the Primary Owner): programmatic access to audit events **and content** (chats, files, Projects, sessions) for eDiscovery, DLP and legal hold tooling. It's an HTTP API (`/v1/compliance/*`) authenticated with an API key.

For users the practical point is this: **on an Enterprise account, assume your conversations are retrievable by authorised compliance staff**, the same as email.

## Network and regulatory controls

- **IP allowlisting** (Enterprise): restrict access to corporate IP ranges (CIDR), set up via Anthropic. Some surfaces aren't covered, and Claude via cloud providers is governed by those providers.
- **HIPAA-ready Enterprise**: only Enterprise, enabled by the Primary Owner by accepting a BAA. It's one-way and **disables features that aren't covered**. The Trust Center implementation guide lists which features are covered, available but not covered, or disabled. Never put PHI into Claude unless your org has this configured and policy allows it.
- **Data residency**: usage-based Enterprise can force **US-only inference**, at a price premium. It covers inference, not storage location; check current docs.
- **Memory defaults**: HIPAA, government and some education orgs start with memory off ([Projects & memory](lesson:apps-projects-memory)).

## The user's responsibilities

Admin controls set the boundaries. Your judgement covers everything inside them. A practical policy for knowledge workers, aligned with the *Diligence* competency in [AI Fluency](lesson:ai-fluency):

1. **Know your account type.** Personal Pro or company Team/Enterprise? Never use a personal account for company confidential data unless policy explicitly allows it.
2. **Classify before you paste.** Public, internal, confidential, regulated (PII/PHI/PCI). Regulated data needs an approved configuration. Minimise and redact what isn't needed: "Client A", not the name; last four digits only.
3. **Mind the side doors**: thumbs-up/down feedback, public share links, public artifacts, broad Slack channels, connectors with write access.
4. **Follow the org's AI policy and escalation path.** When a use case isn't clearly allowed (for example processing candidate CVs, or medical information), ask the designated approver before starting, not after.
5. **Disclose AI involvement** where your organisation or the context requires it, and keep humans accountable for decisions.

```mermaid
flowchart TD
  D[Data you want to use] --> C{"Regulated? (PHI, PCI, special-category PII)"}
  C -->|yes| H{"Org has approved config? (e.g. HIPAA-ready) and policy allows?"}
  H -->|no| STOP["Don't use Claude; escalate to policy owner"]
  H -->|yes| GO1["Proceed within config; minimise data"]
  C -->|no| A{"Company confidential?"}
  A -->|yes| B{"Using company Team/Enterprise account?"}
  B -->|no| STOP2["Switch to company account"]
  B -->|yes| GO2["Proceed; avoid feedback/public sharing"]
  A -->|no| GO3[Proceed]
```

:::key
- **Consumer vs commercial** answers most privacy questions. Commercial (Team/Enterprise/API) isn't used for training by default. Consumer users choose via *Help improve Claude* (opted in means 5-year retention).
- **Feedback ratings** can store a conversation for up to 5 years even on commercial plans. Owners can disable rating.
- Roles: one **Primary Owner**, Owners (billing), Admins (members), Users, and Enterprise **custom roles**.
- **SSO** on Team and Enterprise. **SCIM, audit logs, Compliance API, custom retention, IP allowlisting, HIPAA-ready** are Enterprise.
- Custom retention: minimum 30 days, default indefinite. **Public-link artifacts survive retention.** Incognito is still retained and exportable.
- Owners govern capabilities, connectors (managed auth, per-role, write approvals) and Skills (provisioning, publishing review, scanning).
- User duty: classify data, use the right account, minimise, avoid side doors, escalate unclear cases.
:::

```quiz
[
  { "q": "An employee using the company Team plan asks whether their chats containing client data will be used to train Claude. What is accurate?", "options": [ "Yes, unless they opt out in settings", "No by default; rated feedback is the exception", "Only when they use the mobile app rather than web", "No, but only while incognito mode is switched on" ], "answer": 1, "explain": "Commercial plans aren't used for training by default. Thumbs-up/down feedback is the notable exception, and Owners can disable it. Incognito governs history and memory, not commercial training terms." },
  { "q": "A 400-person company needs automatic user deprovisioning from its IdP, audit log export and a Compliance API feed for eDiscovery. Which plan is required?", "options": [ "Team with SSO enabled", "Enterprise", "Max for each employee", "Team with premium seats" ], "answer": 1, "explain": "SCIM, audit logs and the Compliance API are Enterprise features. Team supports SSO and JIT provisioning but not SCIM." },
  { "q": "An Enterprise org sets a 60-day retention period. Which item could still exist after 60 days?", "options": [ "An old incognito chat", "A chat inside a Project with no override", "An artifact that has a public link", "A deleted agentic task from last quarter" ], "answer": 2, "explain": "Retention policies don't delete artifacts with public links. They must be unpublished. Incognito chats follow the org's retention period." },
  { "q": "A consumer Pro user opted in to 'Help improve Claude'. What changes for their new chats?", "options": [ "Nothing, because Pro data is never used", "They may train models; kept up to 5 years", "They are deleted after 30 days", "They become visible to other customers" ], "answer": 1, "explain": "Under the consumer terms update, an opted-in user's new or resumed chats may be used to improve models and are retained for up to five years." },
  { "q": "An analyst wants to analyse patient records with Claude at a hospital whose Claude Enterprise org hasn't enabled the HIPAA-ready configuration. What should they do?", "options": [ "Use incognito so nothing is retained afterwards", "Strip names and use a personal Pro account", "Don't use Claude for PHI; escalate", "Turn off memory, then upload the records" ], "answer": 2, "explain": "PHI requires an approved configuration (HIPAA-ready Enterprise with a BAA) and policy permission. Incognito, memory-off or a personal account doesn't make it compliant." }
]
```

```flashcards
[
  {"front": "Consumer training setting", "back": "'Help improve Claude' (Free/Pro/Max/Ultra). Opted in: chats may train models, retained up to 5 years. Off: 30-day deletion of deleted chats."},
  {"front": "Commercial training default", "back": "Team/Enterprise/API data not used for training by default; feedback ratings are the exception (Owners can disable 'Rate chats')."},
  {"front": "Enterprise-only governance features", "back": "SCIM, audit logs, Compliance API, custom retention, IP allowlisting, HIPAA-ready, domain capture (migration), custom roles."},
  {"front": "SSO protocols", "back": "SAML 2.0 and OIDC (Team and Enterprise)."},
  {"front": "Custom retention bounds", "back": "Minimum 30 days; default indefinite; separate periods for chats, Projects, artifacts; public-link artifacts exempt."},
  {"front": "Audit log export", "back": "Enterprise Owners; last 180 days; IDs not content; emailed link valid 24h."},
  {"front": "Compliance API", "back": "Enterprise; enabled by Primary Owner; programmatic audit events + content (chats, files, Projects) for eDiscovery/DLP."},
  {"front": "Primary Owner", "back": "Exactly one per org; controls top-level privacy settings; exempt from SCIM reconciliation."},
  {"front": "Spend alert thresholds", "back": "Admins at 75% and 90% of org cap; users at 75% and 95% of their limit."}
]
```
