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
