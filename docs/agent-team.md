# Bar Line agent team

How AI agents contribute to Bar Line, using Claude Code subagents. Nothing here is custom tooling: subagents are Markdown files with YAML frontmatter in `.claude/agents/`, skills are folders in `.claude/skills/`, and Claude Code loads both automatically.

## The team

| Agent | Role | Writes code? | When it runs |
|---|---|---|---|
| product-owner | Scope, stories, backlog (`docs/backlog.md`), milestone briefs | docs only | Start of a milestone, any scope question |
| notation-expert | Engraving conventions, reviews engraver changes and fixtures | no | Any "how should this look" question, every engraver PR |
| drum-coach | Playability, difficulty, teaching style, drum vocabulary | no | Every catalogue chart, every practice feature |
| catalogue-author | Writes original charts as JSON, validates and renders them | fixtures only, in a worktree | Adding catalogue content |
| tech-lead | Read-only review across TS and Python, contract checks | no | Before every merge |

Generic engineering roles (frontend, backend, test writer, debugger) come from community collections rather than being written here. Install one and delete what you do not use:

- `wshobson/agents`: production-oriented specialists with orchestration patterns
- `VoltAgent/awesome-claude-code-subagents`: large categorised set, installable as plugins via `claude plugin marketplace add VoltAgent/awesome-claude-code-subagents`

Keep the total description text small; Claude Code warns above 15,000 tokens of combined subagent descriptions.

## How work flows

1. Ask the product-owner for the next story from `docs/backlog.md`, or to write one.
2. Implement in the main session or with a generic engineering subagent.
3. `@tech-lead` reviews. For engraver or fixture changes, `@notation-expert` also reviews. For catalogue content or practice features, `@drum-coach` also reviews.
4. Merge when the reviewers say merge and CI is green.

Three agents keep notes: drum-coach, notation-expert and tech-lead declare `memory: project` and have a committed `.claude/agent-memory/<name>/MEMORY.md`. product-owner declares `memory: project` too but has no folder yet, and catalogue-author has no memory key at all; it runs with `isolation: worktree` instead. Ask the three with memory to save what they learned at the end of a task. The notation-expert's rulings on compound meter and on repeats in the editor live in its memory file and are implemented in `apps/web/src/editor/grid.ts`, so read the file before changing the grid to chart rule.

## Skills

- `barline-notation`: the conventions summary, preloaded into notation-expert, drum-coach and catalogue-author.
- `barline-chart-format`: how to write and validate a chart file, with the nine rules.

Both are also available to the main session and any other agent through the Skill tool.

## Parallel work

For independent stories, run them as separate sessions with `claude agents`, or as an agent team. Give each its own git worktree; the catalogue-author already sets `isolation: worktree`.
