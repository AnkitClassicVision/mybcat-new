// A new Vercel deployment gets a new hostname, even on a redeploy of the same commit.
// Opt in for one project and revision with CONTACT_TEST_REVISION=<project id>:<full git SHA>.
// A request may select one of the two verified Vercel names. Never construct
// an allowed origin from request headers, including forwarded headers.
export const qaBranch = 'codex/mybcat-lead-podcast-handoff';
const branchHost = 'mybcat-new-git-codex-mybcat-lead-podcast-handoff-mybcat.vercel.app';

export function isInquiryPreview(env) {
  return env.VERCEL_ENV === 'preview' &&
    env.VERCEL_PROJECT_ID === 'prj_R0iHVn4L3vU6hjlJE7Uvg3Inqkcs' &&
    env.VERCEL_GIT_COMMIT_REF === qaBranch;
}

export const sampleAddress = /^synthetic-[0-9a-f]{8}-[a-z-]+-(390|1366)@example\.org$/;

export function withPreviewOrigin(env, requestedOrigin) {
  if (env.VERCEL_ENV !== 'preview' || env.CONTACT_TEST_ORIGIN || !env.CONTACT_TEST_REVISION)
    return env;

  const { VERCEL_PROJECT_ID: project, VERCEL_GIT_COMMIT_SHA: sha, VERCEL_URL: host } = env;
  if (
    !/^prj_[a-zA-Z0-9]+$/.test(project) ||
    !/^[a-f0-9]{40}$/.test(sha) ||
    env.CONTACT_TEST_REVISION !== project + ':' + sha ||
    !/^mybcat-[a-z0-9]{9}-mybcat\.vercel\.app$/.test(host)
  )
    return env;

  const useBranch =
    isInquiryPreview(env) &&
    env.VERCEL_BRANCH_URL === branchHost &&
    requestedOrigin === 'https://' + branchHost;
  return { ...env, CONTACT_TEST_ORIGIN: 'https://' + (useBranch ? branchHost : host) };
}
