# Tests

Unit and DOM tests (`*.test.mjs`) plus the rules test matrix (`rules-matrix.md`). Run:

```
node --test "@ Creator/tests/*.test.mjs"
```
Overview of the files and what they can and cannot prove: `docs/TESTING.md` section 6. `helpers/` holds the fake database, the rules evaluator,
the Worker loader and the jsdom setup (jsdom itself is installed outside the project).

v2.6.2: `v262.test.mjs` covers the sheet drag helpers, virtual-list repaint (no blink), the undo stack, the points stepper, the security gate memory, folder lock setup, the `needs` switch, the sensitive-content lists and report counting, the new database rules (with `newData.parent()` and merged multi-path `update()` support added to `helpers/rules-eval.mjs`) and source checks for the CSS and page changes. Touch drag, fullscreen, the Android notice and the clipboard are owner tests.
