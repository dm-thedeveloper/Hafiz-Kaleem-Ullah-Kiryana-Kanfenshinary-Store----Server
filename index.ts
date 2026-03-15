import express from "express";
import type { Application, Request, Response } from "express";
import cors from "cors";
import type { CorsOptions } from "cors";
import allRoutes from "./src/routes/index";

const app: Application = express();

const corsOptions: CorsOptions = {
  origin: "*",
  credentials: true,
  methods: ["GET", "POST", "PUT", "DELETE"],
  allowedHeaders: ["Content-Type", "Authorization"],
  exposedHeaders: ["Content-Range", "X-Total-Count"],
  maxAge: 600,
  preflightContinue: false,
  optionsSuccessStatus: 204,
};

app.use(express.json());
app.use(cors(corsOptions));

app.get("/", (req: Request, res: Response): void => {
  res.send(`<h1>Hello World!</h1>`);
});

app.use("/api/v1", allRoutes);

const PORT = 3020;

app.listen(PORT, (): void => {
  console.log(`Server is running on port ${PORT}`);
});
