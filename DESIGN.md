# HreFSpeak Design Contract

## Purpose

HreFSpeak is a focused speaking-practice and assessment product. The interface should feel calm, clear, responsive, and dependable while keeping the microphone and speaking workflow immediately understandable.

## Foundation

- Keep the existing Vite + React + Tailwind CSS 3 architecture. Do not migrate this app to Next.js, Tailwind 4, or a monorepo.
- Use Plus Jakarta Sans, already loaded by `index.html`.
- Preserve the HreFSpeak orange identity (`--c-brand`, the logo colour `#d9541e`, deepened to `#c2461a` for button contrast) and the existing HreF/Speak wordmark treatment.
- Keep the RGB-channel token convention in `src/index.css`; use Tailwind utilities backed by those tokens.
- Use semantic roles: canvas, surface, muted surface, line, ink, brand, status, info, and selection.
- `accent` is neutral. Do not use it as a synonym for the HreFSpeak brand; use `brand` for primary actions and identity.
- Keep light and dark palettes hand-tuned. Dark mode is the `.dark` class on `html`.
- Keep existing theme bootstrap and toggle behavior unchanged in this foundation pass.
- Prefer the existing Lucide React icon library and existing UI primitives in `src/components/UI`.
- Use a 4px spacing rhythm, compact readable type, border-first surfaces, restrained shadows, and short ease-out transitions.
- Keep visible keyboard focus, sufficient contrast, and reduced-motion support.

## Product-specific invariants

Do not visually simplify away or break:
- microphone recording, pointer/touch recording behavior, recording state, and level indicators;
- speech recognition, text-to-speech, audio playback, or permission/error states;
- read-aloud, IELTS Q&A, conversation, debate, and assessment workflows;
- score breakdowns, feedback, transcripts, and leaderboard data;
- mobile touch targets, horizontal swipe rows, safe-area spacing, and input zoom prevention;
- loading, network status, confirmation, and toast feedback.

## Implementation boundaries

- This is a frontend design foundation only. Do not change FastAPI routes, AI prompts/providers, scoring, Supabase/Google Sheets integrations, environment variables, secrets, or data contracts.
- Do not refactor routing, authentication, state management, or recording logic as part of a visual change.
- Do not replace the existing UI kit or introduce a new component library.
- Prefer small, local changes. Refactor one screen group at a time and preserve behavior.
- Do not add dependencies without a concrete need.
- Do not inspect or expose `.env*`, service-account JSON, private exports, student records, or other personal data.

## Responsive and accessibility expectations

- Preserve the existing phone-first refinements and swipeable navigation in `AppShell`.
- Do not assume a desktop-only pointer. Test touch and keyboard interaction for controls that affect recording or navigation.
- Use semantic buttons/links, accessible names, visible focus, and status announcements.
- Support reduced motion. Do not remove safe-area handling or the 16px mobile form-control sizing.

## Validation

From `frontend/`:
- `npm run build`
- `npm run lint`

For screen-level work, manually check light and dark themes and the relevant speaking mode. For recording-related screens, verify idle, recording, stopping, error, and disabled states without changing backend behavior.


## HreF app launcher shell extension

- The shared `AppShell` adds a compact `HreF Institute Portal` icon link beside the existing HreFSpeak logo in both the phone top bar and desktop sidebar.
- The link returns to `https://href.institute`. HreFSpeak currently has a separate authentication backend and is not listed in the Portal app grid; keep the label as a Portal link until the two access systems are intentionally integrated.
- Preserve the Plus Jakarta Sans identity, blue theme tokens, existing theme toggle, swipeable mobile navigation, safe-area refinements, and current sign-out behavior.
- Do not move or resize recording controls, alter microphone/touch interactions, or change speech, scoring, routing, or backend behavior.
