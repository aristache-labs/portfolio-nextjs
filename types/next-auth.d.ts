import type { DefaultSession } from "next-auth";

// The GitHub account ID is stored on the token and session at sign-in.
declare module "next-auth" {
  interface Session {
    user: { githubId?: string } & DefaultSession["user"];
  }
}

declare module "@auth/core/jwt" {
  interface JWT {
    githubId?: string;
  }
}
