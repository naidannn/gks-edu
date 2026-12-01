-- 1C-46: the collateral contract is registered in full and printed from the
-- system. Every new column is nullable or defaulted, so existing rows (the
-- three-field records of 1C-10) stay valid as they are.
ALTER TABLE "collateral_contracts"
    ADD COLUMN "number" TEXT,
    ADD COLUMN "pledgorLastName" TEXT,
    ADD COLUMN "pledgorFirstName" TEXT,
    ADD COLUMN "pledgorRegister" TEXT,
    ADD COLUMN "pledgorAddress" TEXT,
    ADD COLUMN "pledgorPhone" TEXT,
    ADD COLUMN "pledgorEmail" TEXT,
    ADD COLUMN "securedAmount" DECIMAL(14,2),
    ADD COLUMN "securedCurrency" TEXT NOT NULL DEFAULT 'USD',
    ADD COLUMN "assets" JSONB NOT NULL DEFAULT '[]',
    ADD COLUMN "pledgeCertificate" BOOLEAN,
    ADD COLUMN "copies" INTEGER NOT NULL DEFAULT 2,
    ADD COLUMN "releasedAt" TIMESTAMP(3);
