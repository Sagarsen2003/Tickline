import { PrismaClient } from "@prisma/client";
export const db = process.env.DATABASE_URL ? new PrismaClient() : null;
