// A new Vercel deployment gets a new hostname, even on a redeploy of the same commit.
// Opt in for one project and revision with CONTACT_TEST_REVISION=<project id>:<full git SHA>.
// Never derive an allowed origin from the incoming Origin, Host or forwarding headers.
export function withPreviewOrigin(env) {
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

  return { ...env, CONTACT_TEST_ORIGIN: 'https://' + host };
}
