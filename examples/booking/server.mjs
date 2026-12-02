import express from "express";
import { registerBookings } from "./bookings.mjs";

export function createServer(db) {
  const app = express();
  const router = express.Router();

  registerBookings(router, db);
  app.use("/api", router);

  return app;
}
