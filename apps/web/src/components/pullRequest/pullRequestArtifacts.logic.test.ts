import type { PullRequestArtifactSummary } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  PULL_REQUEST_ARTIFACT_HTML_CSP,
  PULL_REQUEST_ARTIFACT_HTML_SANDBOX,
  prepareSandboxedArtifactHtml,
  resolveArtifactCommitStatus,
  selectPullRequestArtifact,
} from "./pullRequestArtifacts.logic";

const makeArtifact = (
  overrides: Partial<PullRequestArtifactSummary> = {},
): PullRequestArtifactSummary => ({
  id: "1",
  number: 1,
  name: "Assessment",
  kind: "markdown",
  bodyBytes: 12,
  url: "https://github.com/acme/web/pull/1/artifacts/1",
  commitOid: null,
  creator: null,
  updatedBy: null,
  createdAt: null,
  updatedAt: null,
  ...overrides,
});

describe("resolveArtifactCommitStatus", () => {
  const head = "969d614991210b9c6120bee0fe6ddd47afd1f1c6";
  const earlier = "b8a9191000000000000000000000000000000000";

  it("matches full and short SHAs case-insensitively", () => {
    expect(resolveArtifactCommitStatus(head.toUpperCase(), head)).toEqual({
      status: "current",
      commitOid: head.toUpperCase(),
      shortSha: "969D614",
    });
    expect(resolveArtifactCommitStatus("969d614", head)).toEqual({
      status: "current",
      commitOid: "969d614",
      shortSha: "969d614",
    });
  });

  it("flags an artifact tied to an earlier commit as outdated against head", () => {
    expect(resolveArtifactCommitStatus(earlier, head)).toEqual({
      status: "outdated",
      commitOid: earlier,
      shortSha: "b8a9191",
      currentHeadShortSha: "969d614",
    });
  });

  it("returns linked when head sha is unavailable and unlinked when commit is null", () => {
    expect(resolveArtifactCommitStatus(earlier, undefined)).toEqual({
      status: "linked",
      commitOid: earlier,
      shortSha: "b8a9191",
    });
    expect(resolveArtifactCommitStatus(null, head)).toEqual({ status: "unlinked" });
  });
});

describe("prepareSandboxedArtifactHtml", () => {
  it("allows only allow-scripts and omits same-origin, forms, popups, modals, downloads, and top-navigation", () => {
    expect(PULL_REQUEST_ARTIFACT_HTML_SANDBOX).toBe("allow-scripts");
  });

  it("prepends strict self-contained CSP (no remote https media) ahead of any untrusted markup", () => {
    const adversarial =
      '\uFEFF  <!DOCTYPE html><html lang="en"><head><meta http-equiv="Content-Security-Policy" content="default-src *"><script>fetch("http://localhost:3773/api")</script></head><body>Hi</body></html>';
    const prepared = prepareSandboxedArtifactHtml(adversarial);

    expect(
      prepared.startsWith(
        `<!doctype html><meta charset="utf-8"><base href="about:srcdoc"><meta http-equiv="Content-Security-Policy" content="${PULL_REQUEST_ARTIFACT_HTML_CSP}"><meta name="referrer" content="no-referrer">`,
      ),
    ).toBe(true);
    expect(PULL_REQUEST_ARTIFACT_HTML_CSP).toContain("connect-src 'none'");
    expect(PULL_REQUEST_ARTIFACT_HTML_CSP).toContain("img-src data: blob:;");
    expect(PULL_REQUEST_ARTIFACT_HTML_CSP).not.toContain("https:");
    expect(PULL_REQUEST_ARTIFACT_HTML_CSP).toContain("frame-src 'none'");
    expect(PULL_REQUEST_ARTIFACT_HTML_CSP).toContain("form-action 'none'");
    expect(prepared.indexOf(PULL_REQUEST_ARTIFACT_HTML_CSP)).toBeLessThan(
      prepared.indexOf("default-src *"),
    );
  });
});

describe("selectPullRequestArtifact", () => {
  const first = makeArtifact({ id: "1", number: 4, name: "Assessment" });
  const second = makeArtifact({ id: "2", number: 5, name: "Visual Diff", kind: "html" });

  it("prefers revealed artifact number, then selected number, then first artifact", () => {
    expect(selectPullRequestArtifact([first, second], 4, 5)?.number).toBe(5);
    expect(selectPullRequestArtifact([first, second], 5, null)?.number).toBe(5);
    expect(selectPullRequestArtifact([first, second], 999, null)?.number).toBe(4);
    expect(selectPullRequestArtifact([], 4, 5)).toBeNull();
  });
});
