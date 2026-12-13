# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project adheres to
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added
- **The invoice of the public e-invoicing solution of the AEAT.**
  `generateAeatUbl()` writes the B2B invoice of annex I of Orden
  HAC/1028/2026 — EN 16931 in UBL, extended by the public solution, version
  1.0.0 — from the three rows of a posted document: an invoice (380) or a
  corrected invoice (384, by difference, the amounts of the books with the
  sign turned), the parties by their NIF under `LOC`, a regime key on every
  line, the copy indicator, the fiscal QR code and the type and modality of a
  correction. Every rule it breaks comes back by the identifier the AEAT
  publishes: the rules of EN 16931 that `@ekwo-ai/peppol-ubl` re-reads, and
  the `BR-ES-*` and `SPFE-*` rules of annex I the README lists. Built on
  `@ekwo-ai/peppol-ubl`, which carries everything the two share.
