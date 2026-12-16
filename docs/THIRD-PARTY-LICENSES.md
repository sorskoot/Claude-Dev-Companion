# Third-party licenses and notices

This project generates third-party notices as part of both `npm run pack` and `npm run dist`. The generated `THIRD-PARTY-NOTICES.txt` is placed beside the application executable; `LICENSE.txt` is the project's own MIT license. Electron Builder also supplies `LICENSE.electron.txt` and `LICENSES.chromium.html` in the packaged application folder.

The generator uses `npm ls --omit=dev --all` so the notice list follows the installed production dependency tree rather than every package used only for development. For each installed production package it records the version, declared license expression, repository when available, and every `LICENSE`, `LICENCE`, `COPYING`, or `NOTICE` file in that package, including nested vendored components (but not nested `node_modules`). It stops the package build if a runtime package has no usable license declaration or no license text. A license expression containing `OR` is preserved, and all license files present in that package are included; the script does not silently select an alternative or reinterpret its terms.

## Current review notes

- `khroma@2.1.0` omits `license` in its published package metadata, but the version-pinned npm tarball contains a root `license` file with the MIT text. `scripts/license-overrides.json` records that narrow override and its source. Re-check the upstream text and update/remove the override if the package version changes.
- `dompurify@3.5.1` declares `(MPL-2.0 OR Apache-2.0)` and ships both `LICENSE-MPL` and `LICENSE`; both are included.
- `elkjs@0.12.2` declares `EPL-2.0 OR GPL-3.0-or-later` and ships `LICENSE.md` with the EPL-2.0 terms and its secondary-license provisions; that upstream file is included. The maintainer reports a preference to avoid GPL-type licensing and prefer EPL if an option must be chosen, but asked to keep the alternatives unselected pending further review. The notice generator therefore preserves the package's declared expression without selecting an option. This records a maintainer preference only; it does not determine which terms apply to a particular build or the obligations of distributing it.
- The packaged app includes `node-pty`'s unpacked Windows binaries as well as its JavaScript package. The package's root MIT text and nested `deps/winpty/LICENSE` are included with the production dependency notices. Confirm upstream notices for any newly added native binaries or separately vendored components when updating dependencies.
- The packaged renderer contains `src/renderer/src/assets/claude.svg` and `src/renderer/src/assets/logo.svg`; the favicon and executable/window icon are generated from `assets/icon.svg` by `npm run icons`. The root `assets/claude.svg` is not referenced by the application and is not shipped in the current build. The maintainer reports creating the packaged artwork with Claude; this is self-reported and not independently verified, and is not a conclusion about authorship, ownership, or rights. Reassess and record source/license evidence if an asset is replaced or found to derive from external work.

## Maintenance and packaging check

1. Review dependency and asset changes when updating `package.json`, `package-lock.json`, icons, or native components.
2. Verify upstream license metadata and actual license files for changed production packages. If metadata is absent, add a version-specific override only after checking the exact published package and record its evidence in `scripts/license-overrides.json`.
3. Run `npm test`, `npm run pack -- --publish never`, and `npm run dist`. Check the unpacked output for `LICENSE.txt`, `THIRD-PARTY-NOTICES.txt`, `LICENSE.electron.txt`, and `LICENSES.chromium.html`; inspect the portable executable output.
4. Do not treat generated notices as legal advice or proof that all distribution obligations are met. Refer ambiguous licenses, dual-license choices, native/vendor components, and asset provenance questions to qualified counsel.
