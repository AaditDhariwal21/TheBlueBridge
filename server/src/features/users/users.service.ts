import { randomUUID } from 'node:crypto';

import type { Logger } from 'pino';

import type { Db, UserRole, UserStatus } from '../../db/schema.ts';
import { toAvatarWebp } from '../../lib/avatarImage.ts';
import type { AvatarStorage, AvatarUrl } from '../../lib/avatarStorage.ts';
import { AppError, validationError } from '../../lib/errors.ts';
import type { Viewer } from '../../middleware/authenticate.ts';
import {
  canChangeAvatar,
  canEditProfile,
  canReapply,
  type Actor,
  type ScopedActor,
} from '../../policies/permissions.ts';
import {
  getLatestRoleChangeNote,
  logProfileEdit,
  type RoleChangeNoteDto,
} from '../adminLog/adminLog.service.ts';
import { allCategoriesExist, type Category } from '../categories/categories.service.ts';
import { notify } from '../notifications/notifications.service.ts';
import {
  resolveAnswers,
  type OptionDto,
  type ResolvedAnswers,
} from '../profileOptions/profileOptions.service.ts';
import {
  deleteCategories,
  findApplicationDetails,
  findPrincipal,
  findProfile,
  insertCategories,
  insertProfile,
  lockApplicant,
  lockAvatarKey,
  lockEditableProfile,
  replaceAnswers,
  selectCategoryIds,
  setAvatarKey,
  updateApplication,
  updateProfile,
  type ApplicationColumns,
  type ProfileColumns,
} from './users.repository.ts';
import type { ApplicationInput, ProfileInput } from './users.schemas.ts';

/**
 * The application answers beyond name, phone and occupation. Every field is null (or
 * empty) for users who joined before the expanded application existed.
 */
export interface ApplicationDetailsDto {
  maidenName: string | null;
  city: string | null;
  state: string | null;
  /** ISO 3166-1 alpha-2. */
  country: string | null;
  jodhpurConnections: OptionDto[];
  connectionOther: string | null;
  schoolPassYear: number | null;
  schoolName: string | null;
  /** A year such as "2012", or "NA". */
  collegePassYear: string | null;
  collegeName: string | null;
  highestDegree: string | null;
  profession: string | null;
  linkedinUrl: string | null;
  journeyStage: OptionDto | null;
  journeyStageOther: string | null;
  joinReasons: OptionDto[];
  joinReasonOther: string | null;
  /** Ambassadors: the hours a week they can offer. */
  weeklyHours: OptionDto | null;
}

/** GET /me: everything about the signed-in user. */
export interface MeDto extends ApplicationDetailsDto {
  id: string;
  name: string;
  email: string | null;
  phoneNumber: string;
  occupation: string;
  role: UserRole;
  status: UserStatus;
  avatarUrl: string | null;
  /** An ambassador's 1 to 3 categories; empty for members and admins. */
  categories: Category[];
  /** Theirs to share. Only works for others while this user is approved. */
  referralCode: string | null;
  /** The team's note on the latest review (approval or rejection); null once reapplied. */
  reviewNote: string | null;
  /**
   * The note of her latest role change (promotion or demotion) and its date, read from the
   * admin log; null when there was none or it came without a note. Nothing else of the log.
   */
  roleChangeNote: RoleChangeNoteDto | null;
  createdAt: string;
}

/** id, role and status, for requireAuth. */
export function getPrincipal(db: Db, id: string) {
  return findPrincipal(db, id);
}

export async function getMe(db: Db, avatarUrl: AvatarUrl, viewer: Viewer): Promise<MeDto> {
  const [profile, details, roleChangeNote] = await Promise.all([
    findProfile(db, viewer.id),
    getApplicationDetails(db, viewer.id),
    getLatestRoleChangeNote(db, viewer.id),
  ]);
  if (!profile || !details) throw new AppError('NOT_FOUND', 'Profile not found.');
  return {
    id: profile.user_id,
    name: profile.name,
    email: viewer.email,
    phoneNumber: profile.phone_number,
    occupation: profile.occupation,
    role: profile.role,
    status: profile.status,
    avatarUrl: avatarUrl(profile.avatar_key),
    categories: profile.categories,
    referralCode: profile.referral_code,
    reviewNote: profile.review_note,
    roleChangeNote,
    createdAt: profile.created_at.toISOString(),
    ...details,
  };
}

/** One user's application answers; undefined for an unknown user. */
export async function getApplicationDetails(
  db: Db,
  userId: string,
): Promise<ApplicationDetailsDto | undefined> {
  const row = await findApplicationDetails(db, userId);
  if (!row) return undefined;
  const option = (code: string | null, label: string | null): OptionDto | null =>
    code === null || label === null ? null : { code, label };
  return {
    maidenName: row.maiden_name,
    city: row.city,
    state: row.state,
    country: row.country_code,
    jodhpurConnections: row.connections,
    connectionOther: row.connection_other,
    schoolPassYear: row.school_pass_year,
    schoolName: row.school_name,
    collegePassYear: row.college_pass_year,
    collegeName: row.college_name,
    highestDegree: row.highest_degree,
    profession: row.profession,
    linkedinUrl: row.linkedin_url,
    journeyStage: option(row.journey_stage_code, row.journey_stage_label),
    journeyStageOther: row.journey_stage_other,
    joinReasons: row.reasons,
    joinReasonOther: row.join_reason_other,
    weeklyHours: option(row.weekly_hours_code, row.weekly_hours_label),
  };
}

/**
 * The viewer with their own categories, for category-scoped permission checks.
 * Only ambassadors have categories, so nobody else costs a query.
 */
export async function getScopedActor(db: Db, actor: Actor): Promise<ScopedActor> {
  const categoryIds = actor.role === 'ambassador' ? await selectCategoryIds(db, actor.id) : [];
  return { id: actor.id, role: actor.role, status: actor.status, categoryIds };
}

/** Anyone's current role, status and categories, read now (e.g. before notifying them). */
export async function findScopedActor(db: Db, userId: string): Promise<ScopedActor | undefined> {
  const principal = await findPrincipal(db, userId);
  return principal && getScopedActor(db, principal);
}

/**
 * Checks what the database must confirm about an application (categories exist, option
 * codes are current) and returns the option ids to store. Throws VALIDATION_FAILED with
 * the field to fix. Run before anything is created.
 */
export async function checkApplicationAnswers(
  db: Db,
  input: ApplicationInput,
): Promise<ResolvedAnswers> {
  const [categoriesExist, answers] = await Promise.all([
    allCategoriesExist(db, input.categoryIds),
    resolveAnswers(db, input),
  ]);
  if (!categoriesExist) throw validationError({ categoryIds: 'Choose categories from the list.' });
  return answers;
}

function toColumns(input: ApplicationInput, answers: ResolvedAnswers): ApplicationColumns {
  return { ...toProfileColumns(input, answers), phoneNumber: input.phoneNumber };
}

function toProfileColumns(
  input: Omit<ProfileInput, 'weeklyHours'>,
  answers: ResolvedAnswers,
): ProfileColumns {
  return {
    name: input.name,
    maidenName: input.maidenName,
    city: input.city,
    state: input.state,
    country: input.country,
    schoolPassYear: input.schoolPassYear,
    schoolName: input.schoolName,
    collegePassYear: input.collegePassYear,
    collegeName: input.collegeName,
    highestDegree: input.highestDegree,
    profession: input.profession,
    occupation: input.occupation,
    linkedinUrl: input.linkedinUrl,
    journeyStageId: answers.journeyStageId,
    journeyStageOther: input.journeyStageOther,
    connectionOther: input.connectionOther,
    joinReasonOther: input.joinReasonOther,
    weeklyHoursId: answers.weeklyHoursId,
  };
}

/**
 * Inserts a pending profile with its answers and, for ambassadors, their categories. Run
 * inside a transaction, with answers from checkApplicationAnswers.
 */
export async function createProfile(
  trx: Db,
  input: { userId: string; referralCodeId: string; application: ApplicationInput },
  answers: ResolvedAnswers,
): Promise<void> {
  const { userId, application } = input;
  await insertProfile(trx, {
    ...toColumns(application, answers),
    userId,
    role: application.appliedRole,
    referralCodeId: input.referralCodeId,
  });
  await insertCategories(trx, userId, application.categoryIds);
  await replaceAnswers(trx, userId, answers);
}

/**
 * POST /me/reapply: a rejected applicant applies again, as the same or a different role.
 * Everything is re-validated, then her answers, role and categories are replaced in one
 * transaction and she is back in the queue (pending, note cleared). The row is locked
 * first, so two submissions at once cannot both pass the status check.
 */
export async function reapply(
  deps: { db: Db; avatarUrl: AvatarUrl; log: Logger },
  viewer: Viewer,
  input: ApplicationInput,
): Promise<MeDto> {
  const { db } = deps;
  if (!canReapply(viewer)) {
    throw new AppError('CONFLICT', 'Only an application that was not approved can be sent again.');
  }
  const answers = await checkApplicationAnswers(db, input);
  await db.transaction().execute(async (trx) => {
    const applicant = await lockApplicant(trx, viewer.id);
    if (!applicant || !canReapply({ id: applicant.user_id, ...applicant })) {
      throw new AppError(
        'CONFLICT',
        'Only an application that was not approved can be sent again.',
      );
    }
    // Categories go first: the role may change away from ambassador, which the database
    // refuses while categories remain (users_role_keeps_areas_valid), and new categories
    // need the new role in place (user_categories_rules).
    await deleteCategories(trx, viewer.id);
    await updateApplication(trx, viewer.id, {
      ...toColumns(input, answers),
      role: input.appliedRole,
    });
    await insertCategories(trx, viewer.id, input.categoryIds);
    await replaceAnswers(trx, viewer.id, answers);
  });
  await notify(deps, { kind: 'application_received', userId: viewer.id });
  return getMe(db, deps.avatarUrl, { ...viewer, role: input.appliedRole, status: 'pending' });
}

/* ----------------------------------------------------------------- profile edit */

/**
 * PUT /me/profile: an approved account saves its own profile, live at once with no approval
 * (author names and occupations are read from the profile wherever they are shown). Email,
 * phone, role and an ambassador's categories are not part of it (categories change by request,
 * features/categoryRequests). Hours a week are required for ambassadors and refused for anyone
 * else, as at sign-up.
 *
 * Her row is locked, the role and status re-read under the lock, the answers replaced, and one
 * "edited their profile" entry logged, all in one transaction. A save that changes nothing
 * writes and logs nothing.
 */
export async function editProfile(
  deps: { db: Db; avatarUrl: AvatarUrl },
  viewer: Viewer,
  input: ProfileInput,
): Promise<MeDto> {
  const { db } = deps;
  const notAllowed = () =>
    new AppError('FORBIDDEN', 'You can edit your profile once your account is approved.');
  if (!canEditProfile(viewer)) throw notAllowed();
  assertHours(viewer.role, input.weeklyHours);
  const answers = await resolveAnswers(db, input);

  await db.transaction().execute(async (trx) => {
    const current = await lockEditableProfile(trx, viewer.id);
    if (!current || !canEditProfile({ id: viewer.id, ...current })) throw notAllowed();
    assertHours(current.role, input.weeklyHours);

    const columns = toProfileColumns(input, answers);
    if (!changesProfile(current, columns, answers)) return;
    await updateProfile(trx, viewer.id, columns);
    await replaceAnswers(trx, viewer.id, answers);
    await logProfileEdit(trx, { id: viewer.id, name: columns.name });
  });
  return getMe(db, deps.avatarUrl, viewer);
}

/** Hours a week: ambassadors must give them, nobody else may. */
function assertHours(role: UserRole, weeklyHours: string | null): void {
  if (role === 'ambassador' && weeklyHours === null) {
    throw validationError({ weeklyHours: 'Choose how many hours a week you can offer.' });
  }
  if (role !== 'ambassador' && weeklyHours !== null) {
    throw validationError({ weeklyHours: 'Only ambassadors offer hours.' });
  }
}

type StoredProfile = NonNullable<Awaited<ReturnType<typeof lockEditableProfile>>>;

/** Whether saving these values would change her stored profile at all. */
function changesProfile(
  current: StoredProfile,
  next: ProfileColumns,
  answers: ResolvedAnswers,
): boolean {
  const stored: Record<keyof ProfileColumns, unknown> = {
    name: current.name,
    maidenName: current.maiden_name,
    city: current.city,
    state: current.state,
    country: current.country_code,
    schoolPassYear: current.school_pass_year,
    schoolName: current.school_name,
    collegePassYear: current.college_pass_year,
    collegeName: current.college_name,
    highestDegree: current.highest_degree,
    profession: current.profession,
    occupation: current.occupation,
    linkedinUrl: current.linkedin_url,
    journeyStageId: current.journey_stage_id,
    journeyStageOther: current.journey_stage_other,
    connectionOther: current.connection_other,
    joinReasonOther: current.join_reason_other,
    weeklyHoursId: current.weekly_hours_id,
  };
  const sameIds = (a: readonly number[] | null, b: readonly number[]) =>
    JSON.stringify(a ?? []) === JSON.stringify([...b].sort((x, y) => x - y));
  return (
    (Object.keys(stored) as (keyof ProfileColumns)[]).some((key) => stored[key] !== next[key]) ||
    !sameIds(current.connection_ids, answers.connectionIds) ||
    !sameIds(current.join_reason_ids, answers.joinReasonIds)
  );
}

/* ---------------------------------------------------------------- profile photo */

interface AvatarDeps {
  db: Db;
  avatars: AvatarStorage;
  log: Logger;
}

/**
 * POST /me/avatar: validates and re-encodes the upload (lib/avatarImage.ts), stores it under a
 * new key, points her profile at it, then deletes the photo it replaced. Storage first, so the
 * profile never points at a missing object; if saving the key fails, the new object is
 * deleted again. Deleting the old one is best effort: a failure is logged, not returned.
 */
export async function changeAvatar(
  deps: AvatarDeps,
  viewer: Viewer,
  upload: Buffer,
): Promise<MeDto> {
  assertCanChangeAvatar(deps, viewer);
  const photo = await toAvatarWebp(upload);
  const key = `avatars/${viewer.id}/${randomUUID()}.webp`;
  await deps.avatars.put(key, photo);
  let previous: string | null;
  try {
    previous = await swapAvatarKey(deps.db, viewer.id, key);
  } catch (error) {
    await removeQuietly(deps, key);
    throw error;
  }
  if (previous !== null) await removeQuietly(deps, previous);
  return getMe(deps.db, deps.avatars.urlOf, viewer);
}

/** DELETE /me/avatar: back to initials. The stored photo is deleted (best effort). */
export async function removeAvatar(deps: AvatarDeps, viewer: Viewer): Promise<MeDto> {
  assertCanChangeAvatar(deps, viewer);
  const previous = await swapAvatarKey(deps.db, viewer.id, null);
  if (previous !== null) await removeQuietly(deps, previous);
  return getMe(deps.db, deps.avatars.urlOf, viewer);
}

function assertCanChangeAvatar(deps: AvatarDeps, viewer: Viewer): void {
  if (!canChangeAvatar(viewer)) {
    throw new AppError('FORBIDDEN', 'Profile photos open up once your account is approved.');
  }
  if (!deps.avatars.enabled) {
    throw new AppError('SERVICE_UNAVAILABLE', 'Profile photos aren’t available right now.');
  }
}

/**
 * Points her profile at a new photo key (or none) and returns the key it replaces. Her row is
 * locked, so two changes at once each see the other's key and no object is left behind.
 */
function swapAvatarKey(db: Db, userId: string, key: string | null): Promise<string | null> {
  return db.transaction().execute(async (trx) => {
    const previous = await lockAvatarKey(trx, userId);
    await setAvatarKey(trx, userId, key);
    return previous?.avatar_key ?? null;
  });
}

/** Deletes a stored photo; a failure leaves an unused object behind and is only logged. */
async function removeQuietly(deps: AvatarDeps, key: string): Promise<void> {
  try {
    await deps.avatars.remove(key);
  } catch (error) {
    deps.log.warn({ err: error, key }, 'could not delete a replaced profile photo');
  }
}
