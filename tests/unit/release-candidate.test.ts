import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workflow = readFileSync(
  ".github/workflows/release-candidate.yml",
  "utf8"
);

describe("Worker candidate workflow", () => {
  it("uses the dev event commit without deployment credentials", () => {
    expect(workflow).toContain("branches: [dev]");
    expect(workflow).toContain("github.ref == 'refs/heads/dev'");
    expect(workflow).toContain("ref: ${{ github.sha }}");
    expect(workflow).toContain("persist-credentials: false");
    expect(workflow).toContain("contents: read");
    expect(workflow).not.toMatch(
      /id-token:|:\s*write\b|secrets\.|wrangler deploy/
    );
  });

  it("checks before packaging and uploads only the two candidate files", () => {
    expect(workflow).toMatch(
      /pnpm check[\s\S]+pnpm build[\s\S]+bash scripts\/package-candidate\.sh[\s\S]+actions\/upload-artifact@/
    );
    expect(workflow).toContain(
      "candidate-${{ github.sha }}-${{ github.run_id }}-${{ github.run_attempt }}"
    );
    expect(workflow.match(/\$\{\{ runner\.temp \}\}\/candidate\/\S+/g)).toEqual(
      [
        "${{ runner.temp }}/candidate/candidate.json",
        "${{ runner.temp }}/candidate/candidate.tar.gz",
      ]
    );
  });
});

describe("Existing Worker deployment", () => {
  const deployment = readFileSync(
    ".github/workflows/deploy-cloudflare.yml",
    "utf8"
  );
  const [unprivileged, deploy] = deployment.split("\n  deploy:\n");

  it("allows pushes to main or dev and manual runs on dev only", () => {
    expect(unprivileged).toContain(
      `  verify:
    if: >-
      github.repository == 'CristianNichifor/romania-budget-dashboard-bff' &&
      ((github.event_name == 'push' && (github.ref == 'refs/heads/dev' || github.ref == 'refs/heads/main')) ||
       (github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/dev'))
    runs-on:`
    );
    expect(deploy).toContain(
      "needs: verify\n    if: needs.verify.result == 'success'"
    );
    expect(deployment.match(/ref: \$\{\{ github\.sha \}\}/g)).toHaveLength(2);
  });

  it.each([
    ["push", "refs/heads/main", 0],
    ["push", "refs/heads/dev", 0],
    ["workflow_dispatch", "refs/heads/dev", 0],
    ["workflow_dispatch", "refs/heads/main", 1],
    ["workflow_dispatch", "refs/heads/Dev", 1],
    ["push", "refs/heads/other", 1],
    ["push", "refs/tags/dev", 1],
    ["pull_request", "refs/heads/main", 1],
  ] as const)("checks %s on %s before checkout", (event, ref, status) => {
    const guard = unprivileged!
      .split("actions/checkout")[0]!
      .match(/case "[^"]+" in[\s\S]*?esac/)?.[0];
    expect(guard).toBeDefined();
    expect(
      spawnSync("bash", ["-c", guard!], {
        env: { GITHUB_EVENT_NAME: event, GITHUB_REF: ref },
      }).status
    ).toBe(status);
  });

  it("limits OIDC to deployment", () => {
    expect(unprivileged).not.toContain("id-token:");
    expect(deploy).toContain(
      "permissions:\n      contents: read\n      id-token: write"
    );
  });
});
