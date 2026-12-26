# Distribution and rollback

Audio Fusion currently ships from Git and as an Actions artifact. There is no automated npm publication or stable release tag. The Pages demo tracks successful main builds.

## Verify a candidate

1. Inspect the public declarations, runtime dependencies and [changelog](../CHANGELOG.md). For a planned release, choose a new version, update the manifest and lockfile together, and document migration steps.
2. Run the [test matrix](testing.md) in a clean checkout. Review the rebuilt distribution and commit it with the source. Never reuse a published version.
3. Check all jobs for the exact revision in [Actions](https://github.com/hydra-mesh/audio-fusion/actions). Download the `audio-fusion-<commit>` artifact from that run. It contains the tested npm tarball and its SHA-256 checksum. Extract the artifact and run `sha256sum -c SHA256SUMS` inside it. The checksum verifies file integrity. Confirm the repository and run separately.
4. From the repository root, verify Git installation with `sh diagnostics/consumer.sh "$(git rev-parse HEAD)"`. Pin the verified implementation commit in the README. Check the deployed files with `sh diagnostics/assets.sh` after building the matching site.
5. Check browser and physical-device limitations before declaring a stable release. Review the [security policy](../SECURITY.md) and the separate license terms for the demo and research data.

## Roll back

Consumers can pin a previously verified full commit or install a saved, verified tarball. For Pages, revert the affected change on main, rebuild the distribution and run the same checks. Keep the public Git history intact. Confirm the restored deploy against the new commit and document the reason in the changelog.
