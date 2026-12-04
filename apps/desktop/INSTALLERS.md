# Making the installers

Maiden Vault ships as a Windows installer and Mac apps for Intel, Apple Silicon and
"universal" (one app that runs on both).

| Output                                                          | Built where       | Command            |
| --------------------------------------------------------------- | ----------------- | ------------------ |
| `Maiden-Vault-<version>-win-x64-Setup.exe`                      | A Windows machine | `npm run dist:win` |
| `Maiden-Vault-<version>-mac-x64.dmg` / `.zip` (Intel)           | A Mac             | `npm run dist:mac` |
| `Maiden-Vault-<version>-mac-arm64.dmg` / `.zip` (Apple Silicon) | A Mac             | `npm run dist:mac` |
| `Maiden-Vault-<version>-mac-universal.dmg` / `.zip`             | A Mac             | `npm run dist:mac` |

Files land in `apps/desktop/release/`. A Mac app can only be built and signed on a Mac,
so the Mac installers are built by GitHub's Mac machines: `.github/workflows/desktop-installers.yml`
(Actions tab → Desktop installers → Run workflow, or push a tag such as `v0.1.0`). It
uploads the files to the run; it does not publish a release.

How one Mac build machine makes all three: `scripts/stage-ffmpeg.mjs` downloads the Intel
and the Apple Silicon ffmpeg, and `scripts/after-pack.mjs` puts the right one in each app
before signing. electron-builder then joins the two into the universal app.

## Releasing, and how people update

People install once; after that **Help ▸ Check for Updates** does the rest. The app reads
the newest release on GitHub (`Maidendev/vault`), and on Windows downloads it, checks its
hash, and restarts into it, keeping files and settings.

To ship a new version:

1. Change `version` in `apps/desktop/package.json` (for example `0.1.1`) and commit.
2. Tag and push: `git tag v0.1.1 && git push origin v0.1.1`.
3. The workflow builds Windows and Mac, checks that `latest.yml` and `latest-mac.yml` say
   the same version as the tag, and publishes a GitHub Release with the installers and those
   two files. Installed copies see it at their next Check for Updates.

Rules the updater depends on: the tag is `v` + the package version; a version must be higher
than the last (`0.1.1` > `0.1.0`); the release must be published, not a draft or pre-release;
never delete or edit the files of a published release (installed copies compare hashes).
A manual workflow run builds files but never publishes.

- **Windows** updates in place. The installer isn't signed, so SmartScreen warns on the
  first install; updates don't repeat that.
- **Mac** opens the release page instead, because a Mac app can only replace itself once it
  is signed and notarized. After the signing secrets below exist, set `IN_PLACE` to true for
  macOS in `src/main/updater.ts` and ship a release; Macs update in place from that one on
  (VERIFY on a Mac).
- The release is **public** because the repository is. That includes the GPL ffmpeg inside
  the installers (see Known gaps).

## State today

- **Windows:** builds and the packaged app starts. **Not signed**, so Windows SmartScreen
  shows "unknown publisher" until it is (see the end).
- **Mac:** built, **signed and notarized** by the workflow (Developer ID Application
  certificate, team K4CS2B8K3U, which is a personal team, so macOS shows "Sean Hart" as the
  developer; the certificate expires 2/1/2027). Checked on GitHub's Mac machines on 2026-12-04:
  Intel, Apple Silicon and universal all notarized. Still to check on a real Mac:
  `spctl -a -vvv -t exec` and `xcrun stapler validate` on a browser-downloaded copy (VERIFY).
- **App icon:** the vault icon, from a 2048 × 2048 master with transparent corners. Two
  1024 × 1024 PNGs are kept in `apps/desktop/resources/`: `icon.png` (the tile fills the
  canvas; used for Windows) and `icon-mac.png` (the same art at 824 px centred, the margin
  Apple's icon grid asks for; used for Mac). electron-builder makes the `.ico` and `.icns`
  from them. To change the icon, replace both from a new master.

## Mac signing, step by step

Two separate things are needed, and both come from Apple:

- **Signing** proves the app is from Maiden Media Solutions Inc. and hasn't been changed.
  It needs a **Developer ID Application** certificate.
- **Notarization** is Apple scanning the signed app. Without it macOS still warns.
  It needs an **App Store Connect API key**.

### 1. Join the Apple Developer Program (about $99 a year)

1. Sign in at developer.apple.com/programs/enroll with an Apple ID that has two-factor on.
   Use a company Apple ID (for example a shared `apple@` mailbox), not a personal one, so
   the account survives staff changes.
2. Enroll as an **Organization**, not an individual, so the app shows the company name:
   "Maiden Media Solutions Inc." Apple asks for a **D-U-N-S number** that matches the legal
   name and address exactly, a website, and someone with legal authority to sign. If the
   company has no D-U-N-S number, request one free at dnb.com; it can take days to weeks.
3. Whoever enrolls becomes the **Account Holder**. VERIFY on Apple's page whether an Admin
   can also create Developer ID certificates; historically only the Account Holder could.

### 2. Make the signing certificate (on any Mac, once)

1. Keychain Access → menu **Keychain Access → Certificate Assistant → Request a Certificate
   From a Certificate Authority…**
2. Email: the company address. Common Name: `Maiden Media Solutions Inc.` Choose **Saved to
   disk**. This makes a `.certSigningRequest` file and a private key in your keychain.
3. developer.apple.com/account → **Certificates, IDs & Profiles → Certificates → +** →
   choose **Developer ID Application** → profile type **G2 Sub-CA** → upload the request
   file → Download the `.cer`.
4. Double-click the `.cer` to install it. In Keychain Access → **My Certificates** you should
   see `Developer ID Application: Maiden Media Solutions Inc. (TEAMID)` with a key under it.
   If there is no key under it, you are on a different Mac than the one that made the request.
5. Right-click that certificate → **Export…** → format `.p12` → set a long password. Keep
   both in the company password manager. This `.p12` is the only copy of the private key
   other than your keychain: if it is lost, you revoke and make a new certificate.

A "Developer ID Installer" certificate is only for `.pkg` files. We ship `.dmg` and `.zip`,
so it is not needed.

### 3. Make the notarization key (once)

1. appstoreconnect.apple.com → **Users and Access → Integrations → App Store Connect API →
   Team Keys → +**. Name it `Maiden Vault CI`, access **Developer**.
2. Download the `.p8` file. **Apple lets you download it only once.**
3. Write down the **Key ID** (shown in the list) and the **Issuer ID** (shown at the top of
   the page).

(Alternative if API keys are unavailable: an app-specific password from appleid.apple.com,
plus the Apple ID and Team ID, as `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`.)

### 4. Give the build the secrets

Repository → **Settings → Secrets and variables → Actions → New repository secret**:

| Secret                | Value                                                                                                                                                                    |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `MAC_CERT_P12_BASE64` | The `.p12` as base64. On a Mac: `base64 -i cert.p12 \| pbcopy`. On Windows PowerShell: `[Convert]::ToBase64String([IO.File]::ReadAllBytes("cert.p12")) \| Set-Clipboard` |
| `MAC_CERT_PASSWORD`   | The password you set when exporting                                                                                                                                      |
| `APPLE_API_KEY_P8`    | Open the `.p8` in a text editor and paste all of it, including the BEGIN and END lines                                                                                   |
| `APPLE_API_KEY_ID`    | The Key ID                                                                                                                                                               |
| `APPLE_API_ISSUER`    | The Issuer ID                                                                                                                                                            |

Then delete the loose `.p12`, `.p8` and `.cer` copies from Downloads. Never commit them
(`.gitignore` blocks these file types).

### 5. Build and check

1. Actions → Desktop installers → **Run workflow**. The "Signing and notarization settings"
   step should print `Signing: ON` and `Notarization: ON`. Notarization takes a few minutes
   to an hour the first time.
2. Download the `maiden-vault-mac` artifact. On a Mac, for each app:
   - `codesign --verify --deep --strict --verbose=2 "Maiden Vault.app"` → "valid on disk"
   - `spctl -a -vvv -t exec "Maiden Vault.app"` → "accepted, source=Notarized Developer ID"
   - `xcrun stapler validate "Maiden Vault.app"` → "The validate action worked!"
3. Open the `.dmg` on a Mac that has never seen the app, drag it to Applications and open it.
   There should be no warning beyond "downloaded from the Internet. Open?".

### Running it on your own Mac instead of GitHub

```sh
export CSC_LINK=~/secure/cert.p12 CSC_KEY_PASSWORD='…'
export APPLE_API_KEY=~/secure/AuthKey_XXXXXXXXXX.p8 APPLE_API_KEY_ID=XXXXXXXXXX APPLE_API_ISSUER=…
npm ci && npm run dist:mac
```

### Housekeeping

- The certificate is valid for about five years (VERIFY in the portal). Put the expiry in
  the team calendar; an expired certificate stops new builds being signed, not old ones.
- If a key leaks: revoke the certificate (developer.apple.com → Certificates) and delete the
  API key (App Store Connect), then make new ones and replace the secrets.
- Scope: give the secrets only to this repository. Anyone who can push a `v*` tag or run the
  workflow can sign with the certificate, so restrict who has write access.

## Windows signing (not set up)

Windows has no free equivalent of the Apple steps. Options, newest first (VERIFY current
prices and eligibility before choosing):

- **Azure Artifact Signing** (formerly Trusted Signing): a monthly fee of roughly $10, the
  certificate lives in Azure, and electron-builder 26 supports it (`win.azureSignOptions`).
  Needs an organization with a verifiable history.
- **A code-signing certificate from a certificate authority** (DigiCert, Sectigo and others):
  since 2023 the private key must live on hardware or in the CA's cloud, so a plain `.pfx`
  file in a secret is no longer how it works.

Either way, a new publisher still gets SmartScreen warnings until it builds reputation.

## Known gaps

- `ffmpeg-static` is a GPL build and is inside every installer. These installers are for
  testing until the licence decision in `docs/plan/BUILD_PHASES.md` is made.
- Copies installed before `0.1.0` (version `0.0.0`) have no updater: reinstall once from the
  `0.1.0` installer, and every update after that is in place.
- The Mac code (Open with, zip, drives) has not been run on a Mac. The workflow only proves
  the app starts there.
