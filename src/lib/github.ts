import { githubRepoSchema, githubUserStatsSchema, type GithubRepo } from "./schemas";
import { z } from "zod";

const GITHUB_API = "https://api.github.com";
const GITHUB_GRAPHQL = "https://api.github.com/graphql";
const REVALIDATE_SECONDS = 3600;

const publicHeaders = {
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28",
};

function authHeaders(): HeadersInit {
  // The account stats GraphQL API requires a server-side token.
  const token = process.env.GITHUB_TOKEN;
  return {
    ...publicHeaders,
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

export type GithubUserStats = {
  followers: number;
  publicRepos: number;
  totalStars: number;
  firstContributionYear: number | null;
};

// One query for every account-level stat. GraphQL requires a token: without one this 401s and
// the caller falls back to the cached row.
const USER_STATS_QUERY = `query($login:String!){
  user(login:$login){
    followers{totalCount}
    repositories(privacy:PUBLIC ownerAffiliations:OWNER isFork:false first:100){
      totalCount
      nodes{stargazerCount}
    }
    contributionsCollection{contributionYears}
  }
}`;

/** Fetch account-level stats via the GraphQL API. Returns null if the user is
 *  absent. Throws on transport/schema errors so the caller can fall back. */
export async function getUserStats(username: string): Promise<GithubUserStats | null> {
  const res = await fetch(GITHUB_GRAPHQL, {
    method: "POST",
    headers: { ...authHeaders(), "Content-Type": "application/json" },
    body: JSON.stringify({ query: USER_STATS_QUERY, variables: { login: username } }),
    next: { revalidate: REVALIDATE_SECONDS, tags: ["github"] },
  });
  if (!res.ok) throw new Error(`GitHub getUserStats ${username} failed: ${res.status}`);
  const parsed = githubUserStatsSchema.parse(await res.json());
  const user = parsed.data.user;
  if (!user) return null;

  const years = user.contributionsCollection.contributionYears;
  return {
    followers: user.followers.totalCount,
    publicRepos: user.repositories.totalCount,
    totalStars: user.repositories.nodes.reduce((sum, r) => sum + r.stargazerCount, 0),
    firstContributionYear: years.length > 0 ? Math.min(...years) : null,
  };
}

const publicRepoSchema = githubRepoSchema.extend({
  private: z.boolean().optional(),
  visibility: z.string().optional(),
});

/** GitHub's anonymous response is the source of truth for public project enrichment. */
export async function getRepo(slug: string): Promise<GithubRepo | null> {
  const res = await fetch(`${GITHUB_API}/repos/${slug}`, {
    headers: publicHeaders,
    cache: "no-store",
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GitHub getRepo ${slug} failed: ${res.status}`);
  const repo = publicRepoSchema.parse(await res.json());
  return repo.private === false && repo.visibility === "public" ? repo : null;
}

/** Fetch a public repo's README as raw markdown. A missing README returns null. */
export async function getReadme(slug: string): Promise<string | null> {
  const res = await fetch(`${GITHUB_API}/repos/${slug}/readme`, {
    // The raw media type returns markdown directly instead of base64 JSON.
    headers: { ...publicHeaders, Accept: "application/vnd.github.raw" },
    cache: "no-store",
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GitHub getReadme ${slug} failed: ${res.status}`);
  return res.text();
}
