const errorHandler = (err, req, res, next) => {
  let error = {
    success: false,
    message: err.message || "Internal Server Error",
    status: err.status || 500,
  };

  if (err.name === "SequelizeValidationError") {
    error.message = "Validation Error";
    error.status = 400;
    error.errors = err.errors.map((e) => ({
      field: e.path,
      message: e.message,
    }));
  }

  if (err.name === "SequelizeUniqueConstraintError") {
    error.message = "Duplicate entry";
    error.status = 409;
    error.errors = err.errors.map((e) => ({
      field: e.path,
      message: "This value already exists",
    }));
  }

  if (err.name === "JsonWebTokenError") {
    error.message = "Invalid token";
    error.status = 401;
  }

  if (err.name === "TokenExpiredError") {
    error.message = "Token expired";
    error.status = 401;
  }

  if (process.env.NODE_ENV === "production" && error.status === 500) {
    error.message = "Something went wrong";
  }

  res.status(error.status).json(error);
};

module.exports = { errorHandler };
