// Creates the first coordinator. After that, coordinators create the other accounts.
// Usage: COORDINATOR_NAME, COORDINATOR_EMAIL and COORDINATOR_PASSWORD in the
// environment, then `npm run create-coordinator`.
const { registerSchema } = require('../src/validators/authValidators');
const authService = require('../src/services/authService');
const { sequelize } = require('../src/models');
const { COORDINATOR } = require('../src/constants/roles');

async function main() {
  const { COORDINATOR_NAME, COORDINATOR_EMAIL, COORDINATOR_PASSWORD, COORDINATOR_COUNTRY, COORDINATOR_CITY } = process.env;
  const parsed = registerSchema.safeParse({
    name: COORDINATOR_NAME,
    email: COORDINATOR_EMAIL,
    password: COORDINATOR_PASSWORD,
    country: COORDINATOR_COUNTRY || '-',
    city: COORDINATOR_CITY || '-',
  });
  if (!parsed.success) {
    parsed.error.issues.forEach((issue) => console.error(`${issue.path.join('.')}: ${issue.message}`));
    process.exitCode = 1;
    return;
  }

  const user = await authService.register({ ...parsed.data, role: COORDINATOR });
  console.log(`Coordinator created: ${user.email}`);
}

main()
  .catch((err) => {
    console.error('Could not create the coordinator:', err.message);
    process.exitCode = 1;
  })
  .finally(() => sequelize.close());
