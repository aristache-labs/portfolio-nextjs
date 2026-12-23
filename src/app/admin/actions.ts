"use server";

import { eq, sql } from "drizzle-orm";
import { db } from "@/db/client";
import {
  profile,
  projects,
  experiences,
  skills,
  services,
  socialLinks,
  fundingLinks,
} from "@/db/schema";
import {
  profileInsertSchema,
  projectInsertSchema,
  experienceInsertSchema,
  skillInsertSchema,
  serviceInsertSchema,
  socialLinkInsertSchema,
  fundingLinkInsertSchema,
  reorderSchema,
  type ProfileInput,
  type ProjectInput,
  type ExperienceInput,
  type SkillInput,
  type ServiceInput,
  type SocialLinkInput,
  type FundingLinkInput,
  type ReorderInput,
} from "@/lib/schemas";
import { auth } from "@/auth";
import { isAdminSession } from "@/lib/auth-callbacks";
import { refreshCachedRepo } from "@/lib/github-cache";
import { revalidatePortfolio } from "@/lib/revalidate";
import { isAllowedImageHost } from "@/lib/image-hosts";

async function requireAdmin() {
  const session = await auth();
  if (!isAdminSession(session)) throw new Error("Unauthorized");
}

// ---------- Profile (singleton row) ----------
export async function updateProfile(input: ProfileInput): Promise<void> {
  await requireAdmin();
  const { sectionVisibility, ...data } = profileInsertSchema.parse(input);
  // Profile is a singleton, but its serial id drifts after a reseed — so target
  // the existing row by its actual id (or insert if the table is empty) rather
  // than assuming id=1.
  const [existing] = await db.select({ id: profile.id }).from(profile).limit(1);
  if (existing) {
    await db
      .update(profile)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(profile.id, existing.id));
  } else {
    await db.insert(profile).values({ ...data, sectionVisibility });
  }
  revalidatePortfolio();
}

/**
 * The avatar commits on upload instead of on form submit, so it needs an action of its own. It is
 * the only writer of this column - the profile form no longer submits it, which is what stops a
 * Save mid-upload from putting the previous URL back.
 */
export async function setProfileAvatar(url: string | null): Promise<void> {
  await requireAdmin();
  // httpUrl rejects javascript:/data:, which this value reaches an <img src> as.
  const avatarUrl = profileInsertSchema.shape.avatarUrl.parse(url || null) ?? null;
  // Rejected here rather than on render: a bad host fails silently on the public page only.
  if (avatarUrl && !isAllowedImageHost(avatarUrl)) {
    throw new Error("That image host is not allowed. Upload the file instead of linking to it.");
  }
  const [existing] = await db.select({ id: profile.id }).from(profile).limit(1);
  if (!existing) throw new Error("No profile row to attach an avatar to. Seed the profile first.");
  await db
    .update(profile)
    .set({ avatarUrl, updatedAt: new Date() })
    .where(eq(profile.id, existing.id));
  revalidatePortfolio();
}

// Save section and effect visibility without overwriting unrelated settings.
export async function setSectionVisibility(map: Record<string, boolean>): Promise<void> {
  await requireAdmin();
  const [existing] = await db.select({ id: profile.id }).from(profile).limit(1);
  if (!existing) throw new Error("No profile row. Seed the profile first.");
  await db
    .update(profile)
    .set({
      // Merge in Postgres so simultaneous section/effect toggles cannot overwrite each other.
      sectionVisibility: sql`coalesce(${profile.sectionVisibility}, '{}'::jsonb) || ${JSON.stringify(map)}::jsonb`,
      updatedAt: new Date(),
    })
    .where(eq(profile.id, existing.id));
  revalidatePortfolio();
}

// ---------- Projects ----------
export async function createProject(input: ProjectInput): Promise<void> {
  await requireAdmin();
  const data = projectInsertSchema.parse(input);
  await db.insert(projects).values(data);
  revalidatePortfolio();
}

export async function updateProject(id: number, input: ProjectInput): Promise<void> {
  await requireAdmin();
  const data = projectInsertSchema.parse(input);
  await db.update(projects).set(data).where(eq(projects.id, id));
  revalidatePortfolio();
}

export async function deleteProject(id: number): Promise<void> {
  await requireAdmin();
  await db.delete(projects).where(eq(projects.id, id));
  revalidatePortfolio();
}

/** Pull stars, forks, and the README Overview now. The 24h cache does not apply. */
export async function refreshProjectGithub(id: number): Promise<void> {
  await requireAdmin();
  const [row] = await db.select({ repo: projects.repo }).from(projects).where(eq(projects.id, id));
  if (!row) throw new Error("Project not found.");
  try {
    await refreshCachedRepo(`aristache-labs/${row.repo}`);
  } finally {
    // A refresh can evict a repository that is no longer public.
    revalidatePortfolio();
  }
}

export async function reorderProjects(input: ReorderInput): Promise<void> {
  await requireAdmin();
  const { items } = reorderSchema.parse(input);
  await Promise.all(
    items.map((i) => db.update(projects).set({ order: i.order }).where(eq(projects.id, i.id))),
  );
  revalidatePortfolio();
}

// ---------- Experiences ----------
export async function createExperience(input: ExperienceInput): Promise<void> {
  await requireAdmin();
  await db.insert(experiences).values(experienceInsertSchema.parse(input));
  revalidatePortfolio();
}

export async function updateExperience(id: number, input: ExperienceInput): Promise<void> {
  await requireAdmin();
  await db
    .update(experiences)
    .set(experienceInsertSchema.parse(input))
    .where(eq(experiences.id, id));
  revalidatePortfolio();
}

export async function deleteExperience(id: number): Promise<void> {
  await requireAdmin();
  await db.delete(experiences).where(eq(experiences.id, id));
  revalidatePortfolio();
}

export async function reorderExperiences(input: ReorderInput): Promise<void> {
  await requireAdmin();
  const { items } = reorderSchema.parse(input);
  await Promise.all(
    items.map((i) =>
      db.update(experiences).set({ order: i.order }).where(eq(experiences.id, i.id)),
    ),
  );
  revalidatePortfolio();
}

// ---------- Skills ----------
export async function createSkill(input: SkillInput): Promise<void> {
  await requireAdmin();
  await db.insert(skills).values(skillInsertSchema.parse(input));
  revalidatePortfolio();
}

export async function updateSkill(id: number, input: SkillInput): Promise<void> {
  await requireAdmin();
  await db.update(skills).set(skillInsertSchema.parse(input)).where(eq(skills.id, id));
  revalidatePortfolio();
}

export async function deleteSkill(id: number): Promise<void> {
  await requireAdmin();
  await db.delete(skills).where(eq(skills.id, id));
  revalidatePortfolio();
}

export async function reorderSkills(input: ReorderInput): Promise<void> {
  await requireAdmin();
  const { items } = reorderSchema.parse(input);
  await Promise.all(
    items.map((i) => db.update(skills).set({ order: i.order }).where(eq(skills.id, i.id))),
  );
  revalidatePortfolio();
}

// ---------- Services ----------
export async function createService(input: ServiceInput): Promise<void> {
  await requireAdmin();
  await db.insert(services).values(serviceInsertSchema.parse(input));
  revalidatePortfolio();
}

export async function updateService(id: number, input: ServiceInput): Promise<void> {
  await requireAdmin();
  await db.update(services).set(serviceInsertSchema.parse(input)).where(eq(services.id, id));
  revalidatePortfolio();
}

export async function deleteService(id: number): Promise<void> {
  await requireAdmin();
  await db.delete(services).where(eq(services.id, id));
  revalidatePortfolio();
}

export async function reorderServices(input: ReorderInput): Promise<void> {
  await requireAdmin();
  const { items } = reorderSchema.parse(input);
  await Promise.all(
    items.map((i) => db.update(services).set({ order: i.order }).where(eq(services.id, i.id))),
  );
  revalidatePortfolio();
}

// ---------- SocialLinks ----------
export async function createSocialLink(input: SocialLinkInput): Promise<void> {
  await requireAdmin();
  await db.insert(socialLinks).values(socialLinkInsertSchema.parse(input));
  revalidatePortfolio();
}

export async function updateSocialLink(id: number, input: SocialLinkInput): Promise<void> {
  await requireAdmin();
  await db
    .update(socialLinks)
    .set(socialLinkInsertSchema.parse(input))
    .where(eq(socialLinks.id, id));
  revalidatePortfolio();
}

export async function deleteSocialLink(id: number): Promise<void> {
  await requireAdmin();
  await db.delete(socialLinks).where(eq(socialLinks.id, id));
  revalidatePortfolio();
}

export async function reorderSocialLinks(input: ReorderInput): Promise<void> {
  await requireAdmin();
  const { items } = reorderSchema.parse(input);
  await Promise.all(
    items.map((i) =>
      db.update(socialLinks).set({ order: i.order }).where(eq(socialLinks.id, i.id)),
    ),
  );
  revalidatePortfolio();
}

// ---------- FundingLinks ----------
export async function createFundingLink(input: FundingLinkInput): Promise<void> {
  await requireAdmin();
  await db.insert(fundingLinks).values(fundingLinkInsertSchema.parse(input));
  revalidatePortfolio();
}

export async function updateFundingLink(id: number, input: FundingLinkInput): Promise<void> {
  await requireAdmin();
  await db
    .update(fundingLinks)
    .set(fundingLinkInsertSchema.parse(input))
    .where(eq(fundingLinks.id, id));
  revalidatePortfolio();
}

export async function deleteFundingLink(id: number): Promise<void> {
  await requireAdmin();
  await db.delete(fundingLinks).where(eq(fundingLinks.id, id));
  revalidatePortfolio();
}

export async function reorderFundingLinks(input: ReorderInput): Promise<void> {
  await requireAdmin();
  const { items } = reorderSchema.parse(input);
  await Promise.all(
    items.map((i) =>
      db.update(fundingLinks).set({ order: i.order }).where(eq(fundingLinks.id, i.id)),
    ),
  );
  revalidatePortfolio();
}
