# Building JSI Markdown

JSI Markdown is a Tauri 2 desktop app: a Rust backend in `src-tauri/` and a Svelte 5 + TypeScript frontend built with Vite. The package manager is **bun**.

## Prerequisites

### All platforms

- [bun](https://bun.sh)
- Rust stable toolchain (via [rustup](https://rustup.rs))
- The Tauri system prerequisites for your OS: <https://tauri.app/start/prerequisites/>

### Linux

Debian / Ubuntu:

```sh
sudo apt install libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev
```

Fedora:

```sh
sudo dnf install webkit2gtk4.1-devel openssl-devel curl wget file libappindicator-gtk3-devel librsvg2-devel libxdo-devel
sudo dnf group install "c-development"
```

For other distributions, see the Tauri prerequisites page.

### Windows

- Microsoft C++ Build Tools (MSVC), with the Rust `stable-msvc` toolchain as default.
- WebView2 runtime. It is preinstalled on Windows 10 (recent updates) and Windows 11.

### macOS

- Xcode Command Line Tools (`xcode-select --install`).
- For a universal build: `rustup target add aarch64-apple-darwin x86_64-apple-darwin`.

## Development commands

Run these from the repository root:

```sh
bun install             # install JS dependencies (bun.lock is authoritative)
bun run dev             # Vite dev server on :1420 (browser preview)
bun tauri dev           # run the desktop app with hot reload
bun run check           # svelte-check + TypeScript (must be clean)
bun run test            # vitest unit tests
bun run build           # production frontend build
cd src-tauri && cargo check && cargo test && cargo clippy
```

## Release bundles (local)

```sh
bun install
bun tauri build
```

This runs `bun run build` first, then compiles the Rust backend in release mode and produces the bundles configured in `src-tauri/tauri.conf.json`. Outputs are under `src-tauri/target/release/`:

| Platform | Installer / bundle | Portable build |
| --- | --- | --- |
| Linux | `bundle/appimage/*.AppImage`, `bundle/deb/*.deb`, `bundle/rpm/*.rpm` | the `.AppImage` |
| Windows | `bundle/nsis/*-setup.exe` | `jsi-markdown.exe` (the release executable) |
| macOS | `bundle/dmg/*.dmg` (use `bun tauri build --target universal-apple-darwin`, output under `src-tauri/target/universal-apple-darwin/release/bundle/`) | n/a |

## Portable mode

JSI Markdown can run without installation:

- **Windows:** use `jsi-markdown.exe` directly. It is a single file. It needs the WebView2 runtime (preinstalled on Windows 10/11).
- **Linux:** use the `.AppImage`. It is self-contained. The plain binary (outside AppImage) needs WebKitGTK 4.1 installed.
- **Data location:** by default settings live in the OS config directory. If a file named `portable` or `jsi-markdown.portable` sits next to the executable, settings are stored in a `jsi-markdown-data` folder next to it instead. Copy the folder with the executable to keep everything together.

## Continuous integration

The workflow is `.github/workflows/build.yml`.

- **Triggers:** pushes of tags matching `v*`, manual runs (`workflow_dispatch`), and pull requests.
- **`check` job** (Linux, every trigger): installs the Tauri Linux dependencies, runs `bun install --frozen-lockfile`, `bun run check`, `bun run test`, `bun run build`, then `cargo test` and `cargo clippy --all-targets` in `src-tauri`.
- **`bundle` job** (not run on pull requests): builds Linux x86_64 (`ubuntu-22.04`), Windows x86_64 and macOS universal. Uploads the installers and the portable files as workflow artifacts (`bundle-linux`, `bundle-windows`, `bundle-macos`).
- **`release` job** (tag pushes only): attaches all bundles to a **draft** GitHub release for the tag. Review and publish the draft manually.

Only the default `GITHUB_TOKEN` is used. Code signing is not configured; the workflow has a comment showing where signing variables would go.

### Package repositories (apt and dnf)

`.github/workflows/package-repos.yml` publishes signed apt and dnf repositories on GitHub Pages.

- **Triggers:** publishing a release, or a manual run (`workflow_dispatch`) on the default branch.
- Each run rebuilds the whole site with `scripts/build-package-repos.sh` from the `.deb` and `.rpm` files of the five latest published releases, signs the apt index, the dnf metadata and the RPM packages, and deploys the result. Nothing is stored between runs.
- The `.repo` file sets `metadata_expire=1h`. Without it dnf keeps the metadata for 48 hours and does not see a new release; `sudo dnf upgrade --refresh` forces the check. apt reads the index on every `apt update`.
- **One-time setup:** a repository secret `PACKAGES_GPG_PRIVATE_KEY` holding an armored RSA 4096 private key without passphrase, and Settings > Pages > Source set to "GitHub Actions". The public key is exported from the secret on every run and published next to the repositories.
- Replacing the key forces every user to fetch the new public key, so keep a backup of it.

To try the script locally, see the usage comment at the top of the file: it needs `apt-utils`, `createrepo-c`, `rpm` and `gnupg`, and a signing key in the GnuPG keyring.

## Status and caveats

> **Not yet verified:** the Windows and macOS bundles are built by CI, but the app has **not been run** on either system yet.

> **Unsigned binaries:** the artifacts are not code-signed. Expect macOS Gatekeeper warnings (the app is not notarized) and Windows SmartScreen warnings ("Windows protected your PC") on first launch. On macOS, right-click the app and choose Open, or allow it in System Settings > Privacy & Security.
