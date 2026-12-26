# Security policy

## Report a security issue

[Open an issue](https://github.com/hydra-mesh/audio-fusion/issues/new) with a short description of the impact, affected commit and browser or build environment. Include a small reproduction with synthetic input if it is safe to share.

**Issues are public.** For sensitive findings, give only the component and affected revision and request a private follow-up. Omit exploit details, audio, transcripts, device identifiers, room invitations, secrets and private logs.

## Supported versions

Security fixes target the latest main revision during the 0.x development cycle. Pin a reviewed commit and follow [the changelog](CHANGELOG.md) for updates. Older snapshots have no separate maintenance branch.

## Using the library safely

- Request microphone access only after a user action and with informed consent. Use HTTPS or localhost. Make capture visible and provide a stop control. Release capture and stop the mixer separately.
- Serve the module, worker and worklet from the same trusted build. Never evaluate code or load worker modules from peer-supplied URLs.
- Limit source registrations and packet rates in the host. Authenticate participants and map capture times to a shared clock before submitting frames. The core has no transport or access control.
- Audio temporarily remains in memory for playout and worker recovery. Remove departed sources and stop engines promptly. The host controls recording, transmission and retention of any output. Review the [room demo](demo/README.md#live-protocol) before sending audio to another device.
