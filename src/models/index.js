const { sequelize } = require("../config/database");

const User = require("./user")(sequelize);
const Form = require("./form")(sequelize);
const Submission = require("./submission")(sequelize);
const FormAssignment = require("./formAssignment")(sequelize);

const models = {
  sequelize,
  User,
  Form,
  Submission,
  FormAssignment,
};

let associationsReady = false;

const setupAssociations = () => {
  if (associationsReady) return;
  associationsReady = true;

  Form.belongsTo(User, { as: "creator", foreignKey: "created_by", constraints: false });
  Form.hasMany(Submission, { as: "submissions", foreignKey: "form_id", onDelete: "CASCADE" });
  Submission.belongsTo(Form, { as: "form", foreignKey: "form_id" });
  Submission.belongsTo(User, { as: "submitter", foreignKey: "submitted_by", constraints: false });

  Form.hasMany(FormAssignment, { as: "assignments", foreignKey: "form_id", onDelete: "CASCADE" });
  FormAssignment.belongsTo(Form, { as: "form", foreignKey: "form_id", onDelete: "CASCADE" });
  FormAssignment.belongsTo(User, { as: "enumerator", foreignKey: "user_id", onDelete: "CASCADE" });
  User.hasMany(FormAssignment, { as: "assignments", foreignKey: "user_id", onDelete: "CASCADE" });
};

const initializeModels = async () => {
  const shouldSync = String(process.env.DB_SYNC || "").toLowerCase() === "true";
  const shouldAlter = String(process.env.DB_SYNC_ALTER || "").toLowerCase() === "true";

  if (!shouldSync) {
    console.log("DB sync skipped (DB_SYNC=false)");
    return;
  }

  await User.sync({ alter: shouldAlter });
  await Form.sync({ alter: shouldAlter });
  await Submission.sync({ alter: shouldAlter });
  await FormAssignment.sync({ alter: shouldAlter });
};

module.exports = {
  ...models,
  setupAssociations,
  initializeModels,
};
