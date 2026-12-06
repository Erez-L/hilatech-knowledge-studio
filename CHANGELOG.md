# Changelog

Notable changes to HilaTech Knowledge Studio. Versions follow the release tags.

## Unreleased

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
