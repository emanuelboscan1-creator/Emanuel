# Project memory

## Product intent & audience

- Web app for a martial-arts dojo ("Dojo Kemono") where students confirm attendance to scheduled classes.
- Primary users: the instructor (sensei Felipe) and their students.
- UI language: Spanish.
- Core flows: view scheduled classes, confirm/cancel attendance, see who's going and remaining spots, real-time updates.
- Future feature flagged: instructor admin panel to create/edit classes (not yet built).

## Brand personality & voice

- Dojo name: "Dojo Kemono"; instructor referred to as "Sensei Felipe".
- Practical, clear, community-oriented tone; dojo-appropriate Spanish terminology throughout.

## Visual design & UX direction

- Color palette: black background with gold (dorado) accents — buttons, badges, initials lists, alerts.
- Class cards show day, time, sensei, location, and remaining spots.
- Students confirm by entering their name; name remembered on return (localStorage).
- Confirmed students shown as initials.
- Class auto-marks as "completa" when max capacity (35) reached.
- Real-time list updates without reload (Supabase subscriptions).
- Built with Vite + React, Tailwind CSS, lucide-react icons; `@/` path alias for `src/`.

## Decisions, constraints & rationale

- Max class capacity set to 35 students per class.
- Supabase used as database/backend with real-time subscriptions.
- RLS/data rules: classes visible to all; confirmations can be created and cancelled but not otherwise modified; classes cannot be deleted by students.
- Seed data includes two classes (7–8 pm and 8–9 pm) with 35-student capacity.
- No custom UI packages installed; sticking to template defaults (JSX + Tailwind + lucide-react).
- Global `.bolt/prompt` contains authoritative UI/tech instructions; not duplicated here.

## Open questions & assumptions

- No authentication in place yet — students self-identify by name only.
- Admin/instructor class management panel is planned but not implemented.
- Assumed max-capacity per class is a stored field on each class record.
- Whether multiple students could share the same name or need a unique identifier is unresolved.