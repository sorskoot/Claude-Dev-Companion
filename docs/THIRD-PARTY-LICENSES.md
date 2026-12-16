# Third-party licenses and notices

This project generates third-party notices as part of both `npm run pack` and `npm run dist`. The generated `THIRD-PARTY-NOTICES.txt` is placed beside the application executable; `LICENSE.txt` is the project's own MIT license. Electron Builder also supplies `LICENSE.electron.txt` and `LICENSES.chromium.html` in the packaged application folder. These Electron/Chromium files must remain present in release builds.

The generator uses `npm ls --omit=dev --all` so the notice list follows the installed production dependency tree rather than every package used only for development. For each installed production package it records the version, declared license expression, repository when available, and every `LICENSE`, `LICENCE`, `COPYING`, or `NOTICE` file in that package, including nested vendored components (but not nested `node_modules`). It stops the package build if a runtime package has no usable license declaration or no license text. A license expression containing `OR` is preserved, and all license files present in that package are included; the script does not silently select an alternative or reinterpret its terms.

## Current review notes

- `khroma@2.1.0` omits `license` in its published package metadata, but the version-pinned npm tarball contains a root `license` file with the MIT text. `scripts/license-overrides.json` records that narrow override and its source. Re-check the upstream text and update/remove the override if the package version changes.
- `dompurify@3.5.1` declares `(MPL-2.0 OR Apache-2.0)` and ships both `LICENSE-MPL` and `LICENSE`; both are included.
- `elkjs@0.12.2` declares `EPL-2.0 OR GPL-3.0-or-later` and ships `LICENSE.md` with the EPL-2.0 terms and its secondary-license provisions; that upstream file is included. This automation does not choose between license alternatives or determine whether the bundled source satisfies a particular distribution's obligations. Seek qualified legal guidance if that choice or its consequences matter to a release.
- The packaged app includes `node-pty`'s unpacked Windows binaries as well as its JavaScript package. The package's root MIT text and nested `deps/winpty/LICENSE` are included with the production dependency notices. Confirm upstream notices for any newly added native binaries or separately vendored components when updating dependencies.
- The packaged renderer contains `src/renderer/src/assets/claude.svg` and `src/renderer/src/assets/logo.svg`; the favicon and executable/window icon are generated from `assets/icon.svg` by `npm run icons`. The root `assets/claude.svg` is not referenced by the application and is not shipped in the current build. This inventory does not establish the packaged artwork's authorship or provenance; document and include any third-party source/license notices if any asset is found to derive from external work or is replaced.

## Maintenance and release check

1. Review dependency and asset changes when updating `package.json`, `package-lock.json`, icons, or native components.
2. Verify upstream license metadata and actual license files for changed production packages. If metadata is absent, add a version-specific override only after checking the exact published package and record its evidence in `scripts/license-overrides.json`.
3. Run `npm test`, `npm run pack`, and `npm run dist`. Check the unpacked output for `LICENSE.txt`, `THIRD-PARTY-NOTICES.txt`, `LICENSE.electron.txt`, and `LICENSES.chromium.html`; inspect the portable executable output before publishing.
4. Do not treat generated notices as legal advice or proof that all distribution obligations are met. Refer ambiguous licenses, dual-license choices, native/vendor components, and asset provenance questions to qualified counsel.

## Release controls

Dispatch the Release workflow on protected `main` only after its push CI succeeds. The workflow checks the
exact current main commit and requires the latest matching CI run and its code-change, test/build, and audit
jobs to succeed. If main moves or CI is pending, failed, skipped, or absent, start again after it passes.
The workflow creates the version tag at the verified commit and refuses to reuse an existing tag. If publishing
fails after tag creation, inspect the tag and release before deciding how to recover; a retry will not reuse it.
The workflow publishes a SHA-256 checksum beside the portable executable; it does not sign the executable or
produce a provenance attestation. The checksum shares the release's trust boundary and is not an independent
publisher signature. See the README for user verification and SmartScreen guidance.

The in-workflow ref check cannot stop someone with permission to modify a workflow on another branch from
dispatching modified workflow code. Restrict who may dispatch workflows and write release workflows/tokens
using repository settings; a protected deployment environment with branch restrictions and approval is
needed for a server-enforced release boundary. Configure and verify such settings separately; the workflow
alone does not establish them.
