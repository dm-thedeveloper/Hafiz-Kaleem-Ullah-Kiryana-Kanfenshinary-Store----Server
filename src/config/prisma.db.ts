import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const adapter = new PrismaPg({
  connectionString: process.env.DATABASE_URL,
  ssl: {
    rejectUnauthorized: false,
  },
});

const prisma = new PrismaClient({ adapter });

// ✅ DB connection check
prisma
  .$connect()
  .then(() => {
    console.log("✅ Database Connected!");
  })
  .catch((err) => {
    console.log("❌ Database Connection Failed:", err.message);
  });

export default prisma;
