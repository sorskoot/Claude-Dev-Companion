# Dependency advisory review

Reviewed 2026-12-16 against the checked-in lockfile with `npm audit --json`.

The initial audit reported 12 moderate instances across four advisories. After
the scoped `semver` override below, 11 moderate instances across the remaining
three advisories remain. They are transitive dependencies of the
development-only `electron-builder` packaging toolchain;
`npm audit --omit=dev` reported no production dependency findings.
The app invokes `electron-builder` only through the `pack` and `dist` scripts,
and does not import it from `src/` or `scripts/`.

| Advisory | Locked dependency path | Assessment |
| --- | --- | --- |
| [GHSA-rfgr-cjwv-66j6](https://github.com/advisories/GHSA-rfgr-cjwv-66j6) | `app-builder-lib@26.18.1` → `semver@7.7.4` | Updated to patched `semver@7.8.6` with a scoped override. The API remains on major version 7; packaging validation is required for future builder updates. |
| [GHSA-c6wh-w8c3-cv3g](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g) | `@electron/asar@3.4.1` → `glob@7.2.3`; also `temp` → `rimraf@2.6.3` → `glob@7.2.3` | Remains in the packaging toolchain. The advisory requires an affected absolute ignore pattern and a root/cwd path containing braces; the app's regular runtime does not use this toolchain. Packaging can enumerate local input paths, so the precondition is not dismissed; no reachability guarantee is made. |
| [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249) | `app-builder-lib@26.18.1` → `minimatch@10.2.6`; `@electron/universal@2.0.3` → `minimatch@9.0.9` | Remains in the packaging toolchain. npm's patched range starts at minimatch 11, while the locked builder dependencies declare 10.x and 9.x ranges. Forcing a newer major may break packaging compatibility; no forced override was applied. |
| [GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4) | `app-builder-lib@26.18.1` → `minimatch@10.2.6`; `@electron/universal@2.0.3` → `minimatch@9.0.9` | Remains in the same toolchain. The patched range is minimatch 11.0.8 and later; the pinned transitive dependency ranges do not include it. |

These are build-time findings, not evidence of an attack on the shipped app.
They may still matter when a maintainer packages the app, especially if
attacker-controlled paths or patterns can enter that local build. The
minimatch path through `@electron/universal` is associated with macOS universal
packaging; this project configures Windows packaging. These limits reduce the
identified exposure but do not establish that the remaining advisories are
unexploitable.

The dependency graph is monitored through weekly Dependabot npm update pull
requests. This configuration does not enable or change repository security
settings; maintainers should continue reviewing current advisories and rerun
`npm audit` when dependencies or upstream packaging tools change. Reassess
these accepted findings when upstream releases provide compatible patched
dependencies, and validate any such update with the packaging scripts before
removing this note. No legal or security guarantee is implied.
