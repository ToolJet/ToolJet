import { IsString, IsNotEmpty, IsBoolean, IsOptional, Matches } from 'class-validator';

// gitAppName / gitVersionName become folder names in the git clone path — reject traversal.
const NO_PATH_TRAVERSAL = /^(?!.*\.\.)[^/\\]*$/;
const NO_PATH_TRAVERSAL_MESSAGE = 'Name must not contain "/", "\\" or ".."';

// A push's app name is the resource's own name, and a '/' in it is only possible for content
// that predates name validation. Those names must surface as the structured 409 invalid_name
// conflict (checkUnsyncedAppPushConflicts) the push modal renders, not as a flat 400 — so this
// rule blocks only the traversal vectors ('..' and '\') and leaves '/' to that check. '/' alone
// cannot escape: the name is always interpolated under a base directory, and '..' is rejected here.
const NO_TRAVERSAL_ALLOWING_SLASH = /^(?!.*\.\.)[^\\]*$/;
const NO_TRAVERSAL_ALLOWING_SLASH_MESSAGE = 'Name must not contain "\\" or ".."';

export class AppGitPushDto {
  @IsString()
  @Matches(NO_TRAVERSAL_ALLOWING_SLASH, { message: NO_TRAVERSAL_ALLOWING_SLASH_MESSAGE })
  gitAppName: string;

  @IsString()
  versionId: string;

  @IsString()
  lastCommitMessage: string;

  @IsString()
  @Matches(NO_PATH_TRAVERSAL, { message: NO_PATH_TRAVERSAL_MESSAGE })
  gitVersionName: string;

  @IsString()
  @IsOptional()
  gitBranchName?: string;

  @IsBoolean()
  @IsOptional()
  allowMasterPush?: boolean;

  // Push without the ToolJet Database tables when git has newer changes to one of them.
  @IsBoolean()
  @IsOptional()
  leaveOutTables?: boolean;
}

export class AppGitPullDto {
  @IsString()
  @IsOptional()
  gitAppId?: string;

  @IsString()
  @IsOptional()
  appCoRelationId?: string;

  @IsString()
  @IsOptional()
  @Matches(NO_PATH_TRAVERSAL, { message: NO_PATH_TRAVERSAL_MESSAGE })
  gitAppName?: string;

  @IsString()
  @IsOptional()
  @Matches(NO_PATH_TRAVERSAL, { message: NO_PATH_TRAVERSAL_MESSAGE })
  gitVersionName?: string;

  @IsString()
  @IsOptional()
  appName?: string;

  @IsString()
  @IsOptional()
  commitHash?: string;

  @IsString()
  @IsOptional()
  gitBranchName?: string;

  @IsString()
  @IsOptional()
  workspaceBranchId?: string;
}

export class AppGitPullUpdateDto {
  @IsString()
  @IsOptional()
  @Matches(NO_PATH_TRAVERSAL, { message: NO_PATH_TRAVERSAL_MESSAGE })
  gitAppName?: string;

  @IsString()
  @IsOptional()
  @Matches(NO_PATH_TRAVERSAL, { message: NO_PATH_TRAVERSAL_MESSAGE })
  gitVersionName?: string;

  @IsOptional()
  gitBranchName?: string;

  @IsString()
  @IsOptional()
  currentVersionId?: string;

  @IsString()
  @IsOptional()
  commitHash?: string;

  @IsBoolean()
  @IsOptional()
  isVersionTag?: boolean;

  @IsOptional()
  taggedVersionName?: string;
}

export class RenameAppOrVersionDto {
  @IsString()
  @IsNotEmpty()
  prevName: string;

  @IsString()
  @IsNotEmpty()
  @Matches(/^[^/]*$/, { message: "Name should not contain '/'" })
  updatedName: string;

  @IsBoolean()
  @IsOptional()
  renameVersionFlag: boolean;

  @IsString()
  @IsOptional()
  remoteName: string;
}

export class AppCommitInfoDto {
  @IsString()
  @IsNotEmpty()
  commitId: string;

  @IsString()
  @IsOptional()
  message?: string;

  @IsString()
  @IsOptional()
  author?: string;

  @IsString()
  @IsOptional()
  date?: string;
}
