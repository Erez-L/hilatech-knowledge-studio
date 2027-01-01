# Changelog

Notable changes to HilaTech Knowledge Studio. Versions follow the release tags.

## 1.2.0 - 2027-01-01

### Added

- Operator API (`/api/v1/operator`) for the company that runs the service: organizations, users, AI usage, activity and contact-form requests across the installation, and blocking a user. Off by default. It takes its own key, connects with its own database role that has no right to documents, questions or answers, and records every change.
- A button that shows or hides the password on every password field: sign-in, sign-up, choosing a new password and accepting an invitation. The button and the password are on the left in both languages.
- Deleting your own account, on a new Account screen opened from the bottom of the side panel. The screen lists what will be deleted, asks for the password and confirms once more. It deletes the account, its sessions and its conversations, and every organization that has no other member, with its documents and stored files. An organization with other people stays, with its documents; its only owner has to hand over the ownership or remove the others first.
- Terms of use and privacy policy, switched off: `/terms` and `/privacy`, links in the footer and on the sign-in pages, a note under the contact form, a box at sign-up and on an invitation, and one question to accounts that have not accepted the current version. Who accepted which version and when is recorded. The texts are not in this repository; a server without them cannot switch this on.
- Deletion by age, switched off: with `RETENTION_ENABLED=true` the worker deletes conversations of the public demo after 30 days, contact requests after 12 months, and audit events and ended sessions after 24 months.
- `LEGAL_DRAFT=true` shows the terms and the privacy policy marked as a draft that needs professional review; nobody is asked to accept a draft. Off by default.
- A link to HilaTech's main site in the footer and in the phone menu.

### Changed

- The logo and the site icons show HilaTech's "h".
- The Hebrew sample documents and home page give amounts in shekels. A demo that was seeded earlier keeps its old Hebrew files.
- The share image is in the language of the page.

### Fixed

- The home page headline no longer fades out and in while the page loads.

## 1.1.1 - 2026-12-22

### Added

- English subtitles for the promo video, translating the Hebrew text on screen. On by default on the English page.

### Fixed

- Titles made from file names write common abbreviations in capitals ("qa-test" becomes "QA test") and keep codes and dates whole ("ZX-4471", "2026-12-22"). Applies to new uploads.
- On a phone, the title of an open document takes two lines instead of being cut after a few letters.
- The public demo asks for its status once when it opens, not twice.

## 1.1.0 - 2026-12-22

### Changed

- Landing page colour and illustration. Four supporting colours (coral, violet, sun yellow, teal) join the ink and lime. The hero marks two words of the title in lime and has coloured document shapes and a sun behind the illustration; the main button is coral. The three steps are tinted cards with a small drawing each, the team list is four cards with one colour per team, and the trust points have coloured icon tiles. The shapes move slowly and the cards lift on hover; all motion is off for visitors who ask for reduced motion. Light and dark themes.
- The same colours on every other screen. Each section of the application has its own colour in the navigation; the library and the team screen open with a tinted banner and a drawing; the working steps, example questions, projects, team members and file types are told apart by colour. The sign-in pages, the help page and the "page not found" screen are drawn in the same style. Colour is never the only sign of anything.
- Signed-in visitors see "Open workspace" instead of "Sign in" on the public pages, and the sign-in and sign-up pages lead them to the application.
- In the library's table layout the row actions are icons with their name on hover, so they no longer run over the other columns.

### Fixed

- Opening the project list on a low screen no longer hides navigation entries behind the account block: that part of the sidebar scrolls.
- The project list closes on Escape wherever the focus is, and on a press outside it. The sources panel closes on Escape.
- A renamed project shows its new name in the sidebar at once.
- Codes such as "ZX-4471" stay on one line in answers and documents.
- File sizes read in the right order in Hebrew.
- An invalid invitation address is explained in the language of the page.
- Source numbers always follow the punctuation mark.
- Document titles on the landing page's illustration are no longer cut off, the page does not scroll sideways at tablet widths, and its menu no longer wraps there (a menu button takes its place).
- An unknown document opens a full "not available" screen with a way back.
- Moving between screens no longer repeats the account, conversation and project requests.

## 1.0.0 - 2026-12-12

First stable release. The repository history starts again from this version; the earlier history is kept in a private backup.

### Changed

- Workspace packages renamed from `@hks/*` to `@hilatech-ks/*`, all at version 1.0.0.
- CI runs on pushes to `main` only.
- Removed the AWS infrastructure audit, the server's IP address and the AWS account ID from the public documentation.

### Added

- Quiet motion in the signed-in screens: the blocks of the library and team screens arrive one after another, a new message in a conversation rises in, list rows answer the pointer with a lime edge, and buttons give a little when pressed. Off for visitors who ask for reduced motion.

## 0.9.1

### Added

- The cited passage is marked on the PDF page itself. A citation into a PDF now opens on the page image with the passage highlighted; the extracted text is one click away. The position is worked out from the PDF's text, so a scanned page cannot be marked and says so. Also in the public demo.

### Changed

- The browser check script (`apps/web/scripts/app-checks.mjs`) follows the current sign-up flow up to the first sign-in. Later steps of that script are still out of date and fail.

## 0.9.0

### Added

- Hybrid search, off by default (`RAG_HYBRID_ENABLED=true` turns it on): a word search for the question's own words runs next to the vector search and the two rankings are fused. It helps with exact tokens such as numbers, codes and names; it is weak for Hebrew prose. Its effect on answer quality has not been measured with the live provider.
- A question can search every project of the organization: a checkbox above the question box, shown when the organization has more than one project. The conversation stays in the current project, and a source from another project says which project it is in when opened.
- Two-column PDF pages that are stored row by row are read one column after the other (the right column first on a Hebrew page), instead of with the two columns woven together. Checked on a generated two-column Hebrew PDF; other layouts (three columns, columns of unequal height next to tables) are not handled. Documents already uploaded keep their old text until they are re-indexed.
- Landing page motion: sections rise in as they scroll into view, slow lights drift behind the hero, a light follows the pointer across the dark sections, the product preview tilts into place, and a bar shows scroll progress. All of it is off for visitors who ask for reduced motion, and the page is complete without JavaScript.
- Database migration `0008_chunk_word_search_index.sql` (a function and an index; no data changes).

### Changed

- Document summaries choose sentences by number instead of quoting. The document is sent with numbered sentences, each point names the sentences it rests on, and the highlight is taken from the document itself, so a point is no longer lost because the model changed a character while quoting.
- A second model call checks every point against its own sentences, and the overview against the points. Unconfirmed points are dropped, an unconfirmed overview is replaced by the first confirmed points, and when the check cannot be read nothing is saved. A summary now costs two model calls; both count against the daily AI budget.
- The summary screen says whether a summary went through the check. Summaries saved earlier keep the "not checked" notice until they are created again.

## 0.8.0

Image built; not deployed on its own. Its changes ship with 0.9.0.

### Added

- Link previews: an Open Graph and Twitter card with a share image, so a link to the site shows a title, a description and a picture in WhatsApp, LinkedIn and similar apps.
- The 40-second promo video on the landing page. It loads only when the visitor presses play.
- `favicon.ico` and an Apple touch icon, next to the existing SVG icon.

- Team screen: owners and administrators invite people by email, see pending invitations, resend or revoke them, change roles and remove members. An invitation link is valid for 7 days and works once.
- Invitation page: a person with an account signs in and joins; a person without one creates an account for the invited address, also while public sign-up is closed, and gets no organization of their own.
- Organization switcher for people who belong to more than one organization.
- Database migration `0007_invitations.sql`.

### Changed

- Members are added through invitations only. `POST /api/v1/members`, which added a registered user without asking them, is removed.

- Landing page text now mentions scanned documents (OCR), projects and document summaries.
