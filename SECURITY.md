# Security policy

Lightkey Studio runs entirely in the browser: models, images and projects are processed locally and
are never uploaded by the application, and it loads nothing from third-party servers (see
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)).

Hardening in place:

- every imported file (.lightkey, .lkmat, the auto-save) is validated against the app's own
  defaults before use, with size limits;
- models only load the companion files you provide — external URIs in glTF / OBJ / MTL files are
  never fetched;
- exported viewers keep all user text as escaped JSON data, bundle their code and carry a
  Content-Security-Policy that forbids network access;
- material-rule wildcards are matched without regular expressions.

If you find a security issue (for example a crafted model or project file that executes code),
please report it privately with
[GitHub security advisories](https://github.com/alexlexlexlexlexlex/lightkey-studio/security/advisories/new)
rather than in a public issue. Only the latest version on the `main` branch is supported.
