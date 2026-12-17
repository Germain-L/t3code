import type { PullRequestArtifactSummary } from "@t3tools/contracts";

/**
 * Self-contained HTML artifacts allow inline scripts/styles and data/blob media only; remote
 * subresources, connect-src, frames, workers, and form submissions are blocked by CSP (WebRTC is outside CSP).
 */
export const PULL_REQUEST_ARTIFACT_HTML_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data: blob:; connect-src 'none'; frame-src 'none'; child-src 'none'; object-src 'none'; worker-src 'none'; form-action 'none'; base-uri 'none'";

/**
 * Never include `allow-same-origin`: an opaque origin prevents untrusted PR HTML from reading
 * T3 Code's session, storage, DOM, or desktop preload APIs. `allow-forms` is omitted because
 * form submissions are disallowed while interactive `<input>`/`<button>` controls still work.
 */
export const PULL_REQUEST_ARTIFACT_HTML_SANDBOX = "allow-scripts";

const LEADING_DOCTYPE_PATTERN = /^\uFEFF?\s*(?:<!doctype\b[^>]*>\s*)?/i;
const MIN_SHORT_SHA_LENGTH = 7;

/**
 * Sets `about:srcdoc` as base (for in-page `#anchor` jumps) before CSP and referrer `<meta>` tags,
 * so the parser enforces our CSP first and later untrusted `<base>` or `<meta>` tags cannot widen it.
 */
export function prepareSandboxedArtifactHtml(body: string): string {
  const remainder = body.replace(LEADING_DOCTYPE_PATTERN, "");
  return `<!doctype html><meta charset="utf-8"><base href="about:srcdoc"><meta http-equiv="Content-Security-Policy" content="${PULL_REQUEST_ARTIFACT_HTML_CSP}"><meta name="referrer" content="no-referrer">${remainder}`;
}

export type ArtifactCommitStatus =
  | { readonly status: "current"; readonly commitOid: string; readonly shortSha: string }
  | {
      readonly status: "outdated";
      readonly commitOid: string;
      readonly shortSha: string;
      readonly currentHeadShortSha: string;
    }
  | { readonly status: "linked"; readonly commitOid: string; readonly shortSha: string }
  | { readonly status: "unlinked" };

function shortCommitSha(sha: string): string {
  return sha.trim().slice(0, 7);
}

function commitMatchesHead(commit: string, head: string): boolean {
  const left = commit.toLowerCase();
  const right = head.toLowerCase();
  if (left === right) return true;
  if (left.length < MIN_SHORT_SHA_LENGTH || right.length < MIN_SHORT_SHA_LENGTH) return false;
  return left.length < right.length ? right.startsWith(left) : left.startsWith(right);
}

export function resolveArtifactCommitStatus(
  artifactCommitOid: string | null,
  currentHeadSha: string | null | undefined,
): ArtifactCommitStatus {
  const commit = artifactCommitOid?.trim() ?? "";
  if (commit.length === 0) {
    return { status: "unlinked" };
  }
  const shortSha = shortCommitSha(commit);
  const head = currentHeadSha?.trim() ?? "";
  if (head.length === 0) {
    return { status: "linked", commitOid: commit, shortSha };
  }
  if (commitMatchesHead(commit, head)) {
    return { status: "current", commitOid: commit, shortSha };
  }
  return {
    status: "outdated",
    commitOid: commit,
    shortSha,
    currentHeadShortSha: shortCommitSha(head),
  };
}

export function selectPullRequestArtifact<T extends Pick<PullRequestArtifactSummary, "number">>(
  artifacts: ReadonlyArray<T>,
  selectedNumber: number | null,
  revealArtifactNumber?: number | null,
): T | null {
  if (artifacts.length === 0) return null;
  if (revealArtifactNumber != null) {
    const revealed = artifacts.find((artifact) => artifact.number === revealArtifactNumber);
    if (revealed !== undefined) return revealed;
  }
  if (selectedNumber !== null) {
    const selected = artifacts.find((artifact) => artifact.number === selectedNumber);
    if (selected !== undefined) return selected;
  }
  return artifacts[0] ?? null;
}
