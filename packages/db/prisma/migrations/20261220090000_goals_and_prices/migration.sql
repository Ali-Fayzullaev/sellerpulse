-- CreateTable
CREATE TABLE "SalesGoal" (
    "userId" UUID NOT NULL,
    "scope" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "sales" INTEGER NOT NULL,
    "revenue" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "SalesGoal_pkey" PRIMARY KEY ("userId","scope","month")
);

-- CreateTable
CREATE TABLE "PricePoint" (
    "id" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "rival" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "own" DOUBLE PRECISION NOT NULL,
    "price" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "PricePoint_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PricePoint_productId_date_rival_key" ON "PricePoint"("productId", "date", "rival");

-- AddForeignKey
ALTER TABLE "SalesGoal" ADD CONSTRAINT "SalesGoal_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PricePoint" ADD CONSTRAINT "PricePoint_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
