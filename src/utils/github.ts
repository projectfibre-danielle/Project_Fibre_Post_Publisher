import { BlogPost, DraftPost, GitHubSettings, SavedDraft } from '../types/blog';
import { isRepoAssetPath } from './markdown';
import {
  getTodayDateString,
  mergeSavedDraftLists,
  parseTagsInput,
  persistSavedDrafts,
  slugify,
} from './storage';

export class GitHubApiError extends Error {
  public readonly status: number;
  public readonly isAuthError: boolean;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'GitHubApiError';
    this.status = status;
    this.isAuthError = status === 401 || status === 403;
  }
}

export function base64ToUtf8(base64: string): string {
  const clean = base64.replace(/\s/g, '');
  const binary = atob(clean);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder('utf-8').decode(bytes);
}

export function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function encodeRepoPath(path: string): string {
  return path
    .split('/')
    .map((segment) => segment.trim())
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

function buildHeaders(token: string): HeadersInit {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token.trim()}`,
    'X-GitHub-Api-Version': '2022-11-28',
  };
}

function validateSettings(settings: GitHubSettings): void {
  if (!settings.owner.trim()) {
    throw new GitHubApiError('GitHub Owner / Username is required in Settings.', 400);
  }
  if (!settings.repo.trim()) {
    throw new GitHubApiError('Repository Name is required in Settings.', 400);
  }
  if (!settings.path.trim()) {
    throw new GitHubApiError('File Path is required in Settings.', 400);
  }
  if (!settings.branch.trim()) {
    throw new GitHubApiError('Branch is required in Settings.', 400);
  }
  if (!settings.token.trim()) {
    throw new GitHubApiError(
      'GitHub Personal Access Token is missing. Open Settings to paste your token.',
      401
    );
  }
}

async function parseGitHubError(response: Response, fallback: string): Promise<GitHubApiError> {
  let apiMessage = fallback;
  try {
    const data = (await response.json()) as { message?: string };
    if (data?.message) {
      apiMessage = data.message;
    }
  } catch {
    // Keep fallback message
  }
  return new GitHubApiError(apiMessage, response.status);
}

function normalizePostRecord(raw: unknown, index: number): BlogPost {
  const item = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const title = typeof item.title === 'string' ? item.title : `Untitled Post ${index + 1}`;
  const tags = Array.isArray(item.tags)
    ? item.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
    : typeof item.category === 'string' && item.category.trim()
      ? [item.category.trim()]
      : [];
  const category =
    typeof item.category === 'string' && item.category.trim()
      ? item.category.trim()
      : tags[0] ?? 'General';
  const excerpt =
    typeof item.excerpt === 'string'
      ? item.excerpt
      : typeof item.summary === 'string'
        ? item.summary
        : '';
  const content =
    typeof item.content === 'string'
      ? item.content
      : typeof item.body === 'string'
        ? item.body
        : typeof item.markdown === 'string'
          ? item.markdown
          : '';
  const rawPublishedDate =
    typeof item.publishedDate === 'string' && item.publishedDate
      ? item.publishedDate
      : '';
  const rawDate =
    typeof item.date === 'string' && item.date ? item.date : '';
  const publishedDate = rawPublishedDate || rawDate;
  const date = rawDate || rawPublishedDate;
  const updatedDate =
    typeof item.updatedDate === 'string' && item.updatedDate
      ? item.updatedDate
      : undefined;
  const id =
    typeof item.id === 'string' && item.id
      ? item.id
      : typeof item.id === 'number'
        ? String(item.id)
        : `${slugify(title) || 'post'}-${index}`;
  const slug =
    typeof item.slug === 'string' && item.slug
      ? item.slug
      : slugify(title) || `post-${index}`;
  const createdAt =
    typeof item.createdAt === 'string' ? item.createdAt : new Date().toISOString();
  const updatedAt =
    typeof item.updatedAt === 'string' ? item.updatedAt : createdAt;

  return {
    ...item,
    id,
    slug,
    title,
    date,
    ...(publishedDate ? { publishedDate } : {}),
    ...(updatedDate ? { updatedDate } : {}),
    category,
    tags,
    excerpt,
    content,
    createdAt,
    updatedAt,
  };
}

export interface FetchPostsResult {
  posts: BlogPost[];
  sha: string;
  htmlUrl?: string;
}

export async function fetchPostsFromGitHub(
  settings: GitHubSettings
): Promise<FetchPostsResult> {
  validateSettings(settings);

  const owner = encodeURIComponent(settings.owner.trim());
  const repo = encodeURIComponent(settings.repo.trim());
  const path = encodeRepoPath(settings.path.trim());
  const branch = encodeURIComponent(settings.branch.trim());
  const url = `https://api.github.com/repos/${owner}/${repo}/contents/${path}?ref=${branch}`;

  const response = await fetch(url, {
    method: 'GET',
    headers: buildHeaders(settings.token),
    cache: 'no-store',
  });

  if (!response.ok) {
    throw await parseGitHubError(
      response,
      `Failed to fetch ${settings.path} (HTTP ${response.status}).`
    );
  }

  const data = (await response.json()) as {
    content?: string;
    encoding?: string;
    sha?: string;
    html_url?: string;
  };

  if (!data.sha) {
    throw new GitHubApiError('GitHub response did not include a file SHA.', 500);
  }

  if (!data.content) {
    return { posts: [], sha: data.sha, htmlUrl: data.html_url };
  }

  const decodedText = base64ToUtf8(data.content);
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(decodedText.trim() || '[]');
  } catch {
    throw new GitHubApiError(
      `${settings.path} does not contain valid JSON. Please check the file on GitHub.`,
      422
    );
  }

  if (!Array.isArray(parsedJson)) {
    throw new GitHubApiError(
      `${settings.path} must contain a JSON array of posts.`,
      422
    );
  }

  const posts = parsedJson.map((item, idx) => normalizePostRecord(item, idx));
  return {
    posts,
    sha: data.sha,
    htmlUrl: data.html_url,
  };
}

export interface CommitResult {
  sha: string;
  commitSha: string;
  commitUrl?: string;
  htmlUrl?: string;
  posts: BlogPost[];
}

export async function commitPostsToGitHub(
  settings: GitHubSettings,
  posts: BlogPost[],
  sha: string | null,
  commitMessage: string
): Promise<CommitResult> {
  validateSettings(settings);

  const owner = encodeURIComponent(settings.owner.trim());
  const repo = encodeURIComponent(settings.repo.trim());
  const path = encodeRepoPath(settings.path.trim());
  const url = `https://api.github.com/repos/${owner}/${repo}/contents/${path}`;

  const serializedJson = JSON.stringify(posts, null, 2) + '\n';
  const encodedContent = utf8ToBase64(serializedJson);

  const body: Record<string, string> = {
    message: commitMessage,
    content: encodedContent,
    branch: settings.branch.trim(),
  };
  if (sha) {
    body.sha = sha;
  }

  const response = await fetch(url, {
    method: 'PUT',
    headers: {
      ...buildHeaders(settings.token),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    throw await parseGitHubError(
      response,
      `Failed to commit changes to ${settings.path} (HTTP ${response.status}).`
    );
  }

  const result = (await response.json()) as {
    content?: { sha?: string; html_url?: string };
    commit?: { sha?: string; html_url?: string };
  };

  return {
    sha: result.content?.sha ?? sha ?? '',
    commitSha: result.commit?.sha ?? '',
    commitUrl: result.commit?.html_url,
    htmlUrl: result.content?.html_url,
    posts,
  };
}

export async function publishPostToGitHub(
  settings: GitHubSettings,
  draft: DraftPost,
  onProgress: (step: string) => void
): Promise<{ result: CommitResult; savedPost: BlogPost; wasUpdate: boolean }> {
  validateSettings(settings);

  const title = draft.title.trim();
  if (!title) {
    throw new GitHubApiError('Please enter a Post Title before publishing.', 400);
  }
  if (!draft.content.trim()) {
    throw new GitHubApiError('Please write some post content before publishing.', 400);
  }

  onProgress(`Fetching ${settings.path} from ${settings.owner}/${settings.repo} (${settings.branch})...`);

  let existingPosts: BlogPost[] = [];
  let currentSha: string | null = null;

  try {
    const fetched = await fetchPostsFromGitHub(settings);
    existingPosts = fetched.posts;
    currentSha = fetched.sha;
  } catch (err) {
    if (err instanceof GitHubApiError && err.status === 404) {
      // Allow initializing a brand-new posts.json file if it does not exist yet
      existingPosts = [];
      currentSha = null;
    } else {
      throw err;
    }
  }

  onProgress('Preparing UTF-8 JSON payload...');

  const nowIso = new Date().toISOString();
  const todayDate = getTodayDateString();
  const { category, tags } = parseTagsInput(draft.categoryTags);
  const inputSlug = slugify(draft.slug.trim() || title) || `post-${Date.now()}`;

  const existingIndex = draft.editingId
    ? existingPosts.findIndex((p) => p.id === draft.editingId)
    : -1;

  const wasUpdate = existingIndex !== -1;
  const existingPost = wasUpdate ? existingPosts[existingIndex] : null;

  // Preserve original slug/filename and publishedDate/date when editing an already-published post
  const resolvedSlug =
    wasUpdate && existingPost?.slug ? existingPost.slug : inputSlug;
  const resolvedPublishDate = wasUpdate
    ? existingPost?.publishedDate ||
      existingPost?.date ||
      draft.publishedDate ||
      draft.date ||
      todayDate
    : draft.date || todayDate;

  let resolvedUpdatedDate: string | undefined;
  if (wasUpdate) {
    if (draft.setUpdatedDate === true) {
      resolvedUpdatedDate = draft.updatedDate?.trim() || todayDate;
    } else if (draft.setUpdatedDate === false) {
      resolvedUpdatedDate = undefined;
    } else if (draft.updatedDate?.trim()) {
      resolvedUpdatedDate = draft.updatedDate.trim();
    } else if (existingPost?.updatedDate) {
      resolvedUpdatedDate = existingPost.updatedDate;
    }
  } else if (draft.setUpdatedDate && draft.updatedDate?.trim()) {
    resolvedUpdatedDate = draft.updatedDate.trim();
  }

  const baseRecord: Record<string, unknown> = {
    ...(existingPost ?? {}),
    ...(draft.extraFields ?? {}),
  };
  delete baseRecord.updatedDate;
  if (wasUpdate && existingPost) {
    if (typeof existingPost.filename === 'string') {
      baseRecord.filename = existingPost.filename;
    }
    if (typeof existingPost.fileName === 'string') {
      baseRecord.fileName = existingPost.fileName;
    }
  }

  const savedPost: BlogPost = {
    ...baseRecord,
    id:
      draft.editingId ||
      (typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `post-${Date.now()}`),
    slug: resolvedSlug,
    title,
    date: resolvedPublishDate,
    publishedDate: resolvedPublishDate,
    ...(resolvedUpdatedDate ? { updatedDate: resolvedUpdatedDate } : {}),
    category,
    tags,
    excerpt: draft.summary.trim(),
    content: draft.content.trim(),
    createdAt:
      (wasUpdate ? existingPost?.createdAt : draft.createdAt) || nowIso,
    updatedAt: nowIso,
  };

  const nextPosts = wasUpdate
    ? existingPosts.map((post, idx) => (idx === existingIndex ? savedPost : post))
    : [savedPost, ...existingPosts];

  const commitMessage = wasUpdate ? `Update post: ${title}` : `Publish post: ${title}`;
  onProgress(`Committing "${commitMessage}" to GitHub...`);

  const result = await commitPostsToGitHub(
    settings,
    nextPosts,
    currentSha,
    commitMessage
  );

  return { result, savedPost, wasUpdate };
}

export async function deletePostFromGitHub(
  settings: GitHubSettings,
  postId: string,
  postTitle: string,
  onProgress: (step: string) => void
): Promise<CommitResult> {
  validateSettings(settings);

  onProgress(`Fetching latest ${settings.path} before deleting...`);
  const { posts, sha } = await fetchPostsFromGitHub(settings);

  const filtered = posts.filter((post) => post.id !== postId);
  if (filtered.length === posts.length) {
    throw new GitHubApiError(`Post "${postTitle}" was not found in ${settings.path}.`, 404);
  }

  const commitMessage = `Delete post: ${postTitle}`;
  onProgress(`Committing "${commitMessage}" to GitHub...`);

  return commitPostsToGitHub(settings, filtered, sha, commitMessage);
}

export async function testGitHubConnection(
  settings: GitHubSettings
): Promise<{ postCount: number; fileExists: boolean }> {
  validateSettings(settings);

  try {
    const { posts } = await fetchPostsFromGitHub(settings);
    return { postCount: posts.length, fileExists: true };
  } catch (err) {
    if (err instanceof GitHubApiError && err.status === 404) {
      // Check if the repo itself is accessible
      const owner = encodeURIComponent(settings.owner.trim());
      const repo = encodeURIComponent(settings.repo.trim());
      const repoRes = await fetch(`https://api.github.com/repos/${owner}/${repo}`, {
        method: 'GET',
        headers: buildHeaders(settings.token),
        cache: 'no-store',
      });
      if (!repoRes.ok) {
        throw await parseGitHubError(
          repoRes,
          `Unable to access repository ${settings.owner}/${settings.repo}.`
        );
      }
      return { postCount: 0, fileExists: false };
    }
    throw err;
  }
}

function getDraftsConfig(settings: GitHubSettings): {
  draftsBranch: string;
  draftsPath: string;
} {
  return {
    draftsBranch: settings.draftsBranch?.trim() || 'drafts',
    draftsPath: settings.draftsPath?.trim() || 'src/data/drafts.json',
  };
}

function normalizeDraftRecord(raw: unknown): SavedDraft | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  const draftId = typeof item.draftId === 'string' && item.draftId ? item.draftId : '';
  if (!draftId) return null;
  const savedAt =
    typeof item.savedAt === 'string' && item.savedAt
      ? item.savedAt
      : new Date().toISOString();

  return {
    draftId,
    activeDraftId: draftId,
    editingId: typeof item.editingId === 'string' ? item.editingId : null,
    title: typeof item.title === 'string' ? item.title : '',
    slug: typeof item.slug === 'string' ? item.slug : '',
    date:
      typeof item.date === 'string' && item.date
        ? item.date
        : typeof item.publishedDate === 'string' && item.publishedDate
          ? item.publishedDate
          : getTodayDateString(),
    publishedDate:
      typeof item.publishedDate === 'string' && item.publishedDate
        ? item.publishedDate
        : null,
    updatedDate:
      typeof item.updatedDate === 'string' ? item.updatedDate : '',
    setUpdatedDate:
      typeof item.setUpdatedDate === 'boolean' ? item.setUpdatedDate : false,
    categoryTags: typeof item.categoryTags === 'string' ? item.categoryTags : '',
    summary: typeof item.summary === 'string' ? item.summary : '',
    content: typeof item.content === 'string' ? item.content : '',
    createdAt: typeof item.createdAt === 'string' ? item.createdAt : null,
    savedAt,
    publishedAt: typeof item.publishedAt === 'string' ? item.publishedAt : null,
    syncedAt: typeof item.syncedAt === 'string' && item.syncedAt ? item.syncedAt : savedAt,
    extraFields:
      item.extraFields && typeof item.extraFields === 'object'
        ? (item.extraFields as Record<string, unknown>)
        : undefined,
  };
}

async function getBranchHeadSha(
  settings: GitHubSettings,
  branchName: string
): Promise<string | null> {
  const owner = encodeURIComponent(settings.owner.trim());
  const repo = encodeURIComponent(settings.repo.trim());
  const refPath = encodeRepoPath(branchName);
  const res = await fetch(
    `https://api.github.com/repos/${owner}/${repo}/git/ref/heads/${refPath}`,
    {
      method: 'GET',
      headers: buildHeaders(settings.token),
      cache: 'no-store',
    }
  );
  if (res.status === 404) return null;
  if (!res.ok) {
    throw await parseGitHubError(
      res,
      `Could not check branch "${branchName}" on GitHub.`
    );
  }
  const data = (await res.json()) as { object?: { sha?: string } };
  return data.object?.sha ?? null;
}

export async function ensureDraftsBranchExists(
  settings: GitHubSettings
): Promise<string> {
  validateSettings(settings);
  const { draftsBranch } = getDraftsConfig(settings);

  const existingSha = await getBranchHeadSha(settings, draftsBranch);
  if (existingSha) return existingSha;

  const owner = encodeURIComponent(settings.owner.trim());
  const repo = encodeURIComponent(settings.repo.trim());

  let baseSha = await getBranchHeadSha(settings, settings.branch.trim() || 'main');
  if (!baseSha) {
    const repoRes = await fetch(`https://api.github.com/repos/${owner}/${repo}`, {
      method: 'GET',
      headers: buildHeaders(settings.token),
      cache: 'no-store',
    });
    if (!repoRes.ok) {
      throw await parseGitHubError(
        repoRes,
        `Unable to access repository ${settings.owner}/${settings.repo}.`
      );
    }
    const repoData = (await repoRes.json()) as { default_branch?: string };
    if (repoData.default_branch) {
      baseSha = await getBranchHeadSha(settings, repoData.default_branch);
    }
  }

  if (!baseSha) {
    throw new GitHubApiError(
      `Cannot create the "${draftsBranch}" branch because "${settings.branch}" has no initial commit yet.`,
      422
    );
  }

  const createRes = await fetch(
    `https://api.github.com/repos/${owner}/${repo}/git/refs`,
    {
      method: 'POST',
      headers: {
        ...buildHeaders(settings.token),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        ref: `refs/heads/${draftsBranch}`,
        sha: baseSha,
      }),
    }
  );

  if (!createRes.ok) {
    // Handle concurrent creation cleanly
    if (createRes.status === 422) {
      const retrySha = await getBranchHeadSha(settings, draftsBranch);
      if (retrySha) return retrySha;
    }
    throw await parseGitHubError(
      createRes,
      `Failed to create "${draftsBranch}" branch on GitHub.`
    );
  }

  const created = (await createRes.json()) as { object?: { sha?: string } };
  return created.object?.sha ?? baseSha;
}

export interface FetchDraftsResult {
  drafts: SavedDraft[];
  sha: string | null;
  branchExists: boolean;
}

export async function fetchDraftsFromGitHub(
  settings: GitHubSettings
): Promise<FetchDraftsResult> {
  validateSettings(settings);
  const { draftsBranch, draftsPath } = getDraftsConfig(settings);

  const owner = encodeURIComponent(settings.owner.trim());
  const repo = encodeURIComponent(settings.repo.trim());
  const path = encodeRepoPath(draftsPath);
  const branch = encodeURIComponent(draftsBranch);
  const url = `https://api.github.com/repos/${owner}/${repo}/contents/${path}?ref=${branch}`;

  const response = await fetch(url, {
    method: 'GET',
    headers: buildHeaders(settings.token),
    cache: 'no-store',
  });

  if (response.status === 404) {
    const branchSha = await getBranchHeadSha(settings, draftsBranch);
    return {
      drafts: [],
      sha: null,
      branchExists: Boolean(branchSha),
    };
  }

  if (!response.ok) {
    throw await parseGitHubError(
      response,
      `Failed to fetch ${draftsPath} from branch "${draftsBranch}" (HTTP ${response.status}).`
    );
  }

  const data = (await response.json()) as {
    content?: string;
    sha?: string;
  };

  if (!data.content) {
    return { drafts: [], sha: data.sha ?? null, branchExists: true };
  }

  const decodedText = base64ToUtf8(data.content);
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(decodedText.trim() || '[]');
  } catch {
    throw new GitHubApiError(
      `${draftsPath} on branch "${draftsBranch}" does not contain valid JSON.`,
      422
    );
  }

  if (!Array.isArray(parsedJson)) {
    throw new GitHubApiError(
      `${draftsPath} on branch "${draftsBranch}" must contain a JSON array.`,
      422
    );
  }

  const drafts = parsedJson
    .map(normalizeDraftRecord)
    .filter((item): item is SavedDraft => item !== null);

  return {
    drafts,
    sha: data.sha ?? null,
    branchExists: true,
  };
}

async function commitDraftsToGitHub(
  settings: GitHubSettings,
  drafts: SavedDraft[],
  sha: string | null,
  commitMessage: string
): Promise<{ sha: string; drafts: SavedDraft[] }> {
  const { draftsBranch, draftsPath } = getDraftsConfig(settings);
  const owner = encodeURIComponent(settings.owner.trim());
  const repo = encodeURIComponent(settings.repo.trim());
  const path = encodeRepoPath(draftsPath);
  const url = `https://api.github.com/repos/${owner}/${repo}/contents/${path}`;

  const serializedJson = JSON.stringify(drafts, null, 2) + '\n';
  const encodedContent = utf8ToBase64(serializedJson);

  const body: Record<string, string> = {
    message: commitMessage,
    content: encodedContent,
    branch: draftsBranch,
  };
  if (sha) {
    body.sha = sha;
  }

  const response = await fetch(url, {
    method: 'PUT',
    headers: {
      ...buildHeaders(settings.token),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    throw await parseGitHubError(
      response,
      `Failed to commit drafts to ${draftsPath} on branch "${draftsBranch}" (HTTP ${response.status}).`
    );
  }

  const result = (await response.json()) as {
    content?: { sha?: string };
  };

  return {
    sha: result.content?.sha ?? sha ?? '',
    drafts,
  };
}

export async function upsertDraftToGitHub(
  settings: GitHubSettings,
  draft: SavedDraft
): Promise<{ drafts: SavedDraft[]; savedDraft: SavedDraft }> {
  validateSettings(settings);
  await ensureDraftsBranchExists(settings);

  const run = async (): Promise<{ drafts: SavedDraft[]; savedDraft: SavedDraft }> => {
    const { drafts: remoteDrafts, sha } = await fetchDraftsFromGitHub(settings);
    const stamp = new Date().toISOString();
    const stampedDraft: SavedDraft = {
      ...draft,
      activeDraftId: draft.draftId,
      syncedAt: stamp,
    };

    const exists = remoteDrafts.some((d) => d.draftId === stampedDraft.draftId);
    const nextRemote = (
      exists
        ? remoteDrafts.map((d) => (d.draftId === stampedDraft.draftId ? stampedDraft : d))
        : [stampedDraft, ...remoteDrafts]
    ).sort((a, b) => (Date.parse(b.savedAt) || 0) - (Date.parse(a.savedAt) || 0));

    const title = stampedDraft.title.trim() || 'Untitled Draft';
    await commitDraftsToGitHub(
      settings,
      nextRemote,
      sha,
      `Save draft: ${title}`
    );

    return { drafts: nextRemote, savedDraft: stampedDraft };
  };

  try {
    return await run();
  } catch (err) {
    if (err instanceof GitHubApiError && err.status === 409) {
      return await run();
    }
    throw err;
  }
}

export async function deleteDraftFromGitHub(
  settings: GitHubSettings,
  draftId: string,
  title: string
): Promise<SavedDraft[]> {
  validateSettings(settings);

  const run = async (): Promise<SavedDraft[]> => {
    const { drafts: remoteDrafts, sha, branchExists } = await fetchDraftsFromGitHub(settings);
    if (!branchExists || !sha) return remoteDrafts;

    const filtered = remoteDrafts.filter((d) => d.draftId !== draftId);
    if (filtered.length === remoteDrafts.length) {
      return remoteDrafts;
    }

    await commitDraftsToGitHub(
      settings,
      filtered,
      sha,
      `Delete draft: ${title.trim() || 'Untitled Draft'}`
    );
    return filtered;
  };

  try {
    return await run();
  } catch (err) {
    if (err instanceof GitHubApiError && err.status === 409) {
      return await run();
    }
    throw err;
  }
}

export async function syncDraftsWithGitHub(
  settings: GitHubSettings,
  localDrafts: SavedDraft[],
  activeDraftId?: string | null
): Promise<{
  drafts: SavedDraft[];
  pushedChanges: boolean;
}> {
  validateSettings(settings);

  const run = async (): Promise<{ drafts: SavedDraft[]; pushedChanges: boolean }> => {
    const { drafts: remoteDrafts, sha, branchExists } =
      await fetchDraftsFromGitHub(settings);

    const merged = mergeSavedDraftLists(
      localDrafts,
      remoteDrafts,
      branchExists,
      activeDraftId
    );

    const remoteMap = new Map(remoteDrafts.map((d) => [d.draftId, d]));
    const needsPush = merged.some((d) => {
      const r = remoteMap.get(d.draftId);
      if (!r) return true;
      return (Date.parse(d.savedAt) || 0) > (Date.parse(r.savedAt) || 0);
    });

    if (!needsPush) {
      return { drafts: merged, pushedChanges: false };
    }

    await ensureDraftsBranchExists(settings);
    const stamp = new Date().toISOString();
    const stampedList = merged.map((d) => ({
      ...d,
      syncedAt: d.syncedAt && (Date.parse(d.syncedAt) || 0) >= (Date.parse(d.savedAt) || 0)
        ? d.syncedAt
        : stamp,
    }));

    // Re-fetch sha right before PUT in case branch was just created or updated
    const latest = await fetchDraftsFromGitHub(settings);
    await commitDraftsToGitHub(
      settings,
      stampedList,
      latest.sha ?? sha,
      'Sync drafts'
    );
    persistSavedDrafts(stampedList);
    return { drafts: stampedList, pushedChanges: true };
  };

  try {
    return await run();
  } catch (err) {
    if (err instanceof GitHubApiError && err.status === 409) {
      return await run();
    }
    throw err;
  }
}

export interface RepoImageAsset {
  repoPath: string;
  embedPath: string;
}

const resolvedRepoImageCache = new Map<string, Promise<string | null>>();

function safeDecodePath(path: string): string {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

export function buildCandidateRepoPaths(rawSrc: string): string[] {
  const cleaned = safeDecodePath(rawSrc.trim())
    .replace(/^\.\//, '')
    .replace(/^\/+/, '');
  if (!cleaned) return [];

  const candidates = new Set<string>();
  candidates.add(cleaned);
  if (!cleaned.startsWith('public/')) {
    candidates.add(`public/${cleaned}`);
  } else {
    candidates.add(cleaned.slice('public/'.length));
  }
  if (!cleaned.startsWith('static/')) {
    candidates.add(`static/${cleaned}`);
  }
  return Array.from(candidates);
}

async function fetchRepoImageViaApi(
  owner: string,
  repo: string,
  branch: string,
  candidatePath: string,
  token: string
): Promise<string | null> {
  const encodedPath = encodeRepoPath(candidatePath);
  const url = `https://api.github.com/repos/${owner}/${repo}/contents/${encodedPath}?ref=${branch}`;

  const rawRes = await fetch(url, {
    method: 'GET',
    headers: {
      Accept: 'application/vnd.github.raw+json',
      Authorization: `Bearer ${token.trim()}`,
      'X-GitHub-Api-Version': '2022-11-28',
    },
  });

  if (rawRes.ok) {
    const contentType = rawRes.headers.get('content-type') || '';
    if (contentType.includes('text/html') || contentType.includes('application/json')) {
      return null;
    }
    const blob = await rawRes.blob();
    return URL.createObjectURL(blob);
  }

  // Files > 1MB return 403 on raw contents endpoint; fall back to Git Blob API
  if (rawRes.status === 403) {
    const metaRes = await fetch(url, {
      method: 'GET',
      headers: buildHeaders(token),
    });
    if (!metaRes.ok) return null;
    const meta = (await metaRes.json()) as { sha?: string };
    if (!meta.sha) return null;

    const blobRes = await fetch(
      `https://api.github.com/repos/${owner}/${repo}/git/blobs/${encodeURIComponent(meta.sha)}`,
      {
        method: 'GET',
        headers: {
          Accept: 'application/vnd.github.raw+json',
          Authorization: `Bearer ${token.trim()}`,
          'X-GitHub-Api-Version': '2022-11-28',
        },
      }
    );
    if (!blobRes.ok) return null;
    const blob = await blobRes.blob();
    return URL.createObjectURL(blob);
  }

  return null;
}

export function resolveRepoImageUrl(
  src: string,
  settings?: GitHubSettings
): Promise<string | null> {
  const trimmed = src.trim();
  if (!trimmed) return Promise.resolve(null);
  if (!isRepoAssetPath(trimmed)) return Promise.resolve(trimmed);

  const owner = settings?.owner?.trim() || '';
  const repo = settings?.repo?.trim() || '';
  const branch = settings?.branch?.trim() || 'main';
  const token = settings?.token?.trim() || '';

  if (!owner || !repo) {
    return Promise.resolve(null);
  }

  const cacheKey = `${owner}/${repo}@${branch}:${token ? 'auth' : 'pub'}::${trimmed}`;
  const cached = resolvedRepoImageCache.get(cacheKey);
  if (cached) return cached;

  const task = (async (): Promise<string | null> => {
    const candidates = buildCandidateRepoPaths(trimmed);
    const encodedOwner = encodeURIComponent(owner);
    const encodedRepo = encodeURIComponent(repo);
    const encodedBranch = encodeURIComponent(branch);

    for (const candidate of candidates) {
      if (token) {
        try {
          const blobUrl = await fetchRepoImageViaApi(
            encodedOwner,
            encodedRepo,
            encodedBranch,
            candidate,
            token
          );
          if (blobUrl) return blobUrl;
        } catch {
          // Try next candidate
        }
      } else {
        const rawUrl = `https://raw.githubusercontent.com/${encodedOwner}/${encodedRepo}/${encodedBranch}/${encodeRepoPath(candidate)}`;
        try {
          const headRes = await fetch(rawUrl, { method: 'GET' });
          if (headRes.ok) {
            const contentType = headRes.headers.get('content-type') || '';
            if (!contentType.includes('text/html')) {
              return rawUrl;
            }
          }
        } catch {
          // Try next candidate
        }
      }
    }

    resolvedRepoImageCache.delete(cacheKey);
    return null;
  })();

  resolvedRepoImageCache.set(cacheKey, task);
  return task;
}

export async function fetchRepoImageList(
  settings: GitHubSettings
): Promise<RepoImageAsset[]> {
  validateSettings(settings);

  const owner = encodeURIComponent(settings.owner.trim());
  const repo = encodeURIComponent(settings.repo.trim());
  const branch = encodeURIComponent(settings.branch.trim() || 'main');
  const url = `https://api.github.com/repos/${owner}/${repo}/git/trees/${branch}?recursive=1`;

  const response = await fetch(url, {
    method: 'GET',
    headers: buildHeaders(settings.token),
    cache: 'no-store',
  });

  if (!response.ok) {
    throw await parseGitHubError(
      response,
      `Failed to browse image files in ${settings.owner}/${settings.repo}.`
    );
  }

  const data = (await response.json()) as {
    tree?: Array<{ path?: string; type?: string }>;
  };
  const entries = Array.isArray(data.tree) ? data.tree : [];

  return entries
    .filter(
      (item): item is { path: string; type: string } =>
        item.type === 'blob' &&
        typeof item.path === 'string' &&
        /\.(png|jpe?g|gif|webp|svg|avif|bmp|ico)$/i.test(item.path)
    )
    .map((item) => ({
      repoPath: item.path,
      embedPath: item.path.startsWith('public/')
        ? `/${item.path.slice('public/'.length)}`
        : `/${item.path}`,
    }))
    .sort((a, b) => a.embedPath.localeCompare(b.embedPath));
}


