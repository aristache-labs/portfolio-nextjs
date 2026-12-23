/** Only the configured GitHub account may sign in. */
export function isAllowedGitHubId(githubId: string | undefined): boolean {
  const adminId = process.env.ADMIN_GITHUB_ID;
  return Boolean(adminId && githubId === adminId);
}

export function isAdminSession(
  session: { user?: { githubId?: string } } | null | undefined,
): boolean {
  return isAllowedGitHubId(session?.user?.githubId);
}
