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
- The link returns to `https://href.institute`. HreFSpeak signs in with the shared HreF login (href-school, schema `speak`) and has its own card in the Portal app grid for people with HreFSpeak access.
- Preserve the Plus Jakarta Sans identity, orange brand tokens, existing theme toggle, swipeable mobile navigation, safe-area refinements, and current sign-out behavior.
- Do not move or resize recording controls, alter microphone/touch interactions, or change speech, scoring, routing, or backend behavior.

## Family rules as applied in HreFSpeak

- Corners: `rounded-[10px]` for controls, `rounded-xl` (12px) for cards and panels, `rounded-2xl` (16px) only for
  dialogs and the login card. Segments inside a segmented control use `rounded-md`.
- Focus: a global 2px `:focus-visible` outline in the brand colour (`index.css`); fields use `focus:border-brand
  focus:ring-1 focus:ring-brand` (2px in all). No pale rings.
- Selection is neutral: `bg-selection border-ink` (+ `ring-1 ring-inset ring-ink` on cards). Orange never marks a
  selected item, a status or a score band. Info messages use the `info` tokens.
- Tabs are underlined (2px brand line, text in ink); toggles are neutral segmented controls. No filled orange tabs.
- Charts use `--c-viz-1..5`: the app orange first, then neutral steps, each with a dark-mode value.

## HreF family (shared by every app)

- **Ground:** Paper and Night neutrals from `href-institute/brand/family/`, in every app and both themes: Paper
  `#f5f6f9`, cards white, borders `#dfe2ea`, text Ink `#16181d`, muted text `#596075`; Night `#12151d`, cards
  `#1a1e28`, borders `#2c3243`, text `#e7e9ef`, muted text `#9aa1b4`. Dark shells (HreFTrack's student and admin
  sidebars) use Night, not slate or black.
- **Family bar:** the top left of every app is the same cluster: the Institute mark (ink, or white on Night) linking
  to `https://href.institute`, a 1px hairline, then the app lockup linking to the app's home. It sits in the top bar
  or at the top of the sidebar. The Portal's access-filtered app grid is the app switcher; apps do not list other apps.
- **Wordmark:** "HreF" in the text colour and the app name in its logo colour (a lighter step of it on Night), Geist
  650 at -2% tracking, or the outlined lockup from `brand/lockup/` where the UI font is not Geist.
- **Colour budget:** the app colour appears on the mark and app name, the main button, the active navigation
  indicator, the focus ring, and progress and charts. It never fills headers, sidebars, page grounds, headings or
  cards, and there are no gradients, glows or blurred colour shapes. Navigation icons are neutral. Status colours
  stay semantic.
- **Active navigation:** the current item is in full text colour on the muted surface with a 2px app-colour line on
  its leading edge (sidebar) or under it (top bar), and carries `aria-current="page"`.
- **Shape and motion:** 10px corners for controls, 12px for cards, 16px for dialogs and the login card. Focus: 2px
  ring in the app colour. Motion about 150ms ease-out, none under reduced motion.
- **Login:** the app lockup above a 16px-corner card on Paper: "Log in" heading, labelled fields, main button in the
  app colour, one help line; role choices (student, teacher, admin) as a segmented control inside the card. Below the
  card, the small Institute line.
- **Institute line:** one quiet line with the small Institute mark and "HreF Institute", at the foot of the page or
  sidebar.
- **Labels:** sentence case. No tracked capitals.

### In HreFSpeak

- Neutral tokens in `src/index.css` (canvas, surface, line, ink) carry the family values as RGB channels; brand and status tokens stay HreFSpeak's own. The interface keeps Plus Jakarta Sans.
- `Wordmark` in `UI/Logo.jsx` draws "HreFSpeak" from the kit's outlined Geist 650 paths, so the name matches the other apps. `--c-wordmark-app` is the logo orange (lighter in dark mode).
- `AppShell` starts with the family bar (Institute mark to the Portal, hairline, lockup); the active item uses the 2px brand line (sidebar) or a brand border (phone chips) on a neutral surface. The Institute line sits under the account card and the sign-in screens.
- Teachers and admins use `UI/SidebarShell.jsx`, the shared HreF sidebar (same as HreFCode and HreFAstro): 16.5rem wide with 36px rows and 18px icons, collapses to a 4.25rem rail (remembered per device), a drawer behind a menu button below `lg`. The foot holds up to two app rows (Teachers for admins, AI scoring status), then the account menu (Change password at the portal, Log out) beside a 36px light/dark button. The teacher home is a Today page (`teacher/TodayTab.jsx`) titled "Today" with the WITA date. Students still use `AppShell` until their own step.
- A bare `border` uses the `line` token (tailwind.config.js `borderColor.DEFAULT`), so no border falls back to grey.
- Focus: 2px family ring in the brand colour (`focus-visible:ring-2 ring-brand`); text inputs use `ring-brand/30` with the brand border.
