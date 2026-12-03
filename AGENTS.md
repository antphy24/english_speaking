# HreFSpeak Agent Instructions

## Scope
- Frontend lives in `frontend/` (Vite, React 18, Tailwind CSS 3); backend is FastAPI.
- Follow `DESIGN.md` before changing UI.
- Work on a feature branch and keep changes small. Never push to or modify `main`.
- Do not merge pull requests unless the user explicitly authorizes it.

## Safety and boundaries
- Never read, print, modify, or commit `.env*`, service-account JSON, API keys, private exports, student records, or other personal data.
- Do not change backend routes, AI prompts, model providers, scoring, authentication, database integrations, or request/response contracts during visual foundation work.
- Do not introduce dependencies or replace the existing UI primitives without a demonstrated need.

## Design
- Preserve Plus Jakarta Sans, the royal-blue HreFSpeak brand, existing RGB CSS tokens, light/dark palettes, and the `.dark` theme class.
- Use `brand` for identity and primary actions; `accent` is neutral.
- Preserve recording controls, touch/pointer interactions, audio states, swipe navigation, safe-area spacing, focus styles, and reduced-motion support.
- Keep the product focused and remove redundant labels/helper text only when behavior and comprehension remain clear.

## Validation
- Run `npm run build` and `npm run lint` from `frontend/` when possible.
- For UI changes, check the affected screen in light and dark themes and at phone/tablet/desktop widths.
- Report pre-existing failures separately; do not fix unrelated issues as part of a design task.
