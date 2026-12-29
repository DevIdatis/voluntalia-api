const MIN_LENGTH = 32;
const NAMES = ['ACCESS_TOKEN_SECRET', 'REFRESH_TOKEN_SECRET'];
const EXAMPLES = ['pon_aqui_un_secreto_largo_y_unico', 'otro_secreto_largo_y_unico']; // from .env.example

// ! Whoever guesses these secrets can log in as anyone: do not start with weak
// ones. Returns the problems found, never the values.
module.exports = (env = process.env) => {
  const problems = NAMES.filter(
    (name) => !env[name] || env[name].length < MIN_LENGTH || EXAMPLES.includes(env[name])
  ).map((name) => `${name} must be a random value of at least ${MIN_LENGTH} characters`);

  if (!problems.length && env.ACCESS_TOKEN_SECRET === env.REFRESH_TOKEN_SECRET) {
    problems.push('ACCESS_TOKEN_SECRET and REFRESH_TOKEN_SECRET must be different');
  }
  return problems;
};
