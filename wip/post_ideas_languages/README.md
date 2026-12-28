# Work in progress: post ideas in 20 languages (decision 312)

A snapshot of the translation work, saved so it is not lost if the session ends.
- `src/c01..c12.md`: the English list in 12 parts. `out/<code>/cNN.md`: the parts each language has finished.
- `BRIEF.md`: the translator's instructions. `check.py <code> [cNN]`: checks a language. `assemble.py`: builds
  `channels/brickandmortarglobal/post_ideas/<code>.md` on main once a language has all 12 parts with no errors.
- The scripts use the path /tmp/claude-0/s/542258787322/scratchpad/tr/ ; to resume in a new session, copy this folder
  there (or change the paths), translate the missing parts, run the check, then assemble and commit to main.
This branch is deleted when all 20 languages are on main.
