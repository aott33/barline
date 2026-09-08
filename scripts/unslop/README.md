# The unslop scanners

Three scanners that flag the cues people use to spot AI-made work: the UI one
looks at colours, fonts, gradients and radii in the web app; the text one looks
at prose for the em dash, bold lead-in labels, horizontal rules and the rest; the
code one looks for chat artefacts, swallowed errors and placeholder names. They
are vendored from the vibecoded-design-tells project (MIT, see LICENSE here),
where each comes with a Claude skill and the Reddit study it was built from.

CI runs them at high severity and fails on any hit (`.github/workflows/ci.yml`).
Run one by hand:

    python3 scripts/unslop/devibe_scan.py apps/web/src
    python3 scripts/unslop/unslop_text_scan.py docs
    python3 scripts/unslop/unslop_code_scan.py apps/web/src

A line carrying `unslop-ignore` is skipped, for a value chosen on purpose. A
clean scan is the lexical layer only: the layout of a page and the rhythm of a
paragraph still need eyes, which is what the skills' catalogues are for.
