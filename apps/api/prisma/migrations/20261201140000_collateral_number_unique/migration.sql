-- 1C-46: the pledge contract number is issued by the system (`БГ/26/001`),
-- like the main contract's. The unique index settles two saves racing for the
-- same number; Postgres lets any number of rows keep a NULL.
CREATE UNIQUE INDEX "collateral_contracts_number_key" ON "collateral_contracts"("number");
