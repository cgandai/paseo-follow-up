1122. **A description comment is a resolvable thread** (`a-description-comment-is-a-resolvable-thread`). On GitHub,
   every comment on a PR's description or one of its images is sent as its own file-level review thread in the
   review (`addPullRequestReviewThread`, `subjectType: FILE`, never a made-up line), so the author can resolve it and
   "require conversation resolution" counts it: on the image's own file when the image is a changed file, else on the
   first changed file in diff order that still exists (`threadFile`). Its body says plainly that it is about the
   description and why it sits on that file, labels the quote as from the description, and carries a hidden marker
   (`threadBody`) by which the Pull requests pane draws it back under the paragraph or image it is about, not under the
   file nor in Conversation (`descriptionThread`, `blockOfThread`). A pending review the developer started on
   github.com takes the threads; a Submit that fails between threads keeps everything, and Submit again never adds a
   thread twice (each comment marks the pending review its thread went to, `sent`). A PR with no changed files falls
   back to quotes in the review body, and the composer says so before sending. A press on any quote lands on its text
   or image in the description and marks it, on a phone too (the pane scrolls its block into view and outlines the
   card); a quote no longer there says so. 2026-12-20, the developer: "I want it to
   be an actual comment that the author can resolve … for comments on description and images, comment on … the first
   file … with a disclaimer"; "clicking on the quote … doesn't actually show where the quote is from". Guarded by
   `tests/pr-review-threads.test.ts` and `tests/pr-review-land-native.test.ts`.
