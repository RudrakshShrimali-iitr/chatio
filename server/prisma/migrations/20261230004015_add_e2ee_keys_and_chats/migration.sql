-- CreateTable
CREATE TABLE "KeyBundle" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "identityKeyPub" TEXT NOT NULL,
    "signedPreKeyId" INTEGER NOT NULL,
    "signedPreKeyPub" TEXT NOT NULL,
    "signedPreKeySig" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KeyBundle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OneTimePreKey" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "keyId" INTEGER NOT NULL,
    "publicKey" TEXT NOT NULL,

    CONSTRAINT "OneTimePreKey_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "KeyBundle_userId_key" ON "KeyBundle"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "OneTimePreKey_userId_keyId_key" ON "OneTimePreKey"("userId", "keyId");

-- AddForeignKey
ALTER TABLE "KeyBundle" ADD CONSTRAINT "KeyBundle_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OneTimePreKey" ADD CONSTRAINT "OneTimePreKey_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
