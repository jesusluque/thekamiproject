# Skills for Claude

## usd-to-kami

Converts any USD file into a kami object: the look is carried as it is, the function is added (bodies, joints,
controls, states, laws, effects, documentation, MCP manifest). What it does and how to use it:
[docs/SKILL.md](../docs/SKILL.md).

```
usd-to-kami/
  SKILL.md              the method Claude follows
  scripts/              inspect_usd.py, convert.py, check.py, pose.py and the kami engine (engine/, see SOURCES.txt)
  references/           SPEC.md (copy of docs/SPEC.md: copy it again when the specification changes), plan.md,
                        mechanisms.md, package.md, examples/
  evals/                three test cases with their input files and what a good result is
```

Install from this folder (Claude Code): `cp -R skills/usd-to-kami ~/.claude/skills/`.

Package it as `usd-to-kami.skill` (the file offered on the site, `docs/skill/usd-to-kami.skill`) with the
skill-creator's `python -m scripts.package_skill skills/usd-to-kami skills/dist`, then copy it to `docs/skill/`.

Run the tests by hand: each `evals/<case>/prompt.md` is a request, `files/` its input, `graders/` what must hold.
With Claude Code 2.1.269 or later: `claude plugin eval . --scaffold --allow-tools Write,Edit,Bash` from the skill's
folder (real, billed model runs).
