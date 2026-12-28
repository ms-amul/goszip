# GosZip Role-Based Access Control (RBAC)

Source helpers: [badges.ts](file:///c:/Users/rajgo/Documents/Play%20Ground/chatroom/src/lib/badges.ts), [admin.ts](file:///c:/Users/rajgo/Documents/Play%20Ground/chatroom/src/lib/admin.ts)

## Role Groups

| Group | Who | Helper | Console Route |
|---|---|---|---|
| **Admins** | `role: 'admin'` (Owner), `queen` badge | `hasAdminAccess` / `getAdmin` | `/management` (Full Access) |
| **Moderators** | `moderator` badge, `assistant` badge | `hasModeratorAccess` / `getManagementViewer` | `/management` (Controlled Access) |
| **Display Ranks** | `commander`, `verified`, `vip`, `top_contributor`, `mentor`, `early_member` | — | No `/management` access |
| **Members & Guests** | Standard users & passwordless guests | `getRequestUser` | `/chat`, `/live` |

> **Note:** `commander` is strictly a display rank and does **not** grant moderator or IP-viewing permissions.

---

## `/management` Console & API Permission Matrix

| Capability / Tab | Admin (`Owner`, `Queen`) | Moderator (`Moderator`, `Assistant`) | Server Enforcement |
|---|---|---|---|
| **Overview** (KPIs, charts, locations) | Full view | View-only | `GET /api/admin/overview` (`getManagementViewer`) |
| **Users & Badges** list | View + Edit (badges, owner role, IP) + Delete / Bulk Delete | View-only + **Report** button (escalates to Admin) | `GET /api/admin/users` (`getManagementViewer`), `PATCH`/`DELETE` (`getAdmin`) |
| **Games Tracker** | View + Delete / Purge Stale / Clear Done | View-only | `GET /api/admin/games` (`getManagementViewer`), `DELETE` (`getAdmin`) |
| **Live Bots** | Full CRUD, inbox, passwords; **Impersonate (`Go`) creator-only** (`ownerAdminId === caller._id`) | Tab visible in sidebar; clicking renders **Admins Only** gate | `/api/admin/livebots*` (`getAdmin`); `POST /api/admin/livebots/[id]/session` & `Impersonate` (`ownerAdminId === caller._id`) |
| **Inactive Guests** | View + Clear inactive guests | View + **Clear inactive guests** | `GET`/`POST /api/admin/guests` (`getManagementViewer`) |
| **Cleanup & Storage** | View + Broadcast + Clear Wall/DMs + Purge Storage | **View-only** (charts & counts only) | `GET /api/admin/storage` (`getManagementViewer`), `DELETE`/Broadcast/Clear (`getAdmin`) |
| **Themes & Weather** | View + Update wallpapers & weather | View + **Update wallpapers & weather** | `POST /api/admin/theme` (`getManagementViewer`) |
| **Reports & Violations** | View + Filter + Dismiss + Resolve + **Delete Account** from Escalated Violations | View + Filter + Dismiss + **Escalate to Admin** | `GET`/`PATCH /api/management/reports` (`getManagementViewer`), `DELETE` account (`getAdmin`) |

---

## Profile IP & Message Reporting

- **Profile IP Visibility (`canViewIpInfo`)**: Admins (`Owner`, `Queen`) and Moderators (`Moderator`, `Assistant`) can view recent sign-in IP & location details in `ProfileModal`. Only Admins can set custom IP overrides.
- **Auto Reply (`canUseAutoReply`)**: Eligible for Admins (`Owner`, `Queen`) and Moderators (`Moderator`, `Assistant`).
- **Message Reporting (`POST /api/reports`)**: Any authenticated member can report another user's message in DMs or Rooms (never their own messages) via the message action popover (`ReportDrawerModal`).
