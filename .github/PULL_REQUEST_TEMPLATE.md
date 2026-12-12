## What and why

## Checklist
- [ ] `npx tsc --noEmit` and `npm run coverage` pass (coverage gate: 95%)
- [ ] New behaviour has tests; a bug fix has a test that fails without the fix
- [ ] Anything a user reads is in all three languages (ja / en / zh, `src/i18n.ts`)
- [ ] If it changes what is on screen: `npm run test:e2e` passes (CI runs it too; run it locally to find out sooner)
- [ ] No keys, personal data, local paths or timetable-source names in code, docs, tests or screenshots
- [ ] Docs / README / CHANGELOG updated if behaviour changed
