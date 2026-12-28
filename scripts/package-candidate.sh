#!/usr/bin/env bash
# Package the checked-out Worker without uploading it or exporting account settings.
set -euo pipefail

[[ ${GITHUB_REPOSITORY:-} == CristianNichifor/romania-budget-dashboard-bff ]]
[[ ${GITHUB_REF:-} == refs/heads/dev ]]
[[ ${GITHUB_SHA:-} =~ ^[0-9a-f]{40}$ && $GITHUB_SHA == "$(git rev-parse HEAD)" ]]
[[ ${GITHUB_RUN_ID:-} =~ ^[1-9][0-9]*$ && ${GITHUB_RUN_ATTEMPT:-} =~ ^[1-9][0-9]*$ ]]
git diff --exit-code HEAD --quiet

output="${RUNNER_TEMP:?}/candidate"
mkdir "$output"
bundle=$(mktemp -d "$RUNNER_TEMP/worker.XXXXXXXX")
WRANGLER_SEND_METRICS=false pnpm exec wrangler deploy --dry-run --outdir "$bundle"
# Reject unexpected auxiliary modules instead of silently publishing an incomplete payload.
test "$(ls -A "$bundle" | LC_ALL=C sort)" = $'README.md\nindex.js\nindex.js.map'
test -s "$bundle/index.js"
test ! -L "$bundle/index.js"
mv "$bundle/index.js" "$bundle/worker.mjs"
node --input-type=module - "$bundle/worker.mjs" <<'JS'
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
globalThis.fetch = () => { throw new Error("Offline candidate smoke test"); };
const { default: worker } = await import(pathToFileURL(process.argv[2]));
const env = { DATA_SOURCE: "static", DATA_SOURCE_INS: "static" };
const response = await worker.fetch(new Request("https://test.invalid/api/health"), env);
assert.equal(response.status, 200);
assert.deepEqual(await response.json(), { status: "ready" });
JS

tar --mtime=@0 --owner=0 --group=0 --numeric-owner --mode=0644 \
  -C "$bundle" -cf - worker.mjs | gzip -n > "$output/candidate.tar.gz"
digest=$(sha256sum "$output/candidate.tar.gz")
jq -n --arg digest "${digest%% *}" '{
  schema: 1, repository: env.GITHUB_REPOSITORY, source_ref: env.GITHUB_REF,
  commit: env.GITHUB_SHA, artifact_sha256: $digest, gate: "validation",
  run_id: env.GITHUB_RUN_ID, run_attempt: env.GITHUB_RUN_ATTEMPT
}' > "$output/candidate.json"
