import NextAuth from "next-auth";
import GitHub from "next-auth/providers/github";
import { DrizzleAdapter } from "@auth/drizzle-adapter";
import { dbForAdapter } from "@/db/client";
import { authUsers, authAccounts, authSessions, authVerificationTokens } from "@/db/schema";
import { isAllowedGitHubId } from "@/lib/auth-callbacks";

export const { handlers, auth, signIn, signOut } = NextAuth({
  // Derive the OAuth redirect_uri from the request host so a single GitHub
  // OAuth app works across environments: localhost in dev, the production
  // origin in prod. Without this, a self-hosted prod deploy throws UntrustedHost.
  trustHost: true,
  adapter: DrizzleAdapter(dbForAdapter, {
    usersTable: authUsers,
    accountsTable: authAccounts,
    sessionsTable: authSessions,
    verificationTokensTable: authVerificationTokens,
  }),
  session: { strategy: "jwt" },
  providers: [
    GitHub({
      clientId: process.env.AUTH_GITHUB_ID,
      clientSecret: process.env.AUTH_GITHUB_SECRET,
    }),
  ],
  callbacks: {
    async signIn({ account }) {
      return account?.provider === "github" && isAllowedGitHubId(account.providerAccountId);
    },
    async jwt({ token, account }) {
      if (account?.provider === "github") token.githubId = account.providerAccountId;
      return token;
    },
    async session({ session, token }) {
      session.user.githubId = token.githubId;
      return session;
    },
  },
  pages: { signIn: "/login" },
});
