import type { ErrorRequestHandler } from "express";

export const errorHandler: ErrorRequestHandler = (error, _request, response) => {
  const status = typeof error.status === "number" ? error.status : 500;
  const message = status === 500 ? "Internal server error" : error.message || "Request failed";

  response.status(status).json({
    success: false,
    message,
  });
};
