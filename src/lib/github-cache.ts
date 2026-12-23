import { eq, inArray } from "drizzle-orm";
import { db } from "@/db/client";
import { githubCache, githubUserCache } from "@/db/schema";
import type { GithubCache, GithubUserCache } from "@/db/schema";
import { getReadme, getRepo, getUserStats } from "@/lib/github";
import { projectReadmeExcerpt } from "@/lib/readme";

const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

export type CachedRepoStats = {
  stars: number;
  forks: number;
  language: string | null;
  description: string | null;
  homepage: string | null;
  htmlUrl: string | null;
  readmeExcerpt: string | null;
  /** Last push to the repo. Optional so callers that predate the field keep compiling. */
  pushedAt?: Date | null;
};

function isStale(row: { fetchedAt: Date }): boolean {
  return Date.now() - row.fetchedAt.getTime() > CACHE_TTL_MS;
}

function rowToStats(row: GithubCache, slug: string): CachedRepoStats {
  return {
    stars: row.stars,
    forks: row.forks,
    language: row.language,
    description: row.description,
    homepage: row.homepage,
    htmlUrl: `https://github.com/${slug}`,
    readmeExcerpt: row.readmeExcerpt,
    pushedAt: row.pushedAt,
  };
}

function nullStats(slug: string): CachedRepoStats {
  return {
    stars: 0,
    forks: 0,
    language: null,
    description: null,
    homepage: null,
    htmlUrl: `https://github.com/${slug}`,
    readmeExcerpt: null,
  };
}

/**
 * Missing or stale (>24h) rows refresh from public GitHub responses. The public cache keys
 * exclude legacy rows that were populated using credentials.
 * `options.force` is the admin button: it always fetches and throws when GitHub cannot be read.
 */
export async function getCachedRepoData(
  slugs: string[],
  options?: { force?: boolean },
): Promise<Map<string, CachedRepoStats>> {
  const result = new Map<string, CachedRepoStats>();

  if (slugs.length === 0) return result;

  const cacheKeys = slugs.map((slug) => `public:${slug.toLowerCase()}`);

  const cachedRows = await db
    .select()
    .from(githubCache)
    .where(inArray(githubCache.repo, cacheKeys));

  const cacheByName = new Map(cachedRows.map((r) => [r.repo, r]));

  await Promise.all(
    slugs.map(async (slug, index) => {
      const cacheKey = cacheKeys[index];
      const cached = cacheByName.get(cacheKey);

      // NULL means the README still needs a successful check; "" means it was absent or empty.
      const force = options?.force === true;
      const needsRefresh = force || !cached || isStale(cached) || cached.readmeExcerpt === null;

      if (!needsRefresh) {
        result.set(slug, rowToStats(cached!, slug));
        return;
      }

      try {
        const live = await getRepo(slug);
        if (live) {
          // Leave NULL on a README error so the next render retries.
          let readmeExcerpt: string | null = null;
          try {
            const markdown = await getReadme(slug);
            readmeExcerpt = markdown === null ? "" : projectReadmeExcerpt(markdown);
          } catch (error) {
            // A forced refresh must not stamp fetchedAt over a failed README read.
            if (force) throw error;
          }

          const upsertRow = {
            repo: cacheKey,
            stars: live.stargazers_count,
            forks: live.forks_count,
            language: live.language,
            description: live.description,
            homepage: live.homepage,
            readmeExcerpt,
            pushedAt: new Date(live.pushed_at),
            fetchedAt: new Date(),
          };
          await db
            .insert(githubCache)
            .values(upsertRow)
            .onConflictDoUpdate({
              target: githubCache.repo,
              set: {
                stars: upsertRow.stars,
                forks: upsertRow.forks,
                language: upsertRow.language,
                description: upsertRow.description,
                homepage: upsertRow.homepage,
                readmeExcerpt: upsertRow.readmeExcerpt,
                pushedAt: upsertRow.pushedAt,
                fetchedAt: upsertRow.fetchedAt,
              },
            });
          result.set(slug, {
            stars: live.stargazers_count,
            forks: live.forks_count,
            language: live.language,
            description: live.description,
            homepage: live.homepage,
            htmlUrl: live.html_url,
            readmeExcerpt,
            pushedAt: upsertRow.pushedAt,
          });
        } else {
          if (cached) await db.delete(githubCache).where(eq(githubCache.repo, cacheKey));
          if (force) throw new Error(`GitHub repo ${slug} is unavailable publicly.`);
          result.set(slug, nullStats(slug));
        }
      } catch (error) {
        if (force) throw error;
        result.set(slug, nullStats(slug));
      }
    }),
  );

  return result;
}

/** Admin button. Ignores the 24h TTL and the 1h fetch cache. Throws if GitHub cannot be read. */
export async function refreshCachedRepo(slug: string): Promise<void> {
  await getCachedRepoData([slug], { force: true });
}

export type CachedUserStats = {
  followers: number;
  publicRepos: number;
  totalStars: number;
  firstContributionYear: number | null;
};

function userRowToStats(row: GithubUserCache): CachedUserStats {
  return {
    followers: row.followers,
    publicRepos: row.publicRepos,
    totalStars: row.totalStars,
    firstContributionYear: row.firstContributionYear,
  };
}

/**
 * Serves the last-known-good row instantly; stale (>24h) rows refresh via one GraphQL query
 * and upsert. Never throws - a fetch failure falls back to the existing row, so only a cold
 * cache with a failed first fetch yields null.
 */
export async function getCachedUserStats(username: string): Promise<CachedUserStats | null> {
  const [cached] = await db
    .select()
    .from(githubUserCache)
    .where(eq(githubUserCache.username, username));

  if (cached && !isStale(cached)) return userRowToStats(cached);

  try {
    const live = await getUserStats(username);
    if (live) {
      const row = { username, ...live, fetchedAt: new Date() };
      await db
        .insert(githubUserCache)
        .values(row)
        .onConflictDoUpdate({
          target: githubUserCache.username,
          set: {
            followers: row.followers,
            publicRepos: row.publicRepos,
            totalStars: row.totalStars,
            firstContributionYear: row.firstContributionYear,
            fetchedAt: row.fetchedAt,
          },
        });
      return live;
    }
    return cached ? userRowToStats(cached) : null;
  } catch {
    return cached ? userRowToStats(cached) : null;
  }
}
