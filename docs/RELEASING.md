# Releasing

The owner deploys by hand. This is the checklist, so every deploy is a numbered release with notes.

1. Work as usual. Every change that a person using the app would notice gets one line under **Unreleased** in `docs/RELEASES.md` (New, Fixed, Changed or Note, then a colon). Decisions still go in `docs/DECISIONS.md`.
2. Commit everything (the release step refuses to run with uncommitted changes).
3. Run `npm run release`. It:
   - checks the notes are well formed and **Unreleased** has something in it;
   - runs `npm test` (it stops if anything fails);
   - stamps **Unreleased** as `## rN · date` and opens a new empty **Unreleased**.
4. Commit the stamped notes: `git commit -am "Release rN"`, then `git tag rN`, then push (`git push --follow-tags`).
5. `npm run build`, and deploy `dist/`.

How you can tell a deploy was rigorous: Settings shows "Release rN" with no plus sign. A plus ("rN+") means that build contains changes that are not in a release yet (the build was made from a tree with Unreleased notes). `npm run build` prints a warning in that case too.

`npm run release -- check` only checks the notes and prints what the next release would contain; it changes nothing.
