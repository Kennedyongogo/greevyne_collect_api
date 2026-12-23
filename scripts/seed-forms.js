/**
 * Creates the forms/submissions/form_assignments tables if they are missing and loads the CAF2014 questionnaire as a draft.
 * Usage: npm run seed:forms   (safe to re-run; an existing CAF2014 form is left untouched)
 */
require("dotenv").config();
const { sequelize, Form, Submission, FormAssignment, User, setupAssociations } = require("../src/models");
const { validateSchema } = require("../src/lib/formSchema");
const caf2014 = require("../src/seeds/caf2014");

async function main() {
  setupAssociations();
  await Form.sync();
  await Submission.sync();
  await FormAssignment.sync();

  validateSchema(caf2014.schema);

  const existing = await Form.findOne({ where: { code: caf2014.code } });
  if (existing) {
    console.log(`CAF2014 already exists (id ${existing.id}, status ${existing.status}); nothing changed.`);
    return;
  }

  const admin = await User.findOne({ where: { role: "admin" }, order: [["created_at", "ASC"]] });
  const form = await Form.create({ ...caf2014, status: "draft", version: 1, created_by: admin?.id || null });
  console.log(`Created CAF2014 form ${form.id} (draft).`);
}

main()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => sequelize.close());
