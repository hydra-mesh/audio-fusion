# Contributing to Hydra Mesh Audio Fusion

Use English for code, documentation, examples, pull requests and issues. Keep language-specific speech fixtures in their original language.

## Start locally

Use Node 24, npm, Git and a POSIX shell. For browser tests install the Playwright engines and serve the demo on loopback.

```sh
npm ci
npm ci --prefix demo
npx playwright install --with-deps chromium firefox webkit
npm run site
python3 -m http.server 3081 --bind 127.0.0.1 -d site
```

Open [the demo](http://127.0.0.1:3081/) and run `npm run test:browser` in a second terminal. The local benchmark needs no microphone. Stop the server after testing.

## Make a change

1. Edit [src](src/) and add a focused regression under [tests](tests/). Preserve 20 ms packet timing, caller ownership of output and the separation between audio, transport and recognition.
2. Run `npm test`, `npm run lint`, `npm run test:consumer`, `npm run test:detector` and `npm run test:extended`. Builds replace `dist/`. The site build also replaces `site/`. Review and commit changes to the generated Git distribution. Keep the demo bundle out of Git.
3. For audio changes compare identical inputs before and after. Report losses per seat, false splits and runtime cost. Review changed [detector counts](research/detector/counts.txt) before updating them. Use [central fixtures](https://github.com/hydra-mesh/benchmark-data) or synthetic inputs. Keep private recordings, models and transcripts out of Git and Actions artifacts.
4. Update the [changelog](CHANGELOG.md) and relevant [documentation](docs/README.md). Follow the [distribution checklist](docs/releases.md) and [security reporting policy](SECURITY.md).

## Dependencies and workflow maintenance

Keep the runtime dependency-free. Check upstream changes and licenses, inspect lockfile diffs and run `npm audit` in the root and demo. Use a clean install to verify upgrades. Reinstall browser binaries after Playwright updates.

Pin Actions by full upstream commit. Review changes with actionlint on [the workflow](.github/workflows/pages.yml). Only the deployment job gets Pages write and OIDC permissions. Keep secrets and live audio out of builds.
