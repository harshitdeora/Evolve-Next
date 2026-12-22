# EVOLVE

EVOLVE is a local software evolution laboratory. It offers a bundled Python experiment and a restricted lab for selected files in GitHub repositories. Both generate candidate results, record evidence, and let the developer review changes before applying them.

## Start locally on Windows

Install Node.js 22.18 or later, Python 3.10 or later, Git and Docker Desktop with Linux containers. Start Docker Desktop. From the repository root install the Python verifier once:

```powershell
python -m pip install -r trusted-engine/verification/requirements.txt
```

Then run:

```powershell
./scripts/start-local.ps1
```

The launcher installs missing Node dependencies, pulls a pinned Python image, builds the demo backend, and starts the sites. Open [EVOLVE](http://localhost:3004). The [restricted repository lab](http://localhost:3003) is also available from the connection page. Keep the terminal running for the main website. The demo backend and repository lab continue running after it closes. The demo backend stores its data in the Docker volume `evolve-next-data`, and the restricted lab stores source snapshots and results under `trusted-engine/runs/`. Both contain potentially sensitive source data. Use trusted local storage and do not expose these single-user services to a network.

The launcher reuses an existing `evolve-next-product` container. After updating the image, preserve the data volume and recreate that container to use the updated image.

## Repository lab

Paste a GitHub URL into the repository lab, connect, select a branch and file, inspect it and start an evolution run. Public repositories need no token. The lab supports:

* Recognized Python ordered-deduplication and integer-total patterns with controlled JSON or integer input contracts.
* Syntax-preserving whitespace compaction for supported JavaScript, TypeScript, JSX, TSX and JSON files.
* Lossless gzip artifacts for files up to 500 KB in any language.

Not every repository contains a supported transformation. Runs can finish without a qualifying improvement. Repository code is treated as data. The Python experiments execute rebuilt, fixed templates in restricted Docker containers and compare results against independent references. Compaction checks parser structure and token preservation. Gzip outputs are independently decompressed and checked byte-for-byte. The lab does not install or execute arbitrary project test suites. Review the source diff and run the project's own tests in an appropriate environment before using a patch. File-size, encoding and repository-tree limits are shown by the lab when applicable.

For private repository read access, set `EVOLVE_REPO` to the exact `owner/repository` and set `GITHUB_TOKEN` in the environment before running the launcher. Use a narrowly scoped read-only token with access to that repository. The lab sends it to GitHub only for that configured repository. No credential is needed for Omega's deterministic workflow. Private access has not yet been verified end to end. Never commit tokens or paste them into repository URLs.

## Bundled demo and Omega

On the main site choose `demo:dataforge`, configure a run and start it. The demo backend runs a real [Future AGI Omega](https://docs.futureagi.com/docs/omega/orchestration/workflows/) workflow whose tool invokes the Python worker. The worker writes its own SQLite checkpoints and evidence. If it crashes, a watchdog restarts the workflow and the worker resumes from its latest checkpoint. An interrupted operation may repeat. Omega is used for workflow orchestration here. The current worker uses deterministic strategies and does not call a language model.

The full demo worker imports repository workloads and executes repository tests in subprocesses. Those subprocess limits are not sufficient isolation for untrusted code. For that reason this path is limited to the bundled demo. GitHub repository optimization uses the separate restricted lab. A shared hosted multi-user service, arbitrary project execution, automatic dependency installation, general AI-generated changes and autonomous multi-repository optimization are not implemented.

## Verification and hackathon status

The restricted lab was exercised through a browser with `sindresorhus/slugify`. A downloaded JavaScript patch reduced `index.js` from 9,037 to 8,843 bytes and applied to the pinned source. This is a source-size result and says nothing about application runtime. A separate bundled Omega demo completed, and a forced worker termination was followed by watchdog recovery and a completed run. See [PROGRESS.md](PROGRESS.md) for details and limitations.

The [Night Shift rules](https://www.wemakedevs.org/hackathons/nightshift/rules) require Tirion, agents running on Omega, a public open-source repository, an unchanged passing SonarQube gate, a six-hour unattended run with logs and a short demo including a pull-the-plug test. The six-hour run, Tirion evidence, the new repository's SonarQube project and gate, full submission and unrestricted repository execution are not yet verified. The demo's logical roles are not independent model-driven agents. A duration setting is a maximum budget, and a run may end earlier when generation or candidate limits are reached.

The CI configuration targets `harshitdeora_Evolve-Next`. Create that SonarQube Cloud project and configure its scanner token before relying on its gate. The old Evolve project's status is not evidence for this repository.

## Development checks

```powershell
python -m unittest discover -s scripts -p test_repository_inputs.py
npm test --prefix trusted-engine/apps/orchestrator
npm run build
npm run build --prefix trusted-engine/apps/web
```

The source code is MIT licensed. The restricted engine is adapted from the author's earlier Evolve repository.
