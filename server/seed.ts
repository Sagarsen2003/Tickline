import { db, initExchanges, applyDelta } from "./database";
import brands from "../data/brands.json";
import reports from "../data/reports.json";
import { Mock, delta } from "./providers";
if (!db) throw Error("Set DATABASE_URL to a development database");
if (process.env.DATA_MODE && process.env.DATA_MODE !== "mock")
  throw Error("Mock seeds are disabled outside mock mode");
await initExchanges();
await applyDelta("seed", delta.parse({ ...(await new Mock().sync()), brands }));
for (const report of reports) {
  const data = {
    ...report,
    publishedAt: new Date(report.publishedAt),
    verifiedAt: new Date(report.verifiedAt),
    periodStart: new Date(report.periodStart),
    periodEnd: new Date(report.periodEnd),
  };
  await db.industryShare.upsert({
    where: { id: report.id },
    create: data,
    update: data,
  });
}
console.log((await db.company.count()) + " companies seeded");
await db.$disconnect();
