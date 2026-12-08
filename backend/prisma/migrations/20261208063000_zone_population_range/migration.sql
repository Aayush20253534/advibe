ALTER TABLE "Zone" ADD COLUMN "populationMin" INTEGER, ADD COLUMN "populationMax" INTEGER;

ALTER TABLE "Zone" ADD CONSTRAINT "Zone_population_range_check" CHECK (
  ("populationMin" IS NULL AND "populationMax" IS NULL) OR
  ("populationMin" IS NOT NULL AND "populationMax" IS NOT NULL AND
    "populationMin" BETWEEN 1 AND 100000000 AND "populationMax" BETWEEN "populationMin" AND 100000000)
);
