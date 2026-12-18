# External beta preparation — disabled

The active native preview workflow builds unsigned artifacts only. There is no signing trigger. Keep public release, uploads to Apple, credential provisioning, updates and tester distribution disabled until separately approved. Passing core CI or mounting an unsigned image is insufficient.

## Future protected workflow

1. The owner reviews real-device receipts, redistribution rights, product ID, supported architectures and exact Git revision. Recheck [Apple distribution signing](https://developer.apple.com/documentation/security/creating-distribution-signed-code-for-the-mac), [notarization](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution) and [ticket handling](https://developer.apple.com/documentation/security/customizing-the-notarization-workflow) before enabling anything.
2. Build from a protected revision on a clean Mac with a protected environment and human reviewer. Use a temporary keychain and protected certificate and notary profile references. Never accept workflow inputs for shell commands, certificates or passwords. Disable tracing and retain no keychain or raw credentials. Keep separate unsigned receipts and rebuild the signed candidate from the reviewed source.
3. Inventory each Mach-O and executable bundle, including Electron helpers and frameworks, Python extensions, TeX, Lean, llama.cpp and dylibs. Resolve third-party signatures and licences first. Sign leaf binaries before their containers, then the app with Developer ID Application, secure timestamp and hardened runtime. Review role-specific Electron JIT entitlements. Avoid blanket exceptions, debug entitlements and recursive signing. Check loader paths, every nested signature and all runtime pins after signing. A change to any signed byte requires a new receipt.
4. After explicit owner approval submit a signed app archive via xcrun notarytool using the protected keychain profile. Wait for Accepted, retain the submission ID, review diagnostics and staple and validate the app ticket. Create the final read-only DMG containing that app, sign the image, repeat notarization and ticket validation on the DMG and regenerate SHA-256 after stapling. Remove the temporary keychain even on failure.
5. On a clean non-admin test account download the exact candidate through the planned channel. Preserve quarantine. Run the verification-only script below, then the Finder and offline checks in [MAC_BETA.md](MAC_BETA.md). Stop if assessment fails. Repeat after upgrade with the same identity. The script requires both tickets and the expected team. It cannot certify nested runtime compatibility or replace explicit owner review.

```sh
bash theoremdesk/tests/verify_macos_distribution.sh "$DMG" "$SHA256" "$DEVELOPER_TEAM_ID"
```

Record a separate go/no-go decision with exact artifact, ticket IDs, platform, redacted diagnostic summary and tester consent. No automatic release follows verification.
