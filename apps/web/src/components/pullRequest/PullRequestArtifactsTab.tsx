import { parsePullRequestAnchor } from "@t3tools/shared/pullRequestAnchor";
import type {
  EnvironmentId,
  PullRequestArtifactSummary,
  PullRequestArtifactsResult,
  PullRequestArtifactsUnavailableReason,
  PullRequestDetail,
  PullRequestRef,
  ScopedThreadRef,
} from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import { part, plural, T, useGT, Var } from "gt-react";
import {
  CheckCircle2Icon,
  Code2Icon,
  ExternalLinkIcon,
  FileTextIcon,
  GitCommitHorizontalIcon,
  InfoIcon,
  LockIcon,
  RotateCwIcon,
  ShieldIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { useOpenLink } from "~/browser/useOpenLink";
import { RelativeTime } from "~/components/RelativeTime";
import { useHtmlRenderTheme } from "~/hooks/useHtmlRenderTheme";
import { cn } from "~/lib/utils";
import { pullRequestEnvironment } from "~/state/pullRequests";
import { useEnvironmentQuery } from "~/state/query";

import { Alert, AlertDescription } from "../ui/alert";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "../ui/empty";
import { RefreshIcon } from "../ui/refresh-icon";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Spinner } from "../ui/spinner";
import { PullRequestMarkdown } from "./PullRequestMarkdown";
import {
  PULL_REQUEST_ARTIFACT_HTML_SANDBOX,
  prepareSandboxedArtifactHtml,
  resolveArtifactCommitStatus,
  selectPullRequestArtifact,
} from "./pullRequestArtifacts.logic";
import { PullRequestActorLabel, PullRequestMetaLine } from "./pullRequestPresentation";

function PullRequestArtifactsUnavailable({
  reason,
  environmentId,
  pullRequestUrl,
  threadRef,
  refreshing,
  onRefresh,
}: {
  readonly reason: PullRequestArtifactsUnavailableReason;
  readonly environmentId: EnvironmentId;
  readonly pullRequestUrl: string;
  readonly threadRef: ScopedThreadRef | null;
  readonly refreshing: boolean;
  readonly onRefresh: () => void;
}) {
  const gt = useGT();
  const openLink = useOpenLink(threadRef);
  const artifactsUrl = `${pullRequestUrl.replace(/\/+$/, "")}/artifacts`;
  const title =
    reason === "authentication-required"
      ? gt`GitHub sign-in required`
      : reason === "permission-denied"
        ? gt`Artifact permissions needed`
        : reason === "unsupported"
          ? gt`Artifacts are not supported on this host`
          : gt`Pull request artifacts are not available`;
  const description =
    reason === "authentication-required"
      ? gt`GitHub requires a working authenticated credential to read pull request artifacts, including on public repositories. Check your GitHub account in Settings → Source control & issues.`
      : reason === "permission-denied"
        ? gt`Your GitHub credential does not have permission to read pull request artifacts on this repository. Check that it grants Pull requests (read) access.`
        : reason === "unsupported"
          ? gt`This source control host does not expose native pull request artifacts.`
          : gt`GitHub did not expose artifacts for this pull request. Enable the "Pull Request Artifacts" preview in your GitHub Feature Preview settings, or check that this account has access to artifacts on this repository.`;
  const showSettings = reason === "authentication-required" || reason === "permission-denied";
  const showOpenOnGitHub = reason === "feature-unavailable" || reason === "permission-denied";

  return (
    <Empty className="scrollbar-gutter-both min-h-0 justify-center-safe overflow-y-auto [&>*]:shrink-0">
      <EmptyMedia variant="icon">
        {reason === "authentication-required" || reason === "permission-denied" ? (
          <LockIcon />
        ) : (
          <FileTextIcon />
        )}
      </EmptyMedia>
      <EmptyHeader>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
      <div className="flex flex-wrap justify-center gap-2">
        {showSettings ? (
          <Button
            size="sm"
            variant="outline"
            render={<Link to="/settings/source-control" search={{ machine: environmentId }} />}
          >
            {gt`Open settings`}
          </Button>
        ) : null}
        <Button
          size="sm"
          variant="outline"
          onClick={onRefresh}
          disabled={refreshing}
          aria-busy={refreshing}
        >
          <RefreshIcon size="sm" refreshing={refreshing} />
          <T>Refresh</T>
        </Button>
        {showOpenOnGitHub ? (
          <Button
            size="sm"
            variant="outline"
            render={<a href={artifactsUrl} target="_blank" rel="noopener noreferrer" />}
            onClick={(event) => {
              event.preventDefault();
              void openLink(artifactsUrl, { event }).catch(console.error);
            }}
          >
            <ExternalLinkIcon aria-hidden className="size-3.5" />
            <T>Open on GitHub</T>
          </Button>
        ) : null}
      </div>
    </Empty>
  );
}

function ArtifactCommitBadge({
  artifact,
  currentHeadSha,
  onOpenCommit,
}: {
  readonly artifact: PullRequestArtifactSummary;
  readonly currentHeadSha: string | undefined;
  readonly onOpenCommit: (oid: string) => void;
}) {
  const gt = useGT();
  const commitStatus = resolveArtifactCommitStatus(artifact.commitOid, currentHeadSha);
  if (commitStatus.status === "unlinked") {
    return <span className="text-xs text-muted-foreground">{gt`No linked commit`}</span>;
  }
  const commitButton = (
    <SharedTooltipTrigger
      label={gt`Inspect commit ${{ sha: commitStatus.shortSha }} in Code`}
      render={
        <button
          type="button"
          onClick={() => onOpenCommit(commitStatus.commitOid)}
          className="inline-flex cursor-pointer items-center gap-1 rounded px-1 py-0.5 font-mono text-xs text-foreground/85 transition-colors hover:bg-accent/50 hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <GitCommitHorizontalIcon aria-hidden className="size-3.5 text-muted-foreground" />
          {commitStatus.shortSha}
        </button>
      }
    />
  );
  if (commitStatus.status === "current") {
    return (
      <span className="inline-flex flex-wrap items-center gap-1.5">
        {commitButton}
        <Badge size="sm" variant="success">
          <CheckCircle2Icon aria-hidden />
          {gt`Current head`}
        </Badge>
      </span>
    );
  }
  if (commitStatus.status === "outdated") {
    return (
      <span className="inline-flex flex-wrap items-center gap-1.5">
        {commitButton}
        <Badge size="sm" variant="warning">
          <TriangleAlertIcon aria-hidden />
          {gt`Older than head (${{ sha: commitStatus.currentHeadShortSha }})`}
        </Badge>
      </span>
    );
  }
  return commitButton;
}

function SandboxedArtifactIframe({
  srcDoc,
  name,
  appearance,
  onNavigatedAway,
}: {
  readonly srcDoc: string;
  readonly name: string;
  readonly appearance: "light" | "dark";
  readonly onNavigatedAway: () => void;
}) {
  const initialLoadCompletedRef = useRef(false);

  return (
    <iframe
      srcDoc={srcDoc}
      sandbox={PULL_REQUEST_ARTIFACT_HTML_SANDBOX}
      referrerPolicy="no-referrer"
      title={name}
      className="block min-h-72 w-full flex-1 border-0"
      style={{ colorScheme: appearance }}
      onLoad={() => {
        // First load is our srcdoc; any subsequent load means the frame navigated away from it.
        if (initialLoadCompletedRef.current) {
          onNavigatedAway();
          return;
        }
        initialLoadCompletedRef.current = true;
      }}
    />
  );
}

function SandboxedHtmlArtifactFrame({
  name,
  body,
  appearance,
  onReload,
}: {
  readonly name: string;
  readonly body: string;
  readonly appearance: "light" | "dark";
  readonly onReload: () => void;
}) {
  const gt = useGT();
  const srcDoc = prepareSandboxedArtifactHtml(body);
  const [frameState, setFrameState] = useState({ srcDoc, generation: 0, navigatedAway: false });
  if (frameState.srcDoc !== srcDoc) {
    setFrameState({
      srcDoc,
      generation: frameState.generation + 1,
      navigatedAway: false,
    });
  }
  const navigatedAway = frameState.srcDoc === srcDoc && frameState.navigatedAway;

  if (navigatedAway) {
    return (
      <div className="flex min-h-72 flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
        <p className="text-sm font-medium text-foreground">
          {gt`This HTML artifact tried to navigate away and was stopped`}
        </p>
        <p className="max-w-md text-xs text-muted-foreground">
          {gt`Sandboxed HTML artifacts are kept on their initial document. Reload to view it again, or open it on GitHub to follow links.`}
        </p>
        <Button size="sm" variant="outline" onClick={onReload}>
          <RotateCwIcon aria-hidden className="size-3.5" />
          {gt`Reload`}
        </Button>
      </div>
    );
  }

  return (
    <SandboxedArtifactIframe
      key={frameState.generation}
      srcDoc={srcDoc}
      name={name}
      appearance={appearance}
      onNavigatedAway={() =>
        setFrameState((current) =>
          current.srcDoc === srcDoc ? { ...current, navigatedAway: true } : current,
        )
      }
    />
  );
}

export function PullRequestArtifactsView({
  scrollerRef,
  environmentId,
  threadRef,
  detail,
  data,
  isPending,
  error,
  selectedArtifact,
  artifactBody,
  isBodyPending,
  bodyError,
  missingRevealNumber,
  onSelectArtifact,
  onOpenCommit,
  onRefresh,
  onRetryBody,
}: {
  readonly scrollerRef?: ((node: HTMLElement | null) => void) | undefined;
  readonly environmentId: EnvironmentId;
  readonly threadRef: ScopedThreadRef | null;
  readonly detail: PullRequestDetail;
  readonly data: PullRequestArtifactsResult | null;
  readonly isPending: boolean;
  readonly error: string | null;
  readonly selectedArtifact: PullRequestArtifactSummary | null;
  readonly artifactBody: string | null;
  readonly isBodyPending: boolean;
  readonly bodyError: string | null;
  readonly missingRevealNumber?: number | null;
  readonly onSelectArtifact: (artifactNumber: number) => void;
  readonly onOpenCommit: (oid: string) => void;
  readonly onRefresh: () => Promise<void>;
  readonly onRetryBody: () => void;
}) {
  const gt = useGT();
  const theme = useHtmlRenderTheme();
  const openLink = useOpenLink(threadRef);
  const artifacts = data?.artifacts ?? [];
  const [reloadNonce, setReloadNonce] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  const handleRefresh = async () => {
    setRefreshing(true);
    await onRefresh();
    setRefreshing(false);
  };

  if (isPending && data === null) {
    return (
      <div
        tabIndex={-1}
        data-workspace-focus-default
        className="flex h-full min-h-48 items-center justify-center outline-none"
      >
        <Spinner />
      </div>
    );
  }

  if (error && data === null) {
    return (
      <div
        tabIndex={-1}
        data-workspace-focus-default
        className="flex h-full min-h-48 flex-col items-center justify-center gap-2 px-4 py-10 text-center outline-none"
      >
        <p className="text-sm font-medium text-foreground">
          <T>Could not load pull request artifacts</T>
        </p>
        <p className="max-w-md text-xs text-muted-foreground">{error}</p>
        <Button
          size="sm"
          variant="outline"
          disabled={refreshing}
          onClick={() => void handleRefresh()}
        >
          <RefreshIcon aria-hidden size="sm" refreshing={refreshing} />
          <T>Retry</T>
        </Button>
      </div>
    );
  }

  if (data?.unavailableReason !== undefined) {
    return (
      <div tabIndex={-1} data-workspace-focus-default className="flex h-full flex-col outline-none">
        <PullRequestArtifactsUnavailable
          reason={data.unavailableReason}
          environmentId={environmentId}
          pullRequestUrl={detail.url}
          threadRef={threadRef}
          refreshing={refreshing || isPending}
          onRefresh={() => void handleRefresh()}
        />
      </div>
    );
  }

  if (selectedArtifact === null) {
    return (
      <div tabIndex={-1} data-workspace-focus-default className="flex h-full flex-col outline-none">
        <Empty className="scrollbar-gutter-both min-h-0 justify-center-safe overflow-y-auto [&>*]:shrink-0">
          <EmptyMedia variant="icon">
            <FileTextIcon />
          </EmptyMedia>
          <EmptyHeader>
            <EmptyTitle>{gt`No artifacts yet`}</EmptyTitle>
            <EmptyDescription>
              {gt`Markdown and interactive HTML artifacts attached to this pull request on GitHub will appear here.`}
            </EmptyDescription>
          </EmptyHeader>
          <Button
            size="sm"
            variant="outline"
            onClick={() => void handleRefresh()}
            disabled={refreshing || isPending}
          >
            <RefreshIcon size="sm" refreshing={refreshing || isPending} />
            <T>Refresh</T>
          </Button>
        </Empty>
      </div>
    );
  }

  const commitStatus = resolveArtifactCommitStatus(selectedArtifact.commitOid, detail.headSha);
  const actor = selectedArtifact.updatedBy ?? selectedArtifact.creator;
  const timestamp = selectedArtifact.updatedAt ?? selectedArtifact.createdAt;
  const artifactUrl = selectedArtifact.url;

  return (
    <div
      tabIndex={-1}
      data-workspace-focus-default
      className="flex h-full min-h-0 flex-col outline-none"
    >
      {artifacts.length > 1 ? (
        <div
          role="tablist"
          aria-label={gt`Pull request artifacts`}
          className="scrollbar-gutter-both flex max-h-24 shrink-0 flex-wrap items-center gap-1.5 overflow-y-auto border-b border-border/60 px-4 py-2"
        >
          {artifacts.map((artifact) => {
            const active = artifact.number === selectedArtifact.number;
            const status = resolveArtifactCommitStatus(artifact.commitOid, detail.headSha);
            return (
              <button
                key={artifact.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onSelectArtifact(artifact.number)}
                className={cn(
                  "inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  active
                    ? "border-border bg-accent text-foreground"
                    : "border-transparent bg-muted/40 text-muted-foreground hover:bg-muted/80 hover:text-foreground",
                )}
              >
                {artifact.kind === "html" ? (
                  <Code2Icon aria-hidden className="size-3 shrink-0 opacity-75" />
                ) : (
                  <FileTextIcon aria-hidden className="size-3 shrink-0 opacity-75" />
                )}
                <span className="truncate">{artifact.name}</span>
                {status.status === "outdated" ? (
                  <SharedTooltipTrigger
                    label={gt`Linked to an earlier commit (${{ sha: status.shortSha }})`}
                    render={
                      <span
                        aria-hidden
                        className="size-1.5 shrink-0 rounded-full bg-warning-foreground"
                      />
                    }
                  />
                ) : null}
              </button>
            );
          })}
        </div>
      ) : null}

      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border/60 px-4 py-2.5">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <h3 className="truncate text-sm font-medium text-foreground">
              {selectedArtifact.name}
            </h3>
            <Badge size="sm" variant="secondary">
              {selectedArtifact.kind === "html" ? "HTML" : "Markdown"}
            </Badge>
            {selectedArtifact.kind === "html" ? (
              <Badge size="sm" variant="outline">
                <ShieldIcon aria-hidden />
                {gt`Sandboxed`}
              </Badge>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            <ArtifactCommitBadge
              artifact={selectedArtifact}
              currentHeadSha={detail.headSha}
              onOpenCommit={onOpenCommit}
            />
            {actor !== null || timestamp !== null ? (
              <PullRequestMetaLine>
                {actor !== null ? <PullRequestActorLabel actor={actor} /> : null}
                {timestamp !== null ? <RelativeTime timestamp={timestamp} /> : null}
              </PullRequestMetaLine>
            ) : null}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {selectedArtifact.kind === "html" ? (
            <Button
              size="xs"
              variant="ghost-muted"
              aria-label={gt`Reload HTML artifact`}
              onClick={() => setReloadNonce((count) => count + 1)}
            >
              <RotateCwIcon aria-hidden className="size-3.5" />
              {gt`Reload`}
            </Button>
          ) : null}
          <Button
            size="xs"
            variant="ghost-muted"
            aria-label={gt`Refresh artifacts`}
            disabled={refreshing || isPending}
            onClick={() => void handleRefresh()}
          >
            <RefreshIcon size="xs" refreshing={refreshing || isPending} />
            {gt`Refresh`}
          </Button>
          {artifactUrl !== null ? (
            <Button
              size="xs"
              variant="outline"
              render={<a href={artifactUrl} target="_blank" rel="noopener noreferrer" />}
              onClick={(event) => {
                event.preventDefault();
                void openLink(artifactUrl, { event }).catch(console.error);
              }}
            >
              <ExternalLinkIcon aria-hidden className="size-3" />
              <T>Open on GitHub</T>
            </Button>
          ) : null}
        </div>
      </div>

      {missingRevealNumber != null ? (
        <div className="shrink-0 px-4 pt-3">
          <Alert variant="info">
            <InfoIcon />
            <AlertDescription>
              {gt`Artifact #${{ number: missingRevealNumber }} was not found in the loaded list.`}
            </AlertDescription>
          </Alert>
        </div>
      ) : null}

      {data?.truncated ? (
        <div className="shrink-0 px-4 pt-3">
          <Alert variant="info">
            <InfoIcon />
            <AlertDescription>
              {gt`${plural(
                { count: artifacts.length },
                {
                  one: part`Showing the first ${{ count: artifacts.length }} artifact. Open this pull request on GitHub to view all artifacts.`,
                  other: part`Showing the first ${{ count: artifacts.length }} artifacts. Open this pull request on GitHub to view all artifacts.`,
                },
              )}`}
            </AlertDescription>
          </Alert>
        </div>
      ) : null}

      {commitStatus.status === "outdated" ? (
        <div className="shrink-0 px-4 pt-3">
          <Alert variant="warning">
            <TriangleAlertIcon />
            <AlertDescription>
              <T>
                This artifact was published for commit{" "}
                <code>
                  <Var>{commitStatus.shortSha}</Var>
                </code>
                , before the current head{" "}
                <code>
                  <Var>{commitStatus.currentHeadShortSha}</Var>
                </code>
                .
              </T>
            </AlertDescription>
          </Alert>
        </div>
      ) : null}

      {isBodyPending && artifactBody === null ? (
        <div className="flex min-h-48 flex-1 items-center justify-center">
          <Spinner />
        </div>
      ) : bodyError && artifactBody === null ? (
        <div className="flex min-h-48 flex-1 flex-col items-center justify-center gap-2 px-4 py-10 text-center">
          <p className="text-sm font-medium text-foreground">
            <T>Could not load artifact content</T>
          </p>
          <p className="max-w-md text-xs text-muted-foreground">{bodyError}</p>
          <Button size="sm" variant="outline" onClick={onRetryBody}>
            <RefreshIcon aria-hidden size="sm" />
            <T>Retry</T>
          </Button>
        </div>
      ) : selectedArtifact.kind === "html" ? (
        <div className="scrollbar-gutter-both flex min-h-0 flex-1 flex-col overflow-auto p-3 pb-16">
          <div className="flex min-h-72 flex-1 flex-col overflow-hidden rounded-lg border border-border/60 bg-background">
            <SandboxedHtmlArtifactFrame
              key={`${selectedArtifact.id}:${selectedArtifact.updatedAt ?? ""}:${reloadNonce}`}
              name={selectedArtifact.name}
              body={artifactBody ?? ""}
              appearance={theme.appearance}
              onReload={() => setReloadNonce((count) => count + 1)}
            />
          </div>
        </div>
      ) : (
        <div
          ref={scrollerRef}
          className="scrollbar-gutter-both min-h-0 flex-1 overflow-y-auto px-4 pt-4 pb-20"
        >
          {(artifactBody ?? "").trim().length === 0 ? (
            <p className="text-xs text-muted-foreground">{gt`This artifact has no content.`}</p>
          ) : (
            <PullRequestMarkdown
              text={artifactBody ?? ""}
              cwd={detail.workspaceRoot}
              environmentId={environmentId}
              threadRef={threadRef}
            />
          )}
        </div>
      )}
    </div>
  );
}

export function PullRequestArtifactsTab({
  scrollerRef,
  revealUrl,
  onRevealSettled,
  environmentId,
  threadRef,
  reference,
  detail,
  onOpenCommit,
  onRefreshFromHost,
}: {
  readonly scrollerRef?: (node: HTMLElement | null) => void;
  readonly revealUrl?: string | undefined;
  readonly onRevealSettled?: ((url: string) => void) | undefined;
  readonly environmentId: EnvironmentId;
  readonly threadRef: ScopedThreadRef | null;
  readonly reference: PullRequestRef;
  readonly detail: PullRequestDetail;
  readonly onOpenCommit: (oid: string) => void;
  readonly onRefreshFromHost: () => Promise<void>;
}) {
  const listQuery = useEnvironmentQuery(
    pullRequestEnvironment.artifacts({ environmentId, input: reference }),
  );
  const data = listQuery.data;
  const artifacts = data?.artifacts ?? [];

  const revealAnchor = parsePullRequestAnchor(revealUrl);
  const revealArtifactNumber =
    revealAnchor?.kind === "artifacts" ? (revealAnchor.artifactNumber ?? null) : null;

  const [selection, setSelection] = useState<{
    readonly number: number | null;
    readonly revealUrl: string | undefined;
    readonly missingRevealNumber: number | null;
  }>(() => ({ number: revealArtifactNumber, revealUrl, missingRevealNumber: null }));

  const revealMatched =
    revealUrl !== undefined && revealAnchor?.kind === "artifacts" && revealArtifactNumber !== null
      ? (artifacts.find((artifact) => artifact.number === revealArtifactNumber)?.number ?? null)
      : null;

  if (
    revealUrl !== undefined &&
    revealAnchor?.kind === "artifacts" &&
    data !== null &&
    selection.revealUrl !== revealUrl
  ) {
    setSelection({
      number: revealMatched ?? selection.number,
      revealUrl,
      missingRevealNumber:
        revealArtifactNumber !== null && revealMatched === null ? revealArtifactNumber : null,
    });
  }

  const selectedArtifact = selectPullRequestArtifact(
    artifacts,
    selection.number,
    revealArtifactNumber,
  );

  const bodyQuery = useEnvironmentQuery(
    selectedArtifact === null
      ? null
      : pullRequestEnvironment.artifact({
          environmentId,
          input: { ...reference, artifactNumber: selectedArtifact.number },
        }),
  );

  const settleReveal = useEffectEvent((url: string) => {
    onRevealSettled?.(url);
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- notifies parent once a clicked artifact URL has resolved against the loaded list
  useEffect(() => {
    if (revealUrl === undefined || revealAnchor?.kind !== "artifacts") return;
    if (listQuery.isPending && data === null) return;
    settleReveal(revealUrl);
  }, [data, listQuery.isPending, revealAnchor?.kind, revealUrl]);

  return (
    <PullRequestArtifactsView
      scrollerRef={scrollerRef}
      environmentId={environmentId}
      threadRef={threadRef}
      detail={detail}
      data={data}
      isPending={listQuery.isPending}
      error={listQuery.error}
      selectedArtifact={selectedArtifact}
      artifactBody={bodyQuery.data?.body ?? null}
      isBodyPending={bodyQuery.isPending}
      bodyError={bodyQuery.error}
      missingRevealNumber={selection.missingRevealNumber}
      onSelectArtifact={(artifactNumber) =>
        setSelection({ number: artifactNumber, revealUrl, missingRevealNumber: null })
      }
      onOpenCommit={onOpenCommit}
      onRefresh={async () => {
        await onRefreshFromHost();
        listQuery.refresh();
        bodyQuery.refresh();
      }}
      onRetryBody={bodyQuery.refresh}
    />
  );
}
