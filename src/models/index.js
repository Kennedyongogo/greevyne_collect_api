const { sequelize } = require("../config/database");

const User = require("./user")(sequelize);

const models = {
  sequelize,
  User,
};

const setupAssociations = () => {};

const initializeModels = async () => {
  const shouldSync = String(process.env.DB_SYNC || "").toLowerCase() === "true";
  const shouldAlter = String(process.env.DB_SYNC_ALTER || "").toLowerCase() === "true";

  if (!shouldSync) {
    console.log("DB sync skipped (DB_SYNC=false)");
    return;
  }

  await User.sync({ alter: shouldAlter });
};

module.exports = {
  ...models,
  setupAssociations,
  initializeModels,
};
