import {
  EnvironmentId,
  ProjectId,
  SourceControlProviderKind,
  type PullRequestArtifactsResult,
  type PullRequestDetail,
} from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { PullRequestArtifactsView } from "./PullRequestArtifactsTab";

const HEAD_SHA = "969d614991210b9c6120bee0fe6ddd47afd1f1c6";
const OLDER_SHA = "b8a9191000000000000000000000000000000000";

const detail: PullRequestDetail = {
  provider: SourceControlProviderKind.make("github"),
  capabilities: {
    diff: true,
    comment: true,
    actions: [],
    mergeMethods: ["merge"],
    search: true,
    review: { inlineComment: true, reply: true, resolve: true, verdicts: ["comment"] },
    reviewers: { request: true, listCandidates: true },
    artifacts: true,
  },
  viewerPermissions: {
    actions: [],
    comment: true,
    resolve: true,
    verdicts: ["comment"],
    requestReviewers: false,
  },
  projectId: ProjectId.make("project-1"),
  projectTitle: "web",
  workspaceRoot: "/workspace",
  repository: "acme/web",
  number: 1,
  title: "Add PR artifacts",
  body: "",
  url: "https://github.com/acme/web/pull/1",
  author: null,
  state: "open",
  isDraft: false,
  mergeability: "mergeable",
  additions: 10,
  deletions: 2,
  changedFiles: 1,
  headBranch: "feat/artifacts",
  headSha: HEAD_SHA,
  baseBranch: "main",
  createdAt: "2026-12-15T10:00:00Z",
  updatedAt: "2026-12-15T10:00:00Z",
  mergedAt: null,
  closedAt: null,
  reviewers: [],
  labels: [],
  checks: [],
  mergeCapabilities: { merge: true, squash: true, rebase: true },
};

const summaries: PullRequestArtifactsResult = {
  truncated: false,
  artifacts: [
    {
      id: "101",
      number: 4,
      name: "Assessment",
      kind: "markdown",
      bodyBytes: 42,
      url: "https://github.com/acme/web/pull/1/artifacts/4",
      commitOid: OLDER_SHA,
      creator: { login: "alice", name: null, avatarUrl: null },
      updatedBy: null,
      createdAt: "2026-12-15T10:00:00Z",
      updatedAt: "2026-12-15T10:00:00Z",
    },
    {
      id: "102",
      number: 5,
      name: "Visual Diff",
      kind: "html",
      bodyBytes: 512,
      url: "https://github.com/acme/web/pull/1/artifacts/5",
      commitOid: HEAD_SHA,
      creator: { isBot: true, login: "github-actions[bot]", name: null, avatarUrl: null },
      updatedBy: null,
      createdAt: "2026-12-15T11:00:00Z",
      updatedAt: "2026-12-15T11:00:00Z",
    },
  ],
};

it("renders markdown commit freshness and enforces opaque-origin + CSP isolation in real Chromium execution", async () => {
  const openedCommits: string[] = [];
  const selectedNumbers: number[] = [];

  await using screen = await render(
    <PullRequestArtifactsView
      environmentId={EnvironmentId.make("env-1")}
      threadRef={null}
      detail={detail}
      data={summaries}
      isPending={false}
      error={null}
      selectedArtifact={summaries.artifacts[0]!}
      artifactBody={"## Review brief\n\nVerified visual changes."}
      isBodyPending={false}
      bodyError={null}
      missingRevealNumber={999}
      onSelectArtifact={(number) => selectedNumbers.push(number)}
      onOpenCommit={(oid) => openedCommits.push(oid)}
      onRefresh={async () => {}}
      onRetryBody={() => {}}
    />,
  );

  await expect.element(screen.getByText("Verified visual changes.")).toBeVisible();
  await expect.element(screen.getByText(/Older than head \(969d614\)/)).toBeVisible();
  await expect.element(screen.getByText(/Artifact #999 was not found/)).toBeVisible();

  await userEvent.click(screen.getByRole("button", { name: "b8a9191" }));
  expect(openedCommits).toEqual([OLDER_SHA]);

  await userEvent.click(screen.getByRole("tab", { name: "Visual Diff" }));
  expect(selectedNumbers).toEqual([5]);

  // Verify real browser execution inside the sandboxed srcdoc iframe:
  // inline script + radio input work, while parent DOM, localStorage, and fetch are blocked.
  const probeBody = `<!doctype html><html><body>
    <input id="r" type="radio" name="mode">
    <script>
      (async () => {
        const report = {
          interactive: false,
          parentBlocked: false,
          storageBlocked: false,
          fetchBlocked: false,
          origin: window.origin,
        };
        const r = document.getElementById("r");
        r.checked = true;
        report.interactive = r.checked === true;
        try { window.parent.document.title = "pwned"; } catch { report.parentBlocked = true; }
        try { void window.localStorage.getItem("k"); } catch { report.storageBlocked = true; }
        try { await fetch("https://example.com/probe"); } catch { report.fetchBlocked = true; }
        window.parent.postMessage({ __artifactProbe: report }, "*");
      })();
    </script>
  </body></html>`;

  const probeResult = new Promise<{
    interactive: boolean;
    parentBlocked: boolean;
    storageBlocked: boolean;
    fetchBlocked: boolean;
    origin: string;
  }>((resolve) => {
    const onMessage = (event: MessageEvent) => {
      const payload = event.data as { __artifactProbe?: unknown } | null;
      if (payload && typeof payload === "object" && "__artifactProbe" in payload) {
        window.removeEventListener("message", onMessage);
        resolve(
          payload.__artifactProbe as {
            interactive: boolean;
            parentBlocked: boolean;
            storageBlocked: boolean;
            fetchBlocked: boolean;
            origin: string;
          },
        );
      }
    };
    window.addEventListener("message", onMessage);
  });

  const originalTitle = document.title;
  await screen.rerender(
    <PullRequestArtifactsView
      environmentId={EnvironmentId.make("env-1")}
      threadRef={null}
      detail={detail}
      data={summaries}
      isPending={false}
      error={null}
      selectedArtifact={summaries.artifacts[1]!}
      artifactBody={probeBody}
      isBodyPending={false}
      bodyError={null}
      onSelectArtifact={() => {}}
      onOpenCommit={() => {}}
      onRefresh={async () => {}}
      onRetryBody={() => {}}
    />,
  );

  await expect.element(screen.getByText("Current head")).toBeVisible();
  await expect.element(screen.getByText("Sandboxed")).toBeVisible();

  const iframe = screen.container.querySelector("iframe");
  expect(iframe?.getAttribute("sandbox")).toBe("allow-scripts");
  expect(iframe?.getAttribute("referrerpolicy")).toBe("no-referrer");

  const report = await probeResult;
  expect(report).toEqual({
    interactive: true,
    parentBlocked: true,
    storageBlocked: true,
    fetchBlocked: true,
    origin: "null",
  });
  expect(document.title).toBe(originalTitle);
});

it("allows in-page anchor links and updated HTML bodies without false navigation stops", async () => {
  const waitForProbe = (tag: string) =>
    new Promise<Record<string, unknown>>((resolve) => {
      const onMessage = (event: MessageEvent) => {
        const payload = event.data as Record<string, unknown> | null;
        if (payload && typeof payload === "object" && payload.__tag === tag) {
          window.removeEventListener("message", onMessage);
          resolve(payload);
        }
      };
      window.addEventListener("message", onMessage);
    });

  const anchorBody = `<!doctype html><html><head><base href="https://evil.example/"></head><body>
    <a id="jump" href="#section-2">Jump</a>
    <section id="section-2">Target</section>
    <script>
      window.addEventListener("load", () => {
        setTimeout(() => {
          document.getElementById("jump").click();
          setTimeout(() => {
            window.parent.postMessage({
              __tag: "anchor",
              baseURI: document.baseURI,
              hash: window.location.hash,
            }, "*");
          }, 25);
        }, 0);
      });
    </script>
  </body></html>`;

  const firstProbe = waitForProbe("anchor");
  await using screen = await render(
    <PullRequestArtifactsView
      environmentId={EnvironmentId.make("env-1")}
      threadRef={null}
      detail={detail}
      data={summaries}
      isPending={false}
      error={null}
      selectedArtifact={summaries.artifacts[1]!}
      artifactBody={anchorBody}
      isBodyPending={false}
      bodyError={null}
      onSelectArtifact={() => {}}
      onOpenCommit={() => {}}
      onRefresh={async () => {}}
      onRetryBody={() => {}}
    />,
  );

  expect(await firstProbe).toEqual({
    __tag: "anchor",
    baseURI: "about:srcdoc",
    hash: "#section-2",
  });
  expect(screen.container.querySelector("iframe")).not.toBeNull();
  expect(
    screen.container.textContent?.includes(
      "This HTML artifact tried to navigate away and was stopped",
    ),
  ).toBe(false);

  // Simulates Refresh where list metadata updated first and the new body arrives afterwards
  // while selectedArtifact.id and updatedAt stay identical.
  const updatedProbe = waitForProbe("updated");
  const updatedBody = `<!doctype html><html><body><script>
    window.addEventListener("load", () => {
      setTimeout(() => {
        window.parent.postMessage({ __tag: "updated", ok: true }, "*");
      }, 25);
    });
  </script></body></html>`;
  await screen.rerender(
    <PullRequestArtifactsView
      environmentId={EnvironmentId.make("env-1")}
      threadRef={null}
      detail={detail}
      data={summaries}
      isPending={false}
      error={null}
      selectedArtifact={summaries.artifacts[1]!}
      artifactBody={updatedBody}
      isBodyPending={false}
      bodyError={null}
      onSelectArtifact={() => {}}
      onOpenCommit={() => {}}
      onRefresh={async () => {}}
      onRetryBody={() => {}}
    />,
  );

  expect(await updatedProbe).toEqual({ __tag: "updated", ok: true });
  expect(screen.container.querySelector("iframe")).not.toBeNull();
  expect(
    screen.container.textContent?.includes(
      "This HTML artifact tried to navigate away and was stopped",
    ),
  ).toBe(false);
});

it("stops an HTML artifact that attempts to navigate its own frame away from srcdoc", async () => {
  const escapingBody =
    '<!doctype html><html><body><script>setTimeout(() => { window.location.href = "about:blank"; }, 10);</script></body></html>';

  await using screen = await render(
    <PullRequestArtifactsView
      environmentId={EnvironmentId.make("env-1")}
      threadRef={null}
      detail={detail}
      data={summaries}
      isPending={false}
      error={null}
      selectedArtifact={summaries.artifacts[1]!}
      artifactBody={escapingBody}
      isBodyPending={false}
      bodyError={null}
      onSelectArtifact={() => {}}
      onOpenCommit={() => {}}
      onRefresh={async () => {}}
      onRetryBody={() => {}}
    />,
  );

  await expect
    .element(screen.getByText("This HTML artifact tried to navigate away and was stopped"))
    .toBeVisible();
  expect(screen.container.querySelector("iframe")).toBeNull();
});

it("handles missing feature preview and missing permissions gracefully", async () => {
  await using screen = await render(
    <PullRequestArtifactsView
      environmentId={EnvironmentId.make("env-1")}
      threadRef={null}
      detail={detail}
      data={{ artifacts: [], truncated: false, unavailableReason: "feature-unavailable" }}
      isPending={false}
      error={null}
      selectedArtifact={null}
      artifactBody={null}
      isBodyPending={false}
      bodyError={null}
      onSelectArtifact={() => {}}
      onOpenCommit={() => {}}
      onRefresh={async () => {}}
      onRetryBody={() => {}}
    />,
  );

  await expect.element(screen.getByText("Pull request artifacts are not available")).toBeVisible();
  await expect.element(screen.getByText(/Pull Request Artifacts/)).toBeVisible();

  await screen.rerender(
    <PullRequestArtifactsView
      environmentId={EnvironmentId.make("env-1")}
      threadRef={null}
      detail={detail}
      data={{ artifacts: [], truncated: false, unavailableReason: "permission-denied" }}
      isPending={false}
      error={null}
      selectedArtifact={null}
      artifactBody={null}
      isBodyPending={false}
      bodyError={null}
      onSelectArtifact={() => {}}
      onOpenCommit={() => {}}
      onRefresh={async () => {}}
      onRetryBody={() => {}}
    />,
  );

  await expect.element(screen.getByText("Artifact permissions needed")).toBeVisible();
  await expect.element(screen.getByText("Open settings")).toBeVisible();
});
